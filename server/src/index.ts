// import type { Core } from '@strapi/strapi';

/**
 * Strapi 5 only validates `unique: true` in the application layer (no DB constraint), which two
 * Strapi instances can race past. The idempotency key needs a real DB guarantee, so bootstrap
 * creates a partial unique index per table. A document has a draft and a published row that share
 * the key, hence the (published_at IS NULL) discriminator: at most one draft row and one published
 * row per key. Idempotent (IF NOT EXISTS) and non-fatal.
 */
const KEYED_TABLES = ['comments', 'threads', 'responsas'];

export default {
  register(/* { strapi }: { strapi: Core.Strapi } */) {},

  async bootstrap({ strapi }: { strapi: any }) {
    for (const table of KEYED_TABLES) {
      try {
        await strapi.db.connection.raw(
          `CREATE UNIQUE INDEX IF NOT EXISTS ${table}_submission_key_uq ON ${table} (submission_key, (published_at IS NULL)) WHERE submission_key IS NOT NULL`
        );
      } catch (error) {
        strapi.log.warn(`Could not create unique submission_key index on ${table}: ${error instanceof Error ? error.message : error}`);
      }
    }
  },
};
