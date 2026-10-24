import { test, expect, type Page } from "@playwright/test";

const MOCK = "http://localhost:14337";
const RESPONSA = "/responsa/test-question";

async function mock(path: string, body?: unknown) {
  const res = await fetch(`${MOCK}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json();
}
const posts = async (path: string) =>
  ((await mock("/__requests")) as { method: string; path: string; body: any }[]).filter(
    (r) => r.method === "POST" && r.path === path
  );

const comment = (id: number, answerer: string, answer: string, extra: Record<string, unknown> = {}) => ({
  id,
  documentId: `doc-${id}`,
  slug: `slug-${id}`,
  answer,
  answerer,
  createdAt: "2026-02-01T10:00:00.000Z",
  publishedAt: "2026-02-01T10:00:00.000Z",
  threads: [],
  ...extra,
});

test.beforeEach(async () => {
  await mock("/__reset", {});
});

/** Wait until React has attached to the element (so a click runs the form action, not a native GET submit). */
async function hydrated(page: Page, selector: string) {
  await page.waitForFunction(
    (sel) => {
      const el = document.querySelector(sel);
      return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
    },
    selector
  );
}

async function gotoResponsa(page: Page) {
  await page.goto(RESPONSA);
  await expect(page.locator("#answerer")).toBeVisible();
  await hydrated(page, "#answerer");
}

test.describe("comment form", () => {
  test("submit without name keeps the body, shows the error and focuses the name field", async ({ page }) => {
    await gotoResponsa(page);
    await page.locator("#answer").fill("גוף התשובה שלא צריך להימחק");
    await page.getByRole("button", { name: "שלחו תשובה" }).click();

    await expect(page.locator("#answerer")).toBeFocused();
    await expect(page.locator("#answerer")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#answer")).toHaveValue("גוף התשובה שלא צריך להימחק");
    await expect(page.getByText("Please enter your name")).toBeVisible();
    expect(await posts("/api/comments")).toHaveLength(0);
  });

  test("submit without body keeps the name and focuses the body", async ({ page }) => {
    await gotoResponsa(page);
    await page.locator("#answerer").fill("דוד");
    await page.getByRole("button", { name: "שלחו תשובה" }).click();
    await expect(page.locator("#answer")).toBeFocused();
    await expect(page.locator("#answerer")).toHaveValue("דוד");
  });

  test("successful submit resets the form, sends the key, and renders the comment once", async ({ page }) => {
    await gotoResponsa(page);
    await page.locator("#answerer").fill("דוד");
    await page.locator("#answer").fill("תשובה ראשונה ייחודית");
    await page.getByRole("button", { name: "שלחו תשובה" }).click();

    await expect(page.locator("#answer")).toHaveValue("");
    await expect(page.locator("#answerer")).toHaveValue("");
    await expect(page.getByText("תשובה ראשונה ייחודית")).toHaveCount(1);
    const sent = await posts("/api/comments");
    expect(sent).toHaveLength(1);
    expect(sent[0].body.data.submissionKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("a new submission after success uses a fresh idempotency key", async ({ page }) => {
    await gotoResponsa(page);
    for (const text of ["אחת", "שתיים"]) {
      await page.locator("#answerer").fill("דוד");
      await page.locator("#answer").fill(`תוכן ${text}`);
      await page.getByRole("button", { name: "שלחו תשובה" }).click();
      await expect(page.locator("#answer")).toHaveValue("");
    }
    const sent = await posts("/api/comments");
    expect(sent).toHaveLength(2);
    expect(sent[0].body.data.submissionKey).not.toEqual(sent[1].body.data.submissionKey);
  });

  test("a retry after a failed submit reuses the key; editing the content rotates it", async ({ page }) => {
    await mock("/__config", { failCreates: 2 });
    await gotoResponsa(page);
    await page.locator("#answerer").fill("דוד");
    await page.locator("#answer").fill("תוכן מקורי");
    const submit = page.getByRole("button", { name: "שלחו תשובה" });
    await submit.click();
    await expect.poll(async () => (await posts("/api/comments")).length).toBe(1);
    await expect(submit).toBeEnabled();
    await submit.click(); // same content: same key
    await expect.poll(async () => (await posts("/api/comments")).length).toBe(2);
    await expect(submit).toBeEnabled();
    await page.locator("#answer").fill("תוכן ערוך"); // edited content: new key
    await submit.click();
    await expect.poll(async () => (await posts("/api/comments")).length).toBe(3);
    const keys = (await posts("/api/comments")).map((r) => r.body.data.submissionKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys[2]).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("double-click submit sends exactly one request", async ({ page }) => {
    await mock("/__config", { createDelayMs: 1500 });
    await gotoResponsa(page);
    await page.locator("#answerer").fill("דוד");
    await page.locator("#answer").fill("לחיצה כפולה");
    await page.getByRole("button", { name: "שלחו תשובה" }).dblclick();
    await page.waitForTimeout(4000);
    expect(await posts("/api/comments")).toHaveLength(1);
  });

  test("two synchronous submit events (bypassing the disabled button) still send one request", async ({ page }) => {
    await mock("/__config", { createDelayMs: 800 });
    await gotoResponsa(page);
    await page.locator("#answerer").fill("דוד");
    await page.locator("#answer").fill("שני אירועי שליחה");
    await page.locator("#answer").evaluate((el) => {
      const form = el.closest("form")!;
      form.requestSubmit();
      form.requestSubmit();
    });
    await page.waitForTimeout(3500);
    expect(await posts("/api/comments")).toHaveLength(1);
  });

  test("comment list never renders the same id twice", async ({ page }) => {
    const dup = comment(7, "כותב", "גוף כפול ייחודי", {
      threads: [
        { id: 70, documentId: "t-70", slug: "t-70", answer: "תגובת משנה כפולה", answerer: "מגיב", createdAt: "2026-02-01T11:00:00.000Z" },
        { id: 70, documentId: "t-70", slug: "t-70", answer: "תגובת משנה כפולה", answerer: "מגיב", createdAt: "2026-02-01T11:00:00.000Z" },
      ],
    });
    await mock("/__config", { comments: [dup, dup, comment(8, "אחר", "גוף אחר")] });
    await page.goto(RESPONSA);
    await expect(page.getByText("גוף אחר")).toHaveCount(1);
    await expect(page.getByText("גוף כפול ייחודי")).toHaveCount(1);
    await expect(page.getByText("תגובת משנה כפולה")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: /תשובות \(2\)/ })).toBeVisible();
  });
});

test.describe("thread (reply) form", () => {
  test("submit without name keeps body and focuses name", async ({ page }) => {
    await mock("/__config", { comments: [comment(5, "כותב", "תשובה להגיב עליה")] });
    await page.goto(RESPONSA);
    await page.getByRole("button", { name: "הגיבו" }).first().click();
    const reply = page.locator("form").filter({ has: page.locator('input[name="parentCommentSlug"]') });
    await expect(reply).toBeVisible();
    await hydrated(page, "form:has(input[name=parentCommentSlug]) textarea");
    await reply.locator("textarea[name=answer]").fill("גוף תגובת משנה");
    await reply.getByRole("button", { name: "שלחו תשובה" }).click();
    await expect(reply.locator("input[name=answerer]")).toBeFocused();
    await expect(reply.locator("textarea[name=answer]")).toHaveValue("גוף תגובת משנה");
    expect(await posts("/api/threads")).toHaveLength(0);
  });
});

test.describe("question form", () => {
  async function open(page: Page) {
    await page.goto("/responsa");
    const openBtn = page.getByRole("button", { name: "שאלו שאלה חדשה" });
    await expect(openBtn).toBeVisible();
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.includes("שאלו שאלה חדשה"));
      return !!b && Object.keys(b).some((k) => k.startsWith("__reactProps"));
    });
    await openBtn.click();
    await expect(page.locator("#title")).toBeVisible();
  }

  test("submit without name keeps every field and focuses the name field", async ({ page }) => {
    await open(page);
    await page.locator("#title").fill("כותרת השאלה");
    await page.locator("#questioneerEmail").fill("a@b.co");
    await page.locator("#content").fill("תוכן שאלה ארוך מספיק");
    await page.getByRole("button", { name: "שלחו שאלה" }).click();

    await expect(page.locator("#questioneer")).toBeFocused();
    await expect(page.locator("#questioneer")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#title")).toHaveValue("כותרת השאלה");
    await expect(page.locator("#questioneerEmail")).toHaveValue("a@b.co");
    await expect(page.locator("#content")).toHaveValue("תוכן שאלה ארוך מספיק");
    expect(await posts("/api/responsas")).toHaveLength(0);
  });

  test("successful submit resets the form and sends one request with a key", async ({ page }) => {
    await open(page);
    await page.locator("#title").fill("כותרת השאלה");
    await page.locator("#questioneer").fill("שואל");
    await page.locator("#content").fill("תוכן שאלה ארוך מספיק");
    await page.getByRole("button", { name: "שלחו שאלה" }).dblclick();
    await expect(page.getByRole("heading", { name: "לעבור לעמוד השאלה?" })).toBeVisible();
    await page.getByRole("button", { name: "לא, תודה" }).click();
    await expect(page.locator("#title")).toHaveValue("");
    await expect(page.locator("#content")).toHaveValue("");
    const sent = await posts("/api/responsas");
    expect(sent).toHaveLength(1);
    expect(sent[0].body.data.submissionKey).toMatch(/^[0-9a-f-]{36}$/);
  });
});

test.describe("contact form", () => {
  test("submit without name keeps the other fields and focuses the name field", async ({ page }) => {
    await page.goto("/contact");
    await expect(page.locator("#name")).toBeVisible();
    await hydrated(page, "#name");
    await page.locator("#email").fill("a@b.co");
    await page.locator("#subject").fill("נושא הפנייה");
    await page.locator("#message").fill("הודעה ארוכה מספיק לשליחה");
    await page.getByRole("button", { name: "שלחו הודעה" }).click();

    await expect(page.locator("#name")).toBeFocused();
    await expect(page.locator("#name")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#email")).toHaveValue("a@b.co");
    await expect(page.locator("#subject")).toHaveValue("נושא הפנייה");
    await expect(page.locator("#message")).toHaveValue("הודעה ארוכה מספיק לשליחה");
    expect(await posts("/api/contact-email/send")).toHaveLength(0);
  });
});
