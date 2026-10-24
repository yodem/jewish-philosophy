import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSlug } from "../src/utils/input-guard";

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
