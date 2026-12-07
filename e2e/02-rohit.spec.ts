import { expect, letAnEveningPass, openDoor, resetDemo, screen, test } from "./support";

/** How many open questions his home lists before folding the rest away (OPEN_QUESTIONS_SHOWN in AnswererHome.tsx). */
const QUESTIONS_LISTED = 6;

/**
 * The answering side: Rohit has a place and one answer left this week. He
 * sees the questions open to him (each with only the stub about who asked),
 * writes one answer, lets an evening pass so that it is read, and looks at
 * his Readout.
 */
test("Rohit sees his allowance and the open questions, answers one, and reads his Readout", async ({ page }) => {
  await openDoor(page, "/", "Answer, as Rohit");
  await resetDemo(page);
  await openDoor(page, "/", "Answer, as Rohit");

  await expect(page.getByText(/You have\s*1\s*answer left this week\./)).toBeVisible();
  const open = page.getByRole("link", { name: "Answer this question" });
  await expect(open.first()).toBeVisible();

  // Six questions are listed, the fewest answers first; the others wait behind "Show all", so the page stays short on a phone.
  const listed = open.filter({ visible: true });
  const showAll = page.locator("main summary", { hasText: /^Show all \d+ open questions$/ });
  await expect(showAll).toBeVisible();
  const total = Number(/\d+/.exec(await showAll.innerText())?.[0]);
  expect(total).toBeGreaterThan(QUESTIONS_LISTED);
  await expect(listed).toHaveCount(QUESTIONS_LISTED);
  await screen(page, "rohit-01-home");

  await showAll.click();
  await expect(listed).toHaveCount(total);
  await screen(page, "rohit-01b-all-open-questions");

  await open.first().click();
  await page.waitForURL(/\/answer\/[0-9a-f-]{36}$/);
  await expect(page.getByText(/All you are told about the person who asked:/)).toBeVisible();
  const answer =
    "Last Sunday I cycled to Hesaraghatta at six with two friends from work, ate thatte idli at a stall near the lake, " +
    "and spent the afternoon fixing my grandmother's radio over a video call. It works again, mostly.";
  await page.getByLabel("Your answer").fill(answer);
  await screen(page, "rohit-02-writing");
  await page.getByRole("button", { name: "Send my answer" }).click();
  await page.waitForURL(/\/home$/);
  await expect(page.getByText(/You have\s*0\s*answers left this week\./)).toBeVisible();
  const mine = page.locator("main li.margin-row").filter({ visible: true }).filter({ hasText: answer.slice(0, 60) });
  await expect(mine).toContainText("Waiting to be read.");
  await screen(page, "rohit-03-answer-sent");

  // Whoever asked reads it within hours. He is told that it was read, and nothing more.
  await letAnEveningPass(page);
  await expect(mine).not.toContainText("Waiting to be read.");
  await screen(page, "rohit-04-after-an-evening");

  await page.getByRole("link", { name: "Your Readout" }).click();
  await page.waitForURL(/\/readout$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your Readout");
  // The title is part of the static shell; the figures are drawn from the database after it.
  await expect(page.getByText(/This week's allowance is\s*\d+\s*answer/)).toBeVisible();
  await screen(page, "rohit-05-readout");
});
