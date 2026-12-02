import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createOnce,
  contentKeyOf,
  parseSubmissionKey,
  KeyConflictError,
  DEDUPE_WINDOW_MS,
} from "../src/utils/submission-guard";

type Rec = { id: number; key?: string; hash?: string; content: string; createdAt: number };

const K1 = "11111111-1111-4111-8111-111111111111";
const K2 = "22222222-2222-4222-8222-222222222222";
const K3 = "33333333-3333-4333-8333-333333333333";

function fakeDb(latencyMs = 0, opts: { failFirstCreate?: boolean; uniqueIndex?: boolean } = {}) {
  const rows: Rec[] = [];
  let id = 0;
  let clock = 1_000_000;
  let creates = 0;
  const sleep = () => new Promise((r) => setTimeout(r, latencyMs));
  const submit = (content: string, key?: string) =>
    createOnce<Rec>({
      scope: "comment",
      submissionKey: key,
      contentKey: contentKeyOf([content, "author", "parent-1"]),
      now: () => clock,
      findByKey: async (k) => {
        await sleep();
        const r = rows.find((x) => x.key === k);
        return r ? { record: r, hash: r.hash } : null;
      },
      findRecentByContent: async (since) => {
        await sleep();
        return rows.find((r) => r.content === content && r.createdAt > since.getTime()) ?? null;
      },
      create: async (hash) => {
        await sleep();
        creates++;
        if (opts.failFirstCreate && creates === 1) throw new Error("boom");
        if (opts.uniqueIndex && key && rows.some((r) => r.key === key)) {
          throw new Error("UNIQUE constraint failed: comments.submission_key");
        }
        const rec = { id: ++id, key, hash, content, createdAt: clock };
        rows.push(rec);
        return rec;
      },
    });
  return { rows, submit, advance: (ms: number) => (clock += ms) };
}

test("parseSubmissionKey accepts bounded strings and rejects operator objects", () => {
  assert.deepEqual(parseSubmissionKey(undefined), { ok: true });
  assert.deepEqual(parseSubmissionKey(K1), { ok: true, key: K1 });
  assert.equal(parseSubmissionKey({ $notNull: true }).ok, false);
  assert.equal(parseSubmissionKey(["a"]).ok, false);
  assert.equal(parseSubmissionKey("short").ok, false);
  assert.equal(parseSubmissionKey("x".repeat(65)).ok, false);
  assert.equal(parseSubmissionKey(123456789012345678).ok, false);
});

test("two concurrent identical keyed submissions create one record", async () => {
  const db = fakeDb(10);
  const [a, b] = await Promise.all([db.submit("hello", K1), db.submit("hello", K1)]);
  assert.equal(db.rows.length, 1);
  assert.equal(a.record.id, b.record.id);
  assert.deepEqual([a.duplicate, b.duplicate].sort(), [false, true]);
});

test("same key, different payload in flight: second gets a conflict, one record", async () => {
  const db = fakeDb(10);
  const res = await Promise.allSettled([db.submit("A", K1), db.submit("B", K1)]);
  assert.equal(db.rows.length, 1);
  assert.equal(res.filter((r) => r.status === "rejected" && r.reason instanceof KeyConflictError).length, 1);
});

test("same key, different payload later: KeyConflictError and nothing stored", async () => {
  const db = fakeDb();
  await db.submit("A", K1);
  await assert.rejects(db.submit("B", K1), KeyConflictError);
  assert.equal(db.rows.length, 1);
});

test("keyless concurrent identical content still creates one", async () => {
  const db = fakeDb(10);
  await Promise.all([db.submit("same"), db.submit("same"), db.submit("same")]);
  assert.equal(db.rows.length, 1);
});

test("keyless identical content inside the window returns the existing record", async () => {
  const db = fakeDb();
  const first = await db.submit("hello");
  db.advance(DEDUPE_WINDOW_MS - 1000);
  const second = await db.submit("hello");
  assert.equal(second.duplicate, true);
  assert.equal(second.record.id, first.record.id);
  assert.equal(db.rows.length, 1);
});

test("keyless identical content after the window creates a new record", async () => {
  const db = fakeDb();
  await db.submit("hello");
  db.advance(DEDUPE_WINDOW_MS + 1000);
  assert.equal((await db.submit("hello")).duplicate, false);
  assert.equal(db.rows.length, 2);
});

test("a NEW key with identical content inside the window is a new submission", async () => {
  const db = fakeDb();
  const first = await db.submit("hello", K1);
  db.advance(1000);
  const second = await db.submit("hello", K2);
  assert.equal(second.duplicate, false);
  assert.notEqual(second.record.id, first.record.id);
  assert.equal(db.rows.length, 2);
});

test("retrying each key long after the window returns its own record, never creates", async () => {
  const db = fakeDb();
  const a = await db.submit("hello", K1);
  db.advance(1000);
  const b = await db.submit("hello", K2); // identical content, different key
  db.advance(10 * 60_000);
  const retryA = await db.submit("hello", K1);
  const retryB = await db.submit("hello", K2);
  assert.equal(retryA.record.id, a.record.id);
  assert.equal(retryB.record.id, b.record.id);
  assert.equal(retryA.duplicate && retryB.duplicate, true);
  assert.equal(db.rows.length, 2);
});

test("different content is never deduped", async () => {
  const db = fakeDb();
  await db.submit("one", K1);
  await db.submit("two", K2);
  assert.equal(db.rows.length, 2);
});

test("three concurrent identical calls where the first create throws: exactly one record", async () => {
  const db = fakeDb(10, { failFirstCreate: true });
  const res = await Promise.allSettled([db.submit("x", K3), db.submit("x", K3), db.submit("x", K3)]);
  assert.equal(db.rows.length, 1);
  assert.equal(res.filter((r) => r.status === "fulfilled").length >= 2, true);
});

test("same for keyless calls", async () => {
  const db = fakeDb(10, { failFirstCreate: true });
  await Promise.allSettled([db.submit("y"), db.submit("y"), db.submit("y")]);
  assert.equal(db.rows.length, 1);
});

test("a unique violation from another process resolves to the existing record", async () => {
  // Simulates another instance inserting between our lookup and our insert.
  const rows: Rec[] = [];
  let lookups = 0;
  const other: Rec = { id: 99, key: K1, hash: undefined, content: "z", createdAt: 0 };
  const res = await createOnce<Rec>({
    scope: "thread",
    submissionKey: K1,
    contentKey: "z",
    findByKey: async () => (++lookups === 1 ? null : { record: other, hash: other.hash }),
    findRecentByContent: async () => null,
    create: async () => {
      rows.push(other);
      throw new Error("UNIQUE constraint failed: threads.submission_key");
    },
  });
  assert.equal(res.duplicate, true);
  assert.equal(res.record.id, 99);
});
