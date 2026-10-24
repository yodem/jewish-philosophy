// Minimal in-memory Strapi stand-in for the form/duplicate e2e tests.
// Never talks to a real Strapi. Control endpoints: POST /__reset, POST /__config, GET /__requests.
import http from "node:http";

const PORT = Number(process.env.MOCK_STRAPI_PORT || 14337);
const CREATE_DELAY_MS = () => state.createDelayMs;

let state;
function reset() {
  state = {
    createDelayMs: 0,
    failCreates: 0, // next N create POSTs answer 500 (after being recorded)
    requests: [], // {method, path, body}
    comments: [],
    nextId: 100,
  };
}
reset();

const pagination = { page: 1, pageSize: 25, pageCount: 1, total: 0 };
const send = (res, status, json) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(json));
};
const readBody = (req) =>
  new Promise((resolve) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      try {
        resolve(b ? JSON.parse(b) : null);
      } catch {
        resolve(null);
      }
    });
  });

function responsaPayload() {
  return {
    id: 1,
    documentId: "resp-1",
    title: "שאלה לדוגמה",
    slug: "test-question",
    content: "תוכן השאלה לדוגמה",
    questioneer: "שואל",
    publishedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    views: 0,
    categories: [],
    writings: [],
    comments: state.comments,
  };
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const path = url.pathname;
    const body = req.method === "POST" ? await readBody(req) : null;

    if (path === "/__reset") {
      reset();
      return send(res, 200, { ok: true });
    }
    if (path === "/__config") {
      Object.assign(state, body || {});
      return send(res, 200, { ok: true });
    }
    if (path === "/__requests") {
      return send(res, 200, state.requests);
    }

    if (req.method === "POST") {
      state.requests.push({ method: "POST", path, body });
      if (CREATE_DELAY_MS()) await new Promise((r) => setTimeout(r, CREATE_DELAY_MS()));
      if (state.failCreates > 0 && /^\/api\/(comments|threads|responsas)$/.test(path)) {
        state.failCreates--;
        return send(res, 500, { error: { status: 500, name: "InternalServerError", message: "boom" } });
      }
      if (path === "/api/comments" || path === "/api/threads") {
        const d = body?.data || {};
        const rec = {
          id: state.nextId++,
          documentId: `doc-${state.nextId}`,
          slug: `c-${state.nextId}`,
          answer: d.answer,
          answerer: d.answerer,
          createdAt: new Date().toISOString(),
          publishedAt: new Date().toISOString(),
          threads: [],
        };
        if (path === "/api/comments") state.comments.push(rec);
        return send(res, 200, { data: rec });
      }
      if (path === "/api/responsas") {
        return send(res, 200, { data: { id: state.nextId++, slug: body?.data?.slug } });
      }
      if (path === "/api/contact-email/send") {
        return send(res, 200, { ok: true });
      }
      return send(res, 200, { data: {} });
    }

    // GET
    if (path === "/api/responsas") {
      const f = url.searchParams.toString();
      if (f.includes("slug")) return send(res, 200, { data: [responsaPayload()], meta: { pagination } });
      return send(res, 200, { data: [], meta: { pagination } });
    }
    if (path === "/api/comments") {
      return send(res, 200, { data: state.comments, meta: { pagination } });
    }
    if (path === "/api/email-issue-categories") {
      return send(res, 200, {
        data: [{ id: 1, documentId: "cat-1", name: "כללי", description: "פנייה כללית" }],
        meta: { pagination },
      });
    }
    // Everything else: empty collection / empty single type.
    return send(res, 200, { data: [], meta: { pagination } });
  })
  .listen(PORT, () => console.log(`mock strapi on :${PORT}`));
