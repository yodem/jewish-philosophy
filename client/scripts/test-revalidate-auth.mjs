/**
 * Runs the real POST handler of /api/revalidate with next/cache and next/server stubbed.
 * Run: node scripts/test-revalidate-auth.mjs   (Node >= 23.6, for TypeScript type stripping)
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = {
  "next/cache": `
    export const calls = [];
    export const revalidatePath = (path) => calls.push(path);
    export const revalidateTag = (tag) => calls.push("tag:" + tag);`,
  "next/server": `
    export class NextRequest {}
    export const NextResponse = { json: (body, init) => Response.json(body, init) };`,
};

registerHooks({
  resolve: (specifier, context, next) =>
    specifier in stubs ? { url: `stub:${specifier}`, shortCircuit: true } : next(specifier, context),
  load: (url, context, next) =>
    url.startsWith("stub:")
      ? { format: "module", source: stubs[url.slice(5)], shortCircuit: true }
      : next(url, context),
});

const { calls } = await import("next/cache");
const { POST } = await import("../src/app/api/revalidate/route.ts");

async function post({ env, query, header, body = { model: "blog", entry: { slug: "a" } } }) {
  if (env === undefined) delete process.env.REVALIDATE_SECRET;
  else process.env.REVALIDATE_SECRET = env;
  calls.length = 0;

  const url = new URL("http://localhost/api/revalidate");
  if (query !== undefined) url.searchParams.set("secret", query);
  const request = {
    nextUrl: url,
    headers: new Headers(header === undefined ? {} : { authorization: header }),
    json: async () => body,
  };

  const response = await POST(request);
  return { status: response.status, calls: [...calls] };
}

const denied = { status: 401, calls: [] };
const blogRefresh = { status: 200, calls: ["/blog/a", "/", "/blog"] };

const cases = [
  ["unset secret, nothing sent", {}, denied],
  ["unset secret, query and header sent", { query: "x", header: "Bearer x" }, denied],
  ["empty secret, empty query", { env: "", query: "" }, denied],
  ["wrong query secret", { env: "s", query: "nope" }, denied],
  ["wrong header secret", { env: "s", header: "Bearer nope" }, denied],
  ["right header refreshes the blog and /", { env: "s", header: "Bearer s" }, blogRefresh],
  ["right query refreshes the blog and /", { env: "s", query: "s" }, blogRefresh],
  [
    "newsletter-signup refreshes nothing",
    { env: "s", header: "Bearer s", body: { model: "newsletter-signup", entry: {} } },
    { status: 200, calls: [] },
  ],
];

let failed = 0;
for (const [name, input, expected] of cases) {
  try {
    assert.deepEqual(await post(input), expected);
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n${error.message}`);
  }
}

console.log(`${cases.length - failed}/${cases.length} passed`);
process.exitCode = failed ? 1 : 0;
