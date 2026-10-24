import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSlug, viewsOnly } from "../src/utils/input-guard";

test("parseSlug accepts ordinary and Hebrew slugs, treats empty as absent", () => {
  assert.deepEqual(parseSlug("my-post_1.2"), { ok: true, slug: "my-post_1.2" });
  assert.deepEqual(parseSlug("שאלה-על-הרמבם"), { ok: true, slug: "שאלה-על-הרמבם" });
  for (const empty of [undefined, null, ""]) assert.deepEqual(parseSlug(empty), { ok: true });
});

test("parseSlug rejects operator objects, arrays, numbers, overlong and malformed strings", () => {
  const bad: unknown[] = [
    { $ne: "" }, { $notNull: true }, ["a"], 5, true,
    "a".repeat(201), "has space", "a/b", "x$ne", "a\u0000b",
  ];
  for (const b of bad) assert.deepEqual(parseSlug(b), { ok: false }, JSON.stringify(b));
});

test("viewsOnly returns the count and never the private submission fields", () => {
  const row = { id: 1, views: 7, title: "t", submissionKey: "k".repeat(20), submissionHash: "h" };
  const out = viewsOnly(row);
  assert.deepEqual(out, { views: 7 });
  assert.equal("submissionKey" in out, false);
  assert.equal("submissionHash" in out, false);
  assert.deepEqual(viewsOnly(null), { views: 0 });
  assert.deepEqual(viewsOnly({ views: null }), { views: 0 });
});
