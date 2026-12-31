import { defineConfig } from "@playwright/test";

/**
 * Form + duplicate-render e2e. Everything runs against an in-memory mock Strapi
 * (e2e/formfix/mock-strapi.mjs) -- no real Strapi is ever contacted or written to.
 */
const MOCK_PORT = 14337;
const APP_PORT = 4310;

export default defineConfig({
  testDir: "./e2e/formfix",
  testMatch: "*.spec.ts",
  timeout: 20000,
  retries: 0,
  workers: 1,
  use: { baseURL: `http://localhost:${APP_PORT}`, screenshot: "only-on-failure" },
  webServer: [
    {
      command: `MOCK_STRAPI_PORT=${MOCK_PORT} node e2e/formfix/mock-strapi.mjs`,
      port: MOCK_PORT,
      reuseExistingServer: false,
    },
    {
      command: `NEXT_PUBLIC_STRAPI_BASE_URL=http://localhost:${MOCK_PORT} STRAPI_API_TOKEN=test pnpm exec next dev -p ${APP_PORT}`,
      port: APP_PORT,
      reuseExistingServer: false,
      timeout: 120000,
    },
  ],
});
