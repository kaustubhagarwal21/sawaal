import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3211);

/**
 * End-to-end tests drive the real app in a browser.
 *
 * By default they build the app and start the production server against a
 * throwaway embedded database, so they exercise exactly what gets deployed
 * and never touch development or production data.
 *
 * Set E2E_BASE_URL to point the same tests at an already running server
 * (for example a local dev server, or the live deployment for a smoke test).
 */
const externalBaseURL = process.env.E2E_BASE_URL;
const baseURL = externalBaseURL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/.results",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: externalBaseURL
    ? undefined
    : {
        command: `npx next build && npx next start --port ${PORT}`,
        url: `${baseURL}/api/health`,
        reuseExistingServer: false,
        timeout: 300_000,
        env: {
          PGLITE_DIR: ".data/pglite-e2e",
        },
      },
});
