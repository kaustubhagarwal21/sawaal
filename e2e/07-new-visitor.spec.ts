import { AFTER_DELETION, DELETE_PHRASE } from "../src/app/(app)/account/delete-phrase";

import { expect, screen, test } from "./support";

/**
 * Someone new: creates an account, goes through the six joining steps with a
 * demo eLitmus record, and lands on home. Every run uses a new address.
 */
test("a new visitor signs up, joins with a demo record and reaches home", async ({ page }) => {
  const email = `visitor-${Date.now()}@example.com`;

  await page.goto("/join");
  await screen(page, "visitor-01-account");
  await page.getByLabel("First name").fill("Asha");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("a long test password");
  await page.getByRole("button", { name: "Create my account" }).click();

  // 2. About you
  await expect(page.getByLabel("Your gender")).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Your gender").selectOption("woman");
  await page.getByLabel("Who you would like to meet").selectOption("men");
  await page.getByLabel("Year of birth").fill("1999");
  await page.getByLabel("Home state").selectOption("Karnataka");
  await page.getByRole("checkbox", { name: "English" }).check();
  await page.getByRole("checkbox", { name: "Kannada" }).check();
  await page.getByLabel("What you are looking for").selectOption({ index: 1 });
  await page.locator("#consent").check();
  await screen(page, "visitor-02-about");
  await page.getByRole("button", { name: "Save and go on" }).click();

  // 3. Who you are, with a demo eLitmus record
  await expect(page.getByRole("button", { name: "Give me a demo record" })).toBeVisible();
  await page.getByRole("button", { name: "Give me a demo record" }).click();
  const record = page.getByText(/^Candidate id \S+, email \S+$/);
  await expect(record).toBeVisible();
  const [, candidateId, recordEmail] = /^Candidate id (\S+), email (\S+)$/.exec((await record.innerText()).trim()) ?? [];
  await page.getByLabel("Candidate id").fill(candidateId);
  await page.getByLabel("Email registered with eLitmus").fill(recordEmail);
  await screen(page, "visitor-03-verify");
  await page.getByRole("button", { name: "Look up my record" }).click();

  await expect(page.getByText("We found this record")).toBeVisible();
  const code = (await page.locator(".notice .blank").innerText()).trim();
  await page.getByLabel("One-time code").fill(code);
  for (const box of await page.locator('input[name="items"]').all()) await box.check();
  await screen(page, "visitor-04-record-found");
  await page.getByRole("button", { name: "Verify and bring these across" }).click();

  // 4. The profile
  await expect(page.getByLabel("How you spend a weekend")).toBeVisible();
  await page.getByLabel("How you spend a weekend").fill("A long walk in Cubbon Park, then a book in a cafe until it closes.");
  await page.getByLabel("Something about you that surprises people").fill("I can still recite the whole periodic table.");
  await page.getByLabel("What you are looking for").fill("Someone curious who likes long conversations.");
  await page.getByLabel("What you do").fill("Data analyst");
  await screen(page, "visitor-05-profile");
  await page.getByRole("button", { name: "Save and go on" }).click();

  // 5. Who should never see you
  await expect(page.getByText("Keep me apart from")).toBeVisible();
  await screen(page, "visitor-06-privacy");
  await page.getByRole("button", { name: "Save and go on" }).click();

  // 6. The declaration
  await expect(page.getByRole("button", { name: "Finish joining" })).toBeVisible();
  await page.locator("#single").check();
  await screen(page, "visitor-07-declaration");
  await page.getByRole("button", { name: "Finish joining" }).click();

  await page.waitForURL(/\/home$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await screen(page, "visitor-08-home");

  // An account of her own can be deleted. She lands on the front page, signed out, and is told it is done.
  await page.goto("/account");
  await page.getByLabel(`Type “${DELETE_PHRASE}” to confirm`).fill(DELETE_PHRASE);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.waitForURL((url) => url.pathname === "/" && url.search === AFTER_DELETION.slice(1));
  await expect(page.getByText("Your account has been deleted, and you are signed out.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  await screen(page, "visitor-09-deleted");

  // The account is really gone: its address and password no longer sign anyone in.
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("a long test password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("That email address and password do not match an account.")).toBeVisible();
});
