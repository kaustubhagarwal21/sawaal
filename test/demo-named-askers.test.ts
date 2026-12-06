import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/db";
import { answers, introductions } from "@/db/schema";
import { addMinutes, ensureDemo, loadCast, runEngine, type Cast } from "@/demo/engine";
import { NAMED_ASKERS } from "@/demo/personas";
import { addHours } from "@/lib/time";
import { submitAnswer } from "@/server/answers";
import { respondYes } from "@/server/introductions";
import { myQuestions } from "@/server/questions";

import { makeAnswer, makeAnswerer, makeQuestion } from "./factories";
import { createTestDb } from "./test-db";

/**
 * The named askers reading what real members write to them: an answer they
 * would introduce themselves to, from someone they are already introduced to.
 */

/** When the demo is first used: a Monday evening in Bengaluru. */
const T0 = new Date("2026-12-07T13:30:00Z");

const SEEDING_MS = 120_000;
const ENGINE_MS = 60_000;

const CONSIDERED =
  "Last Sunday I played football at the HSR turf from 7 to 9, then cooked dalma for my flatmate Ankit and called my mother in Sambalpur. Small things, but they are what my week is built around.";
const CONSIDERED_AGAIN =
  "Rajma chawal, the way my mother makes it in Jammu. I soak the beans overnight, cook them for 2 hours with ginger, and my flatmate Arjun now plans his Sundays around it.";

let db: Db;
let cast: Cast;

function idOf(map: Map<string, string>, key: string): string {
  const id = map.get(key);
  if (!id) throw new Error(`The seed has no account for ${key}.`);
  return id;
}

/** Writes an answer to the open question of the first of these named askers that will take it. */
async function answerNamedAsker(writerId: string, keys: string[], text: string, at: Date) {
  for (const key of keys) {
    const askerId = idOf(cast.namedAskers, key);
    const [open] = await myQuestions(db, askerId, at);
    if (!open || open.status !== "open") continue;
    const written = await submitAnswer(db, writerId, open.questionId, { text, pasted: false }, at);
    if (written.ok) return { askerId, answerId: written.answerId };
  }
  throw new Error("No named asker's question would take that answer.");
}

beforeAll(async () => {
  db = await createTestDb();
  await ensureDemo(db, T0);
  cast = await loadCast(db);
}, SEEDING_MS);

describe("a named asker already introduced to the writer", () => {
  it(
    "passes his next considered answer instead of introducing herself to him a second time",
    async () => {
      const visitor = await makeAnswerer(db, { name: "Visitor already talking to her" });
      const introducing = NAMED_ASKERS.filter(
        (persona) => persona.script.whenAnswerIsConsidered === "introduce" && !persona.script.goesSilent,
      ).map((persona) => persona.key);
      const first = await answerNamedAsker(visitor.id, introducing, CONSIDERED, addMinutes(T0, 1));

      const read = addHours(T0, 4);
      await runEngine(db, read);
      const [made] = await db.select().from(introductions).where(eq(introductions.answerId, first.answerId));
      expect(made).toMatchObject({ status: "offered", answererId: visitor.id });
      const yes = await respondYes(db, visitor.id, made.id, { useWaiver: false, simulatePayment: "success" }, addMinutes(read, 1));
      expect(yes.ok).toBe(true);

      // A week later he answers her next question, as well as before.
      const nextWeek = addHours(read, 24 * 7);
      const question = await makeQuestion(db, first.askerId, { openedAt: nextWeek });
      const second = await makeAnswer(db, question.id, visitor.id, { text: CONSIDERED_AGAIN, createdAt: nextWeek });
      await runEngine(db, addHours(nextWeek, 4));

      const [decided] = await db.select().from(answers).where(eq(answers.id, second.id));
      expect(decided.decision).toBe("pass");
      const between = await db
        .select({ status: introductions.status })
        .from(introductions)
        .where(and(eq(introductions.askerId, first.askerId), eq(introductions.answererId, visitor.id)));
      expect(between).toEqual([{ status: "open" }]);
    },
    ENGINE_MS,
  );
});
