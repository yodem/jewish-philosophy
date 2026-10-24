/**
 * thread controller
 */

import { factories } from '@strapi/strapi';
import { parseSlug } from '../../../utils/input-guard';
import { contentKeyOf, createOnce, KeyConflictError, parseSubmissionKey } from '../../../utils/submission-guard';

export default factories.createCoreController('api::thread.thread', ({ strapi }) => ({
  async create(ctx) {
    try {
      const { answer, answerer, submissionKey: rawKey } = ctx.request.body.data;

      // Validate input at the boundary: a non-string value would reach the ORM as a filter operator.
      const parsedKey = parseSubmissionKey(rawKey);
      if (!parsedKey.ok) return ctx.badRequest('Invalid submissionKey');
      if (typeof answer !== 'string' || typeof answerer !== 'string') {
        return ctx.badRequest('answer and answerer must be strings');
      }
      const submissionKey = parsedKey.key;
      const body = ctx.request.body.data;
      const parsedParent = parseSlug(body.parentCommentSlug);
      const parsedResponsaSlug = parseSlug(body.responsaSlug);
      const parsedBlogSlug = parseSlug(body.blogSlug);
      if (!parsedParent.ok || !parsedResponsaSlug.ok || !parsedBlogSlug.ok) {
        return ctx.badRequest('Invalid parentCommentSlug, responsaSlug or blogSlug');
      }
      const parentCommentSlug = parsedParent.slug;
      const responsaSlug = parsedResponsaSlug.slug;
      const blogSlug = parsedBlogSlug.slug;

      // Validate required fields
      if (!parentCommentSlug) {
        return ctx.badRequest('parentCommentSlug is required');
      }

      if (!responsaSlug && !blogSlug) {
        return ctx.badRequest('Either responsaSlug or blogSlug is required');
      }

      if (responsaSlug && blogSlug) {
        return ctx.badRequest('Cannot specify both responsaSlug and blogSlug');
      }

      // Generate slug from answerer
      const timestamp = Date.now();
      let slug = answerer
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .replace(/\s+/g, '-');

      // If slug is empty or very short (likely because of Hebrew chars), use a timestamp prefix
      if (slug.length < 3) {
        slug = `thread-${timestamp}`;
      } else {
        // Otherwise, append timestamp to ensure uniqueness
        slug = `${slug}-${timestamp}`;
      }

      // Find the parent comment by slug
      const parentComment = await strapi.entityService.findMany('api::comment.comment', {
        filters: { slug: parentCommentSlug },
        fields: ['id', 'answerer', 'slug']
      }) as any[];

      if (!parentComment || parentComment.length === 0) {
        return ctx.notFound('Parent comment not found');
      }

      let threadData: {
        answer: any;
        answerer: any;
        slug: string;
        parentComment: number;
        publishedAt: string;
        responsa?: number;
        blog?: number;
        responsaSlug?: string;
        blogSlug?: string;
        parentCommentSlug: string;
      } = {
        answer,
        answerer,
        slug,
        parentComment: parentComment[0].id,
        parentCommentSlug,
        publishedAt: new Date().toISOString()
      };

      let contentData = null;

      if (responsaSlug) {
        // Find the responsa by slug
        const responsa = await strapi.entityService.findMany('api::responsa.responsa', {
          filters: { slug: responsaSlug },
          fields: ['id', 'title', 'slug', 'questioneer', 'questioneerEmail']
        }) as any[];

        if (!responsa || responsa.length === 0) {
          return ctx.notFound('Responsa not found');
        }

        contentData = responsa[0];
        threadData = { ...threadData, responsa: contentData.id, responsaSlug };
      } else if (blogSlug) {
        // Find the blog by slug
        const blog = await strapi.entityService.findMany('api::blog.blog', {
          filters: { slug: blogSlug },
          fields: ['id', 'title', 'slug'],
          populate: {
            author: {
              fields: ['name', 'email']
            }
          }
        }) as any[];

        if (!blog || blog.length === 0) {
          return ctx.notFound('Blog not found');
        }

        contentData = blog[0];
        threadData = { ...threadData, blog: contentData.id, blogSlug };
      }

      const populate: any = {
        parentComment: {
          fields: ['answerer', 'slug']
        }
      };

      // Idempotent create: concurrent duplicates, retries with the same key and identical
      // content within 30 s all resolve to the first record (see utils/submission-guard).
      const { record: thread } = await createOnce<any>({
        scope: 'thread',
        submissionKey,
        contentKey: contentKeyOf([parentCommentSlug, answerer, answer]),
        findByKey: async (key) => {
          const found = await strapi.entityService.findMany('api::thread.thread', {
            filters: { submissionKey: key },
            populate,
          }) as any[];
          return found?.[0] ? { record: found[0], hash: found[0].submissionHash } : null;
        },
        findRecentByContent: async (since) => {
          const found = await strapi.entityService.findMany('api::thread.thread', {
            filters: {
              parentCommentSlug,
              answerer,
              answer,
              createdAt: { $gt: since },
            },
            populate,
          }) as any[];
          return found?.[0] ?? null;
        },
        create: (hash) =>
          strapi.entityService.create('api::thread.thread', {
            data: { ...threadData, ...(submissionKey ? { submissionKey, submissionHash: hash } : {}) } as any,
            populate,
          }),
      });

      // sanitizeOutput strips private attributes (submissionKey) from the entityService result.
      return this.transformResponse(await this.sanitizeOutput(thread, ctx));
    } catch (error) {
      if (error instanceof KeyConflictError) return ctx.conflict(error.message);
      console.error('Error creating thread:', error instanceof Error ? error.message : error);
      throw error;
    }
  }
}));
