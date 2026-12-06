import { expect, openDoor, screen, test } from "./support";

/**
 * A fresh deployment: the database is empty until someone arrives. The
 * sign-in page reads nothing from the city, so on a fresh run of these tests
 * this door is the first request to touch it, and it has to seed the city
 * before it can find the persona to sign in as.
 */
test("a door on the sign-in page works on an empty database", async ({ page }) => {
  await openDoor(page, "/login", "Sign in as Ananya");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Seen by\s*\d+\s*(person|people)/);
  await screen(page, "00-first-door-home");
});
