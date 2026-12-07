import { DEMO_PASSWORD, demoEmail } from "../src/config/demo";
import { ANSWERS_PER_QUESTION } from "../src/config/rules";
import { NAMED_ANSWERERS, type Persona } from "../src/demo/personas";

import { expect, letAnEveningPass, openDoor, resetDemo, screen, signInWithPassword, test } from "./support";

/**
 * His side of Seen by, for a person who asked and has not introduced herself.
 *
 * Ananya keeps an answer and, a day later, changes the keep to a pass. Its
 * writer is one of the named demo answerers, so the test signs in as him with
 * the shared demo password. His line for her question names the question and
 * never her, and the day her view of his profile ends does not move when she
 * changes her mind: a keep and a pass must look the same to him. Then he
 * stops showing his profile to her, through his own answer.
 */
test("a keep changed to a pass leaves his Seen-by date as it was, and he can stop showing his profile", async ({ page }) => {
  await openDoor(page, "/", "Ask, as Ananya");
  await resetDemo(page);
  await openDoor(page, "/", "Ask, as Ananya");

  // The third starter question; the other walks post the first two. The named answerers write only to real
  // members, and the restore clears Ananya's earlier questions, so on his list only this line carries its words.
  await page.getByRole("link", { name: "Ask a question" }).click();
  await page.waitForURL(/\/ask$/);
  await page.getByRole("radio").nth(2).check();
  await page.getByRole("button", { name: "Post my question" }).click();
  await page.waitForURL(/\/question\/[0-9a-f-]{36}$/);
  await expect(page.getByText("No answers yet.")).toBeVisible();
  const questionPath = new URL(page.url()).pathname;
  // Visible only: the ask page stays mounted, hidden, and its stub preview is written text too.
  const questionText = (await page.locator("main p.written").filter({ visible: true }).first().innerText()).trim();
  await letAnEveningPass(page);

  const answers = page.locator("main li.margin-row").filter({ visible: true });
  await expect(answers).toHaveCount(ANSWERS_PER_QUESTION);

  // The first answer by a named demo answerer. While she decides, his first name is on the row.
  let writer: Persona | undefined;
  let words = "";
  for (const row of await answers.all()) {
    const name = (await row.locator(".body > p.font-medium > span").first().innerText()).split(",")[0].trim();
    writer = NAMED_ANSWERERS.find((persona) => persona.firstName === name);
    if (writer) {
      words = (await row.locator("p.written.ruled").first().innerText()).slice(0, 40);
      break;
    }
  }
  if (!writer) throw new Error("None of the answers was written by a named demo answerer.");
  const hisAnswer = answers.filter({ hasText: words });

  await hisAnswer.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(hisAnswer.locator(".margin")).toContainText("kept");

  // His side: one line for her question, with the day her view ends, and nothing about who she is or what she chose.
  await signInWithPassword(page, demoEmail(writer.key), DEMO_PASSWORD);
  await page.goto("/seen-by");
  const line = page.locator("main li.margin-row").filter({ visible: true }).filter({ hasText: questionText });
  const who = line.locator(".body > p.font-medium");
  await expect(line).toHaveCount(1);
  await expect(who).toHaveText(/^The person who asked “.+” can see your profile until \w{3} \d{1,2} \w{3}\.$/);
  await expect(line).not.toContainText("Ananya");
  await expect(line).not.toContainText(/\b(kept|passed)\b/);
  const shownAfterHerKeep = await who.innerText();
  await screen(page, "his-side-01-seen-by-after-her-keep");

  // A day later (two evenings) she changes the keep to a pass.
  await letAnEveningPass(page);
  await letAnEveningPass(page);
  await openDoor(page, "/", "Ask, as Ananya");
  await page.goto(questionPath);
  await expect(hisAnswer.locator(".margin")).toContainText("kept");
  await hisAnswer.getByRole("button", { name: "Pass", exact: true }).click();
  await expect(hisAnswer.locator(".margin")).toContainText("passed");

  // His line reads exactly as it did: the same end date, so the change of mind tells him nothing.
  await signInWithPassword(page, demoEmail(writer.key), DEMO_PASSWORD);
  await page.goto("/seen-by");
  await expect(line).toHaveCount(1);
  await expect(who).toHaveText(shownAfterHerKeep);
  await screen(page, "his-side-02-seen-by-after-her-pass");

  // "Stop showing my profile to this person": the server takes his answer back, and her line goes.
  const heading = page.getByRole("heading", { level: 2 });
  const before = Number(/\d+/.exec(await heading.innerText())?.[0]);
  await line.locator("summary", { hasText: "Stop showing my profile to this person" }).click();
  await screen(page, "his-side-03-stop-showing");
  await line.getByRole("button", { name: "Stop showing my profile", exact: true }).click();
  await page.waitForURL(/\/seen-by\?done=stopped$/);
  await expect(
    page.getByText(
      "Done. Your answer no longer shows your profile to the person who asked, and they can no longer introduce themselves to you through it.",
    ),
  ).toBeVisible();
  await expect(line).toHaveCount(0);
  await expect(heading).toHaveText(new RegExp(`Seen by\\s*${before - 1}\\s*(person|people)`));
  await screen(page, "his-side-04-stopped");
});
