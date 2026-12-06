import { expect, letAnEveningPass, openDoor, resetDemo, screen, test } from "./support";

/**
 * Steps 4 and 5 of the route on /evaluate: she introduces herself to one
 * writer, Seen by lists him with the reason, and withdrawing takes him off
 * the list at once, back to "Seen by 0 people".
 */
test("Ananya introduces herself, sees him on Seen by, and withdraws", async ({ page }) => {
  await openDoor(page, "/", "Ask, as Ananya");
  await resetDemo(page);
  await openDoor(page, "/", "Ask, as Ananya");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Seen by\s*0\s*people/);

  await page.getByRole("link", { name: "Ask a question" }).click();
  await page.waitForURL(/\/ask$/);
  await page.getByRole("radio").nth(1).check();
  await page.getByRole("button", { name: "Post my question" }).click();
  await page.waitForURL(/\/question\/[0-9a-f-]{36}$/);
  await letAnEveningPass(page);

  const first = page.locator("main li.margin-row").filter({ visible: true }).first();
  await first.locator("summary", { hasText: "Introduce myself" }).click();
  await first.locator('button[type="submit"]', { hasText: "Introduce myself" }).click();
  await page.waitForURL(/\/chat\/[0-9a-f-]{36}$/);
  const name = (await page.getByRole("heading", { level: 1 }).innerText()).replace(/^Waiting for /, "").trim();

  await page.goto("/seen-by");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(/Seen by\s*1\s*person/);
  const line = page.locator("main li.margin-row").filter({ visible: true }).filter({ hasText: name });
  await expect(line).toContainText(`You introduced yourself to ${name}`);
  await screen(page, "ananya-withdraw-01-seen-by-one");

  await line.locator("summary", { hasText: "Withdraw" }).click();
  await line.getByRole("button", { name: "Withdraw the introduction" }).click();
  await page.waitForURL(/\/seen-by\?done=withdrawn$/);
  await expect(page.getByText("You withdrew the introduction. They can no longer see your profile.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(/Seen by\s*0\s*people/);
  await screen(page, "ananya-withdraw-02-seen-by-none");
});
