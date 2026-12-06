import { expect, openDoor, screen, test } from "./support";

/**
 * The founder's three pages: the Books, the moderation queue and the consent
 * log. Each title is part of the page's static shell, so each check waits for
 * something drawn from the database before the picture is taken.
 */
test("the founder opens the Books, the moderation queue and the consent log", async ({ page }) => {
  await openDoor(page, "/", "Open the books");
  await expect(page).toHaveURL(/\/founder$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The Books");
  await expect(page.getByRole("heading", { name: "What the pilot is judged on" })).toBeVisible();
  await screen(page, "founder-01-books");

  const nav = page.getByRole("navigation", { name: "Founder" });
  await nav.getByRole("link", { name: "Moderation" }).click();
  await page.waitForURL(/\/founder\/moderation$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Moderation");
  await expect(page.getByRole("heading", { name: "Waiting for a decision" })).toBeVisible();
  await screen(page, "founder-02-moderation");

  await nav.getByRole("link", { name: "Consents" }).click();
  await page.waitForURL(/\/founder\/consents$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Consents");
  await expect(page.getByRole("table")).toBeVisible();
  await screen(page, "founder-03-consents");
});
