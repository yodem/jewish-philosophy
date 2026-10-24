/**
 * Idempotent create for user submissions (comments, threads, questions).
 *
 * Three layers, cheapest first:
 *  1. in-flight map: a concurrent identical submission awaits the first one (closes the
 *     check-then-insert race of a plain "find then create" guard);
 *  2. idempotency key: the client sends one uuid per logical submission and reuses it when the
 *     user retries after a timeout/error, so a retry returns the stored record even long after
 *     the content window;
 *  3. content window: identical body + answerer + parent created in the last 30 s.
 *
 * Plain erasable TypeScript on purpose: it is unit-tested with `node --test` (see ../../tests).
 */

export const DEDUPE_WINDOW_MS = 30_000;

export interface GuardOptions<T> {
  /** Content type, namespaces the locks ("comment" | "thread" | "responsa"). */
  scope: string;
  /** Client idempotency key (uuid) or undefined for old clients. */
  submissionKey?: string | null;
  /** Stable string identifying "the same submission" by content (body + author + parent). */
  contentKey: string;
  findByKey: (submissionKey: string) => Promise<T | null | undefined>;
  findRecentByContent: (since: Date) => Promise<T | null | undefined>;
  create: () => Promise<T>;
  now?: () => number;
}

export interface GuardResult<T> {
  record: T;
  /** True when an existing record was returned and nothing was created. */
  duplicate: boolean;
}

const inFlight = new Map<string, Promise<GuardResult<unknown>>>();

export function contentKeyOf(parts: Array<string | number | null | undefined>): string {
  return JSON.stringify(parts.map((p) => (p === undefined || p === null ? null : String(p))));
}

export async function createOnce<T>(options: GuardOptions<T>): Promise<GuardResult<T>> {
  const { scope, submissionKey, contentKey, findByKey, findRecentByContent, create } = options;
  const now = options.now ?? Date.now;
  const lock = `${scope}:${contentKey}`;

  const running = inFlight.get(lock);
  if (running) {
    try {
      const first = (await running) as GuardResult<T>;
      return { record: first.record, duplicate: true };
    } catch {
      // The first attempt failed; fall through and try ourselves.
    }
  }

  const attempt = (async (): Promise<GuardResult<T>> => {
    if (submissionKey) {
      const byKey = await findByKey(submissionKey);
      if (byKey) return { record: byKey, duplicate: true };
    }
    const recent = await findRecentByContent(new Date(now() - DEDUPE_WINDOW_MS));
    if (recent) return { record: recent, duplicate: true };
    return { record: await create(), duplicate: false };
  })();

  inFlight.set(lock, attempt);
  try {
    return await attempt;
  } finally {
    if (inFlight.get(lock) === attempt) inFlight.delete(lock);
  }
}
