/**
 * Idempotent create for user submissions (comments, threads, questions).
 *
 * Semantics (decided explicitly):
 *  - A request WITH an idempotency key (uuid-like, validated by parseSubmissionKey) is identified
 *    by that key alone. The key is bound to a hash of its payload:
 *      same key + same payload      -> the stored record (duplicate, nothing created)
 *      same key + different payload -> KeyConflictError (HTTP 409); clients rotate the key when
 *                                      the content changes
 *      new key                      -> always a new submission, even when the content equals a
 *                                      recent one (the user may legitimately post the same text
 *                                      twice). Because every accepted key owns its record, a later
 *                                      retry of that key can never create a second one.
 *  - A request WITHOUT a key (legacy client / direct API) falls back to the content window:
 *    identical body + author + parent within 30 s returns the existing record.
 *  - Concurrency: an in-process lock per key (or per content for keyless requests) serialises
 *    overlapping requests; waiters re-acquire the lock if the first attempt failed, so a failure
 *    never produces two creates. Across processes the unique `submissionKey` column is the
 *    arbiter: a unique violation on create is resolved to "return the existing record".
 *
 * Plain erasable TypeScript on purpose: it is unit-tested with `node --import tsx --test`.
 */
import { createHash } from 'node:crypto';

export const DEDUPE_WINDOW_MS = 30_000;
const KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export class KeyConflictError extends Error {
  constructor() {
    super('submissionKey was already used with a different payload');
    this.name = 'KeyConflictError';
  }
}

/** undefined/null -> no key; valid string -> key; anything else (objects, operators, long strings) -> invalid. */
export function parseSubmissionKey(raw: unknown): { ok: true; key?: string } | { ok: false } {
  if (raw === undefined || raw === null || raw === '') return { ok: true };
  if (typeof raw === 'string' && KEY_PATTERN.test(raw)) return { ok: true, key: raw };
  return { ok: false };
}

export function contentKeyOf(parts: Array<string | number | null | undefined>): string {
  return JSON.stringify(parts.map((p) => (p === undefined || p === null ? null : String(p))));
}

export function hashOf(contentKey: string): string {
  return createHash('sha256').update(contentKey).digest('hex');
}

export function isUniqueViolation(error: unknown): boolean {
  const text = `${(error as any)?.code ?? ''} ${(error as any)?.message ?? ''} ${(error as any)?.details?.errors?.map?.((e: any) => e?.message).join(' ') ?? ''}`;
  return /unique|duplicate key|SQLITE_CONSTRAINT|23505|must be unique/i.test(text);
}

export interface StoredByKey<T> {
  record: T;
  /** payload hash stored with the key */
  hash?: string | null;
}

export interface GuardOptions<T> {
  /** Content type, namespaces the locks ("comment" | "thread" | "responsa"). */
  scope: string;
  /** Validated idempotency key or undefined. */
  submissionKey?: string | null;
  /** Stable string identifying the payload (body + author + parent). */
  contentKey: string;
  findByKey: (submissionKey: string) => Promise<StoredByKey<T> | null | undefined>;
  findRecentByContent: (since: Date) => Promise<T | null | undefined>;
  /** Receives the payload hash so it can be stored with the key. */
  create: (hash: string) => Promise<T>;
  now?: () => number;
}

export interface GuardResult<T> {
  record: T;
  /** True when an existing record was returned and nothing was created. */
  duplicate: boolean;
}

interface Running {
  hash: string;
  promise: Promise<GuardResult<unknown>>;
}
const inFlight = new Map<string, Running>();

export async function createOnce<T>(options: GuardOptions<T>): Promise<GuardResult<T>> {
  const { scope, submissionKey, contentKey, findByKey, findRecentByContent, create } = options;
  const now = options.now ?? Date.now;
  const hash = hashOf(contentKey);
  const lock = submissionKey ? `${scope}:key:${submissionKey}` : `${scope}:content:${hash}`;

  // Wait for an overlapping attempt; if it failed, loop and re-acquire (never fall through
  // independently with other waiters). No await between the final get() and set() below.
  for (;;) {
    const running = inFlight.get(lock);
    if (!running) break;
    try {
      const first = (await running.promise) as GuardResult<T>;
      if (submissionKey && running.hash !== hash) throw new KeyConflictError();
      return { record: first.record, duplicate: true };
    } catch (error) {
      if (error instanceof KeyConflictError) throw error;
      // first attempt failed: re-check the lock
    }
  }

  const resolveByKey = async (key: string): Promise<GuardResult<T> | null> => {
    const stored = await findByKey(key);
    if (!stored) return null;
    if (stored.hash && stored.hash !== hash) throw new KeyConflictError();
    return { record: stored.record, duplicate: true };
  };

  const attempt = (async (): Promise<GuardResult<T>> => {
    if (submissionKey) {
      const existing = await resolveByKey(submissionKey);
      if (existing) return existing;
    } else {
      const recent = await findRecentByContent(new Date(now() - DEDUPE_WINDOW_MS));
      if (recent) return { record: recent, duplicate: true };
    }
    try {
      return { record: await create(hash), duplicate: false };
    } catch (error) {
      // Another process won the unique(submissionKey) race: return its record.
      if (submissionKey && isUniqueViolation(error)) {
        const existing = await resolveByKey(submissionKey);
        if (existing) return existing;
      }
      throw error;
    }
  })();

  inFlight.set(lock, { hash, promise: attempt });
  try {
    return await attempt;
  } finally {
    if (inFlight.get(lock)?.promise === attempt) inFlight.delete(lock);
  }
}
