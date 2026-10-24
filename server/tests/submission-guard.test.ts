import { test } from "node:test";
import assert from "node:assert/strict";
import { createOnce, contentKeyOf, DEDUPE_WINDOW_MS } from "../src/utils/submission-guard.ts";

type Rec = { id: number; key?: string; content: string; createdAt: number };

function fakeDb(latencyMs = 0) {
  const rows: Rec[] = [];
  let id = 0;
  let clock = 1_000_000;
  const sleep = () => new Promise((r) => setTimeout(r, latencyMs));
  const submit = (content: string, key?: string) =>
    createOnce<Rec>({
      scope: "comment",
      submissionKey: key,
      contentKey: contentKeyOf([content, "author", "parent-1"]),
      now: () => clock,
      findByKey: async (k) => (await sleep(), rows.find((r) => r.key === k) ?? null),
      findRecentByContent: async (since) =>
        (await sleep(), rows.find((r) => r.content === content && r.createdAt > since.getTime()) ?? null),
      create: async () => {
        await sleep();
        const rec = { id: ++id, key, content, createdAt: clock };
        rows.push(rec);
        return rec;
      },
    });
  return { rows, submit, advance: (ms: number) => (clock += ms) };
}

test("two concurrent identical submissions create one record", async () => {
  const db = fakeDb(10);
  const [a, b] = await Promise.all([db.submit("hello", "key-1"), db.submit("hello", "key-1")]);
  assert.equal(db.rows.length, 1);
  assert.equal(a.record.id, b.record.id);
  assert.deepEqual([a.duplicate, b.duplicate].sort(), [false, true]);
});

test("concurrent identical content with different keys (no key) still creates one", async () => {
  const db = fakeDb(10);
  await Promise.all([db.submit("same"), db.submit("same"), db.submit("same")]);
  assert.equal(db.rows.length, 1);
});

test("identical content within the window returns the existing record", async () => {
  const db = fakeDb();
  const first = await db.submit("hello");
  db.advance(DEDUPE_WINDOW_MS - 1000);
  const second = await db.submit("hello");
  assert.equal(second.duplicate, true);
  assert.equal(second.record.id, first.record.id);
  assert.equal(db.rows.length, 1);
});

test("identical content after the window creates a new record", async () => {
  const db = fakeDb();
  await db.submit("hello");
  db.advance(DEDUPE_WINDOW_MS + 1000);
  const again = await db.submit("hello");
  assert.equal(again.duplicate, false);
  assert.equal(db.rows.length, 2);
});

test("a retry with the same idempotency key long after the window returns the stored record", async () => {
  const db = fakeDb();
  const first = await db.submit("hello", "key-retry");
  db.advance(10 * 60_000); // client timed out, user retried minutes later
  const retry = await db.submit("hello", "key-retry");
  assert.equal(retry.duplicate, true);
  assert.equal(retry.record.id, first.record.id);
  assert.equal(db.rows.length, 1);
});

test("different content is never deduped", async () => {
  const db = fakeDb();
  await db.submit("one", "k1");
  await db.submit("two", "k2");
  assert.equal(db.rows.length, 2);
});

test("a failed first attempt does not poison the lock", async () => {
  let calls = 0;
  const opts = {
    scope: "comment",
    contentKey: "x",
    findByKey: async () => null,
    findRecentByContent: async () => null,
    create: async () => {
      calls++;
      if (calls === 1) throw new Error("boom");
      return { id: calls };
    },
  };
  await assert.rejects(createOnce(opts as any), /boom/);
  const ok = await createOnce(opts as any);
  assert.equal(ok.duplicate, false);
});
