import { expect, screen, test } from "./support";

/**
 * The pages anyone can read before signing up. Where part of a page is drawn
 * from the database after the rest, the check waits for that part (`drawn`).
 */
const PAGES = [
  { path: "/login", title: "Sign in", drawn: null, shot: "public-01-sign-in" },
  { path: "/board", title: "The numbers", drawn: "Answerers for every asker", shot: "public-02-board" },
  { path: "/why", title: "Why it works this way", drawn: null, shot: "public-03-why" },
  { path: "/legal/privacy", title: null, drawn: null, shot: "public-04-privacy" },
  { path: "/evaluate", title: "A five-minute route", drawn: null, shot: "public-05-evaluate" },
] as const;

for (const { path, title, drawn, shot } of PAGES) {
  test(`${path} opens on a phone`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    if (title) await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    else await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (drawn) await expect(page.getByRole("heading", { name: drawn })).toBeVisible();
    await screen(page, shot);
  });
}
