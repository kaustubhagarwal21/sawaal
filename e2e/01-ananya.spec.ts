import { expect, letAnEveningPass, openDoor, resetDemo, screen, test } from "./support";

/**
 * The asking side of the demo, as an evaluator would try it: Ananya has just
 * joined, asks a question, lets an evening pass, reads eight answers, keeps
 * one, passes one, asks a follow-up, introduces herself, and after the next
 * evening talks to the man who said yes.
 */
test("Ananya asks a question, reads the answers, introduces herself and talks", async ({ page }) => {
  await page.goto("/");
  // The city's numbers on the front page are drawn after the rest of it.
  await expect(page.getByText("answerers for every asker")).toBeVisible();
  await screen(page, "00-front-page");

  await openDoor(page, "/", "Ask, as Ananya");
  // Whatever an earlier run did as Ananya, start again from her fresh state.
  await resetDemo(page);
  await openDoor(page, "/", "Ask, as Ananya");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Seen by\s*0\s*people/);
  await screen(page, "ananya-01-home");

  await page.getByRole("link", { name: "Ask a question" }).click();
  await page.waitForURL(/\/ask$/);
  await page.getByRole("radio").first().check();
  await screen(page, "ananya-02-ask");
  await page.getByRole("button", { name: "Post my question" }).click();
  await page.waitForURL(/\/question\/[0-9a-f-]{36}$/);
  await expect(page.getByText("No answers yet.")).toBeVisible();
  await screen(page, "ananya-03-question-posted");

  await letAnEveningPass(page);
  const answers = page.locator("main li.margin-row").filter({ visible: true });
  await expect(answers).toHaveCount(8);
  await screen(page, "ananya-04-eight-answers");

  // Keep the first answer and pass the second. Rows are found by their words, which do not move.
  const keptWords = (await answers.nth(0).locator("p.written.ruled").first().innerText()).slice(0, 40);
  const passedWords = (await answers.nth(1).locator("p.written.ruled").first().innerText()).slice(0, 40);
  const kept = answers.filter({ hasText: keptWords });
  const passed = answers.filter({ hasText: passedWords });

  await kept.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(kept.locator(".margin")).toContainText("kept");
  await passed.getByRole("button", { name: "Pass", exact: true }).click();
  await expect(passed.locator(".margin")).toContainText("passed");

  await kept.locator("summary", { hasText: "Ask one follow-up" }).click();
  await kept.getByRole("radio").first().check();
  await kept.getByRole("button", { name: "Send my follow-up" }).click();
  await expect(kept.getByText("Your follow-up")).toBeVisible();
  await screen(page, "ananya-05-kept-passed-followup");

  await kept.locator("summary", { hasText: "Introduce myself" }).click();
  await screen(page, "ananya-06-introduce");
  await kept.locator('button[type="submit"]', { hasText: "Introduce myself" }).click();
  await page.waitForURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Waiting for /);
  await screen(page, "ananya-07-introduced");

  // He says yes within minutes of her introduction, and writes first.
  await letAnEveningPass(page);
  await expect(page.getByText("You introduced yourself and they said yes. The conversation is open.")).toBeVisible();
  const name = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
  await screen(page, "ananya-08-conversation-open");

  const message = "Hello. Your answer stayed with me all evening. Where do you go when you want a quiet hour?";
  await page.getByLabel("Your message").fill(message);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(message)).toBeVisible();
  await expect(page.getByLabel("Your message")).toHaveValue("");
  await screen(page, "ananya-09-message-sent");

  // He answers a few minutes later; the open page asks for new messages and shows his reply.
  const messages = page.getByRole("list", { name: "Messages" }).locator("li.margin-row");
  const sent = await messages.count();
  await letAnEveningPass(page);
  await expect(messages).toHaveCount(sent + 1);
  await expect(messages.last()).toContainText(name);
  await screen(page, "ananya-10-his-reply");

  await page.goto("/seen-by");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(/Seen by\s*\d+\s*(person|people)/);
  await expect(page.locator("main li.margin-row").filter({ visible: true }).filter({ hasText: name }).first()).toBeVisible();
  await screen(page, "ananya-11-seen-by");
});
