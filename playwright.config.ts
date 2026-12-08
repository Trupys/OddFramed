import { defineConfig } from "@playwright/test";

/**
 * Visual regression tests: they guard the design. Every page is rendered from
 * fixed fixture data (tests/fixtures) served by a mock Supabase, then compared
 * pixel-by-pixel with the approved screenshots in tests/visual/__screenshots__.
 *
 *   npm run test:visual              # compare against approved screenshots
 *   npm run test:visual -- --update-snapshots   # approve a deliberate change
 *
 * Set BASE_URL to test an already running server instead of starting one.
 */
const MOCK_PORT = 54329;
const MOCK_R2_PORT = 54331;
const APP_PORT = 3100;

/** The app under test talks only to the mock Supabase and mock R2. */
export const TEST_SERVER_ENV: Record<string, string> = {
  NEXT_DIST_DIR: ".next-test",
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
  NEXT_PUBLIC_IMAGE_RESIZE_HOST: "",
  // A fake Mapbox token: the real one (from .env.local) would make every test
  // run use up the account's map loads. Tests answer Mapbox themselves (tests/test.ts).
  NEXT_PUBLIC_MAPBOX_TOKEN: "pk.test-only-not-a-real-token",
  R2_ACCOUNT_ID: "test-account",
  R2_ACCESS_KEY_ID: "test-access-key",
  R2_SECRET_ACCESS_KEY: "test-secret-key",
  R2_BUCKET_NAME: "photo-storage",
  R2_ENDPOINT: `http://127.0.0.1:${MOCK_R2_PORT}`,
  NEXT_PUBLIC_R2_PUBLIC_URL: `http://127.0.0.1:${MOCK_R2_PORT}/photo-storage`,
  // Checkout stays unconfigured (no API key); the webhook is verified with a
  // test secret so signed events can be tested end to end.
  STRIPE_SECRET_KEY: "",
  STRIPE_WEBHOOK_SECRET: "whsec_test_oddframed",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  SIGNUP_IP_SECRET: "test-signup-secret",
  NEXT_TELEMETRY_DISABLED: "1",
};
const baseURL = process.env.BASE_URL ?? `http://127.0.0.1:${APP_PORT}`;

export default defineConfig({
  testDir: "tests",
  testMatch: ["visual/**/*.spec.ts", "e2e/**/*.spec.ts"],
  snapshotPathTemplate:
    (process.env.VISUAL_SNAPSHOT_DIR ?? "{testDir}/visual/__screenshots__") +
    "/{platform}/{projectName}/{arg}{ext}",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  expect: {
    toHaveScreenshot: { maxDiffPixels: 0, animations: "disabled", caret: "hide" },
  },
  use: {
    baseURL,
    // Uses the installed Google Chrome, so no browser download is needed.
    channel: "chrome",
    trace: "retain-on-failure",
  },
  // The design is checked at four screen sizes; functional (e2e) tests run once, on desktop.
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    {
      name: "mobile",
      testMatch: "visual/**/*.spec.ts",
      use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    },
    {
      name: "tablet",
      testMatch: "visual/**/*.spec.ts",
      use: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true },
    },
    {
      // A small landscape panel, like an e-paper desk display.
      name: "epaper",
      testMatch: "visual/**/*.spec.ts",
      use: { viewport: { width: 800, height: 480 } },
    },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : [
        {
          command: "node tests/mock-supabase.mjs",
          url: `http://127.0.0.1:${MOCK_PORT}/health`,
          reuseExistingServer: true,
          env: { MOCK_SUPABASE_PORT: String(MOCK_PORT), MOCK_R2_PORT: String(MOCK_R2_PORT) },
        },
        {
          // Separate build folder so tests never overwrite your real .next build.
          command: `npm run build && npm run start -- -p ${APP_PORT}`,
          url: baseURL,
          reuseExistingServer: false,
          timeout: 240_000,
          env: TEST_SERVER_ENV,
        },
      ],
});
