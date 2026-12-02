/**
 * Pure helpers shared by the form server actions and the client components.
 * (Kept out of `data/action.ts`: a "use server" file may only export async functions.)
 */

export type FormValues = Record<string, string>;

/** Read the named string fields out of a FormData so they can be echoed back in the action state. */
export function collectValues(formData: FormData, fields: readonly string[]): FormValues {
  const values: FormValues = {};
  for (const field of fields) {
    const raw = formData.get(field);
    if (typeof raw === "string") values[field] = raw;
  }
  return values;
}

/** Idempotency key for one logical submission (reused while the user retries after a failure). */
export function newSubmissionKey(): string {
  return globalThis.crypto.randomUUID();
}

/** Validate a client-provided key; anything else is dropped (the server then falls back to content dedupe). */
export function sanitizeSubmissionKey(raw: unknown): string | undefined {
  return typeof raw === "string" && /^[0-9a-fA-F-]{16,64}$/.test(raw) ? raw : undefined;
}

type Identifiable = { id?: number | string; documentId?: string };

/**
 * Drop repeated records, keeping the first occurrence. Strapi v5 can return the same document
 * under several row ids (draft + published) and a refresh can race a revalidated list, so the
 * identity is `documentId` when present, else `id`.
 */
export function dedupeById<T extends Identifiable>(items: readonly T[] | null | undefined): T[] {
  if (!items) return [];
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = item.documentId ?? (item.id !== undefined ? `id:${item.id}` : undefined);
    if (key === undefined) {
      out.push(item);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
