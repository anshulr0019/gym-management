import { defineConfig } from "@playwright/test";

const origin = "http://127.0.0.1:3111";
const provider = "http://127.0.0.1:54395";
const env = { SITE_URL: origin, SUPABASE_URL: provider, SUPABASE_PUBLISHABLE_KEY: "test-publishable-key", JOIN_CODE_PEPPER: "test-only-join-code-pepper-not-production", SUPABASE_SECRET_KEY: "test-service-key", RECEIPT_LINK_SIGNING_KEY: "local-test-receipt-key-32-characters-only" };

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  workers: 1,
  use: { baseURL: origin, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    channel: process.env.PLAYWRIGHT_USE_CHROME === "1" ? "chrome" : undefined, trace: "retain-on-failure" },
  webServer: [
    { command: "node tests/e2e/backend.mjs", url: `${provider}/health`, reuseExistingServer: false },
    { command: "npm run dev -- --port 3111", url: origin, env, reuseExistingServer: false, timeout: 60_000 },
  ],
});
