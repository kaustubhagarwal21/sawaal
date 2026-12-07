import { DELETE_PHRASE } from "../src/app/(app)/account/delete-phrase";
import { ANSWERS_PER_QUESTION } from "../src/config/rules";

import { expect, openDoor, resetDemo, screen, test } from "./support";

/**
 * A member a few weeks in: Meera has eight unread answers on her open
 * question, and a conversation under way from an earlier one. Her own pages
 * (profile, account, notices, Seen by) are looked at here too. Page titles
 * are part of the static shell, so each check waits for something drawn from
 * the database before the picture is taken.
 */
test("Meera reads her eight answers and opens her conversation", async ({ page }) => {
  await openDoor(page, "/login", "Sign in as Meera");
  await resetDemo(page);
  await openDoor(page, "/login", "Sign in as Meera");

  const allAnswers = `${ANSWERS_PER_QUESTION} of ${ANSWERS_PER_QUESTION} answers so far.`;
  await expect(page.getByText(allAnswers, { exact: false })).toBeVisible();
  await screen(page, "meera-01-home");

  await page.getByRole("link", { name: "Read the answers" }).click();
  await page.waitForURL(/\/question\/[0-9a-f-]{36}$/);
  await expect(page.locator("main li.margin-row").filter({ visible: true })).toHaveCount(ANSWERS_PER_QUESTION);
  await screen(page, "meera-02-eight-answers");

  await page.goto("/introductions");
  await expect(page.getByRole("heading", { name: "Open conversations" })).toBeVisible();
  await screen(page, "meera-03-introductions");

  await page.getByRole("link", { name: "Open the conversation" }).first().click();
  await page.waitForURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(page.getByText("You introduced yourself and they said yes. The conversation is open.")).toBeVisible();
  await screen(page, "meera-04-conversation");

  await page.getByRole("link", { name: "Open their profile" }).click();
  await page.waitForURL(/\/person\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^\S+, \d+$/);
  await screen(page, "meera-05-his-profile");
});

test("Meera's own pages: profile, account, notices and Seen by", async ({ page }) => {
  await openDoor(page, "/login", "Sign in as Meera");

  await page.goto("/profile");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your profile");
  await expect(page.getByRole("heading", { name: "What was checked" })).toBeVisible();
  await screen(page, "meera-06-profile");

  await page.goto("/account");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your account");
  await expect(page.locator("h2#this-account")).toBeVisible();
  await screen(page, "meera-07-account");

  // A shared demo persona cannot be deleted: the form shows the server's own sentence, and she stays signed in.
  await page.getByLabel(`Type “${DELETE_PHRASE}” to confirm`).fill(DELETE_PHRASE);
  const deleteForm = page.locator("form", { has: page.getByRole("button", { name: "Delete my account" }) });
  await deleteForm.getByRole("button", { name: "Delete my account" }).click();
  await expect(deleteForm.getByRole("alert")).toHaveText(
    "This is a shared demo account, so it cannot be deleted. An account you create for yourself can be deleted at any time.",
  );
  await expect(page).toHaveURL(/\/account$/);
  await screen(page, "meera-07b-account-not-deleted");

  await page.goto("/outbox");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your notices");
  await expect(page.getByText("Instead of email", { exact: true })).toBeVisible();
  await screen(page, "meera-08-notices");

  await page.goto("/seen-by");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(/Seen by\s*\d+\s*(person|people)/);
  await screen(page, "meera-09-seen-by");
});
