/**
 * Boundary helpers for controllers. Plain erasable TypeScript: unit-tested with `node --import tsx --test`.
 */

const SLUG_PATTERN = /^[\p{L}\p{N}_.%~-]{1,200}$/u;

/**
 * Client-supplied slugs end up in ORM filters, so a non-string (`{"$ne":""}`, an array) would be read
 * as a filter operator. undefined/null/'' -> absent; a bounded slug string -> value; anything else -> invalid.
 */
export function parseSlug(raw: unknown): { ok: true; slug?: string } | { ok: false } {
  if (raw === undefined || raw === null || raw === '') return { ok: true };
  if (typeof raw === 'string' && SLUG_PATTERN.test(raw)) return { ok: true, slug: raw };
  return { ok: false };
}

/** The view-count response exposes the count only: the row also holds private submissionKey/submissionHash. */
export function viewsOnly(row: { views?: number | null } | null | undefined): { views: number } {
  return { views: Number(row?.views ?? 0) };
}
