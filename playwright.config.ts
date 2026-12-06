import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3211);

/**
 * End-to-end tests drive the real app in a browser.
 *
 * By default they build the app and start the production server against a
 * throwaway embedded database, so they exercise exactly what gets deployed
 * and never touch development or production data. The database is emptied
 * before the server starts, so the first door opened has to seed the demo
 * city, exactly as on a fresh deployment.
 *
 * Set E2E_BASE_URL to point the same tests at an already running server
 * (for example a local dev server, or the live deployment for a smoke test).
 */
const externalBaseURL = process.env.E2E_BASE_URL;
const baseURL = externalBaseURL ?? `http://localhost:${PORT}`;

/**
 * The browser the tests drive: the Google Chrome installed on the machine by
 * default, so that no browser has to be downloaded first. Set
 * E2E_CHANNEL=chromium to use the one `npx playwright install chromium` puts
 * in place instead.
 */
const channel = process.env.E2E_CHANNEL ?? "chrome";

/** The phone the demo is walked through on: 390 by 844 points, a common phone size. */
const PHONE = { width: 390, height: 844 };

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/.results",
  fullyParallel: false,
  workers: 1,
  // A walk through the demo takes a while: each "Let an evening pass" runs the personas for half a day.
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    channel,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: PHONE, screen: PHONE, deviceScaleFactor: 2 } },
    // The demo walks act on the one shared demo city, so they run once, on the phone; the desktop only checks that the app is up.
    {
      name: "desktop",
      testMatch: "smoke.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: externalBaseURL
    ? undefined
    : {
        command: `node -e "require('fs').rmSync('.data/pglite-e2e',{recursive:true,force:true})" && npx next build && npx next start --port ${PORT}`,
        url: `${baseURL}/api/health`,
        reuseExistingServer: false,
        timeout: 300_000,
        env: {
          PGLITE_DIR: ".data/pglite-e2e",
        },
      },
});
