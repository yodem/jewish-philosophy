/**
 * responsa controller
 */

import { factories } from '@strapi/strapi';
import { contentKeyOf, createOnce } from '../../../utils/submission-guard';

export default factories.createCoreController('api::responsa.responsa', ({ strapi }) => ({
  async create(ctx) {
    // Auto-publish user-submitted questions so they appear on the site immediately
    if (!ctx.query.status) {
      ctx.query.status = 'published';
    }

    // Idempotent create: concurrent duplicates, retries with the same key and identical content
    // within 30 s all resolve to the first record (see utils/submission-guard).
    const incoming = ctx.request?.body?.data;
    let response: any;
    if (incoming?.questioneer && incoming?.title && incoming?.content) {
      const { record, duplicate } = await createOnce<any>({
        scope: 'responsa',
        submissionKey: incoming.submissionKey,
        contentKey: contentKeyOf([incoming.questioneer, incoming.title, incoming.content]),
        findByKey: (key) =>
          strapi.db.query('api::responsa.responsa').findOne({ where: { submissionKey: key } }),
        findRecentByContent: (since) =>
          strapi.db.query('api::responsa.responsa').findOne({
            where: {
              questioneer: incoming.questioneer,
              title: incoming.title,
              content: incoming.content,
              createdAt: { $gt: since },
            },
          }),
        create: () => super.create(ctx),
      });

      if (duplicate) {
        // Duplicate submission: return the existing record, skip re-sending the email.
        // (db.query rows are bare records, super.create() results are already { data })
        if (record?.data) return record;
        return this.transformResponse(await this.sanitizeOutput(record, ctx));
      }
      response = record;
    } else {
      response = await super.create(ctx);
    }

    // Confirmation email runs in the background: awaiting SMTP made the request slow enough for
    // clients to time out and retry.
    void (async () => {
    try {
      // Get the created responsa with its data
      const responsa = response.data;

      if (responsa?.questioneerEmail && responsa?.questioneerEmail.trim() && responsa?.title) {
        const questionLink = `${process.env.FRONTEND_URL || 'https://religousphilosophy.com/'}/responsa/${responsa.slug}`;

        // Send confirmation email to the questioneer
        await strapi.service("api::email.email").sendStyledEmail({
          to: responsa.questioneerEmail,
          subject: `השאלה שלכם התקבלה: ${responsa.title}`,
          template: 'questionConfirmation',
          data: {
            questioneer: responsa.questioneer,
            questionTitle: responsa.title,
            questionLink,
            plainText: `שלום ${responsa.questioneer}, השאלה שלכם "${responsa.title}" התקבלה בהצלחה! ניתן לצפות בה בקישור הבא: ${questionLink}`
          }
        });
      }
    } catch (error) {
      console.error('Failed to send question confirmation email:', error instanceof Error ? error.message : error);
      // Don't fail the question creation if email fails
    }
    })();

    return response;
  },

  async updateViewCount(ctx) {
    try {
      const { id } = ctx.params;
      const responsa = await strapi.db.query("api::responsa.responsa").findOne({
        where: { id },
        select: ["views"],  
      });

      if (!responsa) {
        return ctx.notFound("Responsa not found");
      }
      
      const updatedResponsa = await strapi.db.query("api::responsa.responsa").update({
        where: { id },
        data: {
          views: (responsa.views || 0) + 1,
        },
      });

      return ctx.send({ message: "View count updated", data: updatedResponsa });
    } catch (error) {
      console.error("Error updating view count:", error);
      return ctx.badRequest("Failed to update view count");
    }
  },
})); 