/**
 * comment controller
 */

import { factories } from '@strapi/strapi';
import { parseSlug } from '../../../utils/input-guard';
import { contentKeyOf, createOnce, KeyConflictError, parseSubmissionKey } from '../../../utils/submission-guard';

export default factories.createCoreController('api::comment.comment', ({ strapi }) => ({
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
      const parsedResponsaSlug = parseSlug(ctx.request.body.data.responsaSlug);
      const parsedBlogSlug = parseSlug(ctx.request.body.data.blogSlug);
      if (!parsedResponsaSlug.ok || !parsedBlogSlug.ok) return ctx.badRequest('Invalid responsaSlug or blogSlug');
      const responsaSlug = parsedResponsaSlug.slug;
      const blogSlug = parsedBlogSlug.slug;

      // Validate that either responsaSlug or blogSlug is provided, but not both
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
        slug = `comment-${timestamp}`;
      } else {
        // Otherwise, append timestamp to ensure uniqueness
        slug = `${slug}-${timestamp}`;
      }

      let commentData: {
        answer: any;
        answerer: any;
        slug: string;
        publishedAt: string;
        responsa?: number;
        blog?: number;
        responsaSlug?: string;
        blogSlug?: string;
      } = {
        answer,
        answerer,
        slug,
        publishedAt: new Date().toISOString()
      };

      let populateData = {};
      let contentData = null;

      if (responsaSlug) {
        // Find the responsa by slug first
        const responsa = await strapi.entityService.findMany('api::responsa.responsa', {
          filters: { slug: responsaSlug },
          fields: ['id', 'title', 'slug', 'questioneer', 'questioneerEmail']
        }) as any[];

        if (!responsa || responsa.length === 0) {
          return ctx.notFound('Responsa not found');
        }

        contentData = responsa[0];
        commentData = { ...commentData, responsa: contentData.id, responsaSlug };
        populateData = {
          responsa: {
            fields: ['title', 'slug', 'questioneer', 'questioneerEmail']
          }
        };
      } else if (blogSlug) {
        // Find the blog by slug first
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
        commentData = { ...commentData, blog: contentData.id, blogSlug };
        populateData = {
          blog: {
            fields: ['title', 'slug'],
            populate: {
              author: {
                fields: ['name', 'email']
              }
            }
          }
        };
      }

      // Idempotent create: concurrent duplicates, retries with the same key and identical
      // content within 30 s all resolve to the first record (see utils/submission-guard).
      const parentKey = responsaSlug ? `responsa:${responsaSlug}` : `blog:${blogSlug}`;
      const { record: comment, duplicate } = await createOnce<any>({
        scope: 'comment',
        submissionKey,
        contentKey: contentKeyOf([parentKey, answerer, answer]),
        findByKey: async (key) => {
          const found = await strapi.entityService.findMany('api::comment.comment', {
            filters: { submissionKey: key },
            populate: populateData,
          }) as any[];
          return found?.[0] ? { record: found[0], hash: found[0].submissionHash } : null;
        },
        findRecentByContent: async (since) => {
          const found = await strapi.entityService.findMany('api::comment.comment', {
            filters: {
              answerer,
              answer,
              ...(responsaSlug ? { responsaSlug } : { blogSlug }),
              createdAt: { $gt: since },
            },
            populate: populateData,
          }) as any[];
          return found?.[0] ?? null;
        },
        create: (hash) =>
          strapi.entityService.create('api::comment.comment', {
            data: { ...commentData, ...(submissionKey ? { submissionKey, submissionHash: hash } : {}) } as any,
            populate: populateData,
          }),
      });

      if (duplicate) {
        // Duplicate submission: return the existing record, send no second notification.
        return this.transformResponse(await this.sanitizeOutput(comment, ctx));
      }

      // Notification emails are sent in the background: awaiting SMTP here made the request slow
      // enough for clients to time out and retry (a source of duplicate comments).
      void (async () => {
      if (responsaSlug && contentData?.questioneerEmail && contentData?.questioneerEmail.trim()) {
        const questionLink = `${process.env.FRONTEND_URL || 'https://religousphilosophy.com/'}/responsa/${contentData.slug}`;

        try {
          await strapi.service("api::email.email").sendStyledEmail({
            to: contentData.questioneerEmail,
            subject: `תשובה לשאלתכם: ${contentData.title}`,
            template: 'questionResponse',
            data: {
              questioneer: contentData.questioneer,
              questionTitle: contentData.title,
              questionLink,
              plainText: `שלום ${contentData.questioneer}, קיבלתם תשובה לשאלתכם: "${contentData.title}". ניתן לראות את התשובה המלאה בקישור הבא: ${questionLink}`
            }
          });

        } catch (emailError) {
          console.error('Failed to send email notification:', emailError instanceof Error ? emailError.message : emailError);
          // Don't fail the comment creation if email fails
        }
      } else if (blogSlug && contentData?.author?.email) {
        // Send email notification to blog author
        const blogLink = `${process.env.FRONTEND_URL || 'https://religousphilosophy.com/'}/blog/${contentData.slug}`;

        try {
          await strapi.service("api::email.email").sendStyledEmail({
            to: contentData.author.email,
            subject: `תגובה חדשה לפוסט שלכם: ${contentData.title}`,
            template: 'blogComment',
            data: {
              authorName: contentData.author.name,
              blogTitle: contentData.title,
              blogLink,
              commenterName: answerer,
              plainText: `שלום ${contentData.author.name}, קיבלתם תגובה חדשה לפוסט שלכם: "${contentData.title}". ניתן לראות את התגובה בקישור הבא: ${blogLink}`
            }
          });

        } catch (emailError) {
          console.error('Failed to send email notification:', emailError instanceof Error ? emailError.message : emailError);
          // Don't fail the comment creation if email fails
        }
      }

      })().catch((error) => console.error('Comment notification failed:', error instanceof Error ? error.message : error));

      // sanitizeOutput strips private attributes (submissionKey) from the entityService result.
      return this.transformResponse(await this.sanitizeOutput(comment, ctx));
    } catch (error) {
      if (error instanceof KeyConflictError) return ctx.conflict(error.message);
      console.error('Error creating comment:', error instanceof Error ? error.message : error);
      throw error;
    }
  }
})); 