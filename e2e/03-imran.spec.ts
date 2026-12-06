import { INTRODUCTION_FEE_INR } from "../src/config/rules";

import { expect, openDoor, resetDemo, screen, test } from "./support";

/**
 * Being chosen: someone introduced herself to Imran a few hours ago. His
 * first introduction was free, so this one shows the fee as a test checkout.
 * He pays (no money moves) and the conversation opens.
 */
test("Imran reads the introduction, pays the test fee and the conversation opens", async ({ page }) => {
  await openDoor(page, "/login", "Sign in as Imran");
  await resetDemo(page);
  await openDoor(page, "/login", "Sign in as Imran");
  // Until he says yes or steps back, home says so before anything else.
  await expect(page.getByRole("link", { name: "See the introduction" })).toBeVisible();
  await screen(page, "imran-01-home");

  await page.goto("/introductions");
  await expect(page.getByRole("heading", { name: "Waiting for a response" })).toBeVisible();
  await screen(page, "imran-02-introductions");

  await page.getByRole("link", { name: "Read the introduction" }).first().click();
  await page.waitForURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/would like to meet you$/);
  await expect(page.getByText("Test checkout", { exact: true })).toBeVisible();
  await expect(page.getByText(`Saying yes costs Rs ${INTRODUCTION_FEE_INR}.`, { exact: false })).toBeVisible();
  await screen(page, "imran-03-offer-and-test-checkout");

  await page.getByRole("button", { name: "Say yes", exact: true }).click();
  await expect(page.getByText("They introduced themselves and you said yes. The conversation is open.")).toBeVisible();
  await expect(page.getByText("Test payment: no money moved")).toBeVisible();
  await expect(page.getByText(`You paid Rs ${INTRODUCTION_FEE_INR} on`, { exact: false })).toBeVisible();
  await expect(page.getByLabel("Your message")).toBeVisible();
  await screen(page, "imran-04-paid-conversation-open");
});
