import { expect, openDoor, resetDemo, screen, test } from "./support";

/** Waiting: Vikram has no place yet. His home says where he stands in the queue, and why there is nothing to do. */
test("Vikram sees his place in the queue", async ({ page }) => {
  await openDoor(page, "/login", "Sign in as Vikram");
  await resetDemo(page);
  await openDoor(page, "/login", "Sign in as Vikram");

  await expect(page.getByText(/You are number\s*\d+\s*in the queue for a place in Bengaluru\./)).toBeVisible();
  await expect(page.getByText("There is nothing for you to do here yet.", { exact: false })).toBeVisible();
  await screen(page, "vikram-01-waiting");
});
