import path from "node:path";

import { test as base, expect, type Locator, type Page } from "@playwright/test";

/**
 * What every walk through the demo shares.
 *
 * Each test gets a page that is watched from start to finish for the three
 * things no screen may ever do: write an error to the console, throw an
 * uncaught error, or make a request that fails. The test fails if any of them
 * happened. Every screen is also checked for sideways scrolling on the phone
 * and saved as a picture, so the people reviewing the build can see it.
 */

/** Where the pictures of every screen go. */
const SHOTS = path.join(__dirname, "..", "_workspace", "shots");

/** The tallest picture Chrome draws correctly, in pixels, with a little to spare. */
const MAX_PICTURE_HEIGHT = 16_000;

export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`Console error on ${page.url()}: ${message.text()}`);
      });
      page.on("pageerror", (error) => problems.push(`Uncaught error on ${page.url()}: ${error.message}`));
      page.on("requestfailed", (request) => {
        const reason = request.failure()?.errorText ?? "";
        // Leaving a page cancels whatever it was still fetching. That is the browser tidying up, not a failure.
        if (reason.includes("ERR_ABORTED")) return;
        problems.push(`Request failed: ${request.method()} ${request.url()} (${reason})`);
      });
      page.on("response", (response) => {
        if (response.status() >= 400) {
          problems.push(`HTTP ${response.status()} for ${response.request().method()} ${response.url()}`);
        }
      });
      await use(problems);
      expect(problems, problems.join("\n")).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Checks the screen as it stands and saves a picture of it: nothing may make
 * the page wider than the phone. The widest things are named in the failure,
 * which is where to look.
 */
export async function screen(page: Page, name: string): Promise<void> {
  await page.waitForLoadState("networkidle");
  const size = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const tooWide = [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((element) => element.getBoundingClientRect().right > viewport + 1)
      .slice(0, 5)
      .map((element) => `<${element.tagName.toLowerCase()} class="${element.className}">`);
    return {
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight * window.devicePixelRatio,
      viewport,
      tooWide,
    };
  });
  expect
    .soft(size.width, `${name} scrolls sideways; too wide: ${size.tooWide.join(", ")}`)
    .toBeLessThanOrEqual(size.viewport);
  // Chrome cannot draw a picture taller than about 16,000 pixels and repeats the top of the page below that,
  // so a very long page is saved at one pixel per point instead.
  const scale = size.height > MAX_PICTURE_HEIGHT ? "css" : "device";
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true, scale });
}

/** Opens one of the one-tap doors (on the front page or the sign-in page) and waits for the persona's first screen. */
export async function openDoor(page: Page, from: "/" | "/login", button: string): Promise<void> {
  await page.goto(from);
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.waitForURL(/\/(home|founder)$/, { timeout: 90_000 });
}

/**
 * Signs in with an email address and password on the sign-in page and waits
 * for home. Every demo persona, not only the five with a door, can sign in
 * this way with the shared demo password printed on that page.
 */
export async function signInWithPassword(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: true }).fill(email);
  // Exact: the section around the form is called "Or sign in with a password".
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/home$/, { timeout: 90_000 });
}

/** The strip across the top of every signed-in screen in the demo. */
export function demoBar(page: Page): Locator {
  return page.getByRole("complementary", { name: "Demonstration" });
}

/**
 * "Reset the demo": puts the five evaluator personas back as they started,
 * whatever earlier tests did to them, and lands on the front page.
 */
export async function resetDemo(page: Page): Promise<void> {
  await demoBar(page).getByRole("button", { name: "Reset the demo" }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 90_000 });
}

/** "Let an evening pass", waiting until the page shows the later time and whatever the personas did meanwhile. */
export async function letAnEveningPass(page: Page): Promise<void> {
  const clock = demoBar(page).locator("time");
  const before = await clock.getAttribute("datetime");
  await demoBar(page).getByRole("button", { name: "Let an evening pass" }).click();
  await expect(clock).not.toHaveAttribute("datetime", before ?? "", { timeout: 90_000 });
  await expect(demoBar(page).getByRole("button", { name: "Let an evening pass" })).toBeEnabled({ timeout: 90_000 });
}
