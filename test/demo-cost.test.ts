import { beforeAll, describe, expect, it } from "vitest";

import { ANSWERS_PER_QUESTION } from "@/config/rules";
import type { Db } from "@/db";
import { messages } from "@/db/schema";
import { ANSWERER_CHAT } from "@/demo/chat-lines";
import { addMinutes, ensureDemo, loadCast, runEngine, type Cast } from "@/demo/engine";
import { addHours } from "@/lib/time";

import { makeAnswer, makeAsker, makeIntroduction, makeQuestion } from "./factories";
import { createTestDb } from "./test-db";

/**
 * The engine runs on page loads, so what one run costs must not grow with
 * every visitor who ever talked to a persona or asked a question: only work
 * that is actually due may cost anything.
 */

/** When the demo is first used: a Monday evening in Bengaluru. */
const T0 = new Date("2026-12-07T13:30:00Z");
/** The run that is measured, after the setting up. */
const LATER = addHours(T0, 1);

const SEEDING_MS = 120_000;
const ENGINE_MS = 60_000;

let db: Db;
let cast: Cast;

beforeAll(async () => {
  db = await createTestDb();
  await ensureDemo(db, T0);
  cast = await loadCast(db);
}, SEEDING_MS);

/** The named answerers, by key, in a fixed order. */
function named(): [string, string][] {
  return [...cast.namedAnswerers].sort(([a], [b]) => a.localeCompare(b));
}

/**
 * A visitor's earlier question, closed, from which a named answerer's
 * conversation with her is under way. He wrote last, so nothing is due from him.
 */
async function conversationWaitingOnHer(index: number): Promise<void> {
  const [key, karthikLike] = named()[index % named().length];
  const visitor = await makeAsker(db, { name: `Visitor talking ${index}` });
  const question = await makeQuestion(db, visitor.id, {
    openedAt: addHours(T0, -48),
    status: "closed",
    closedAt: addHours(T0, -24),
  });
  const answer = await makeAnswer(db, question.id, karthikLike, {
    createdAt: addHours(T0, -47),
    readAt: addHours(T0, -40),
    decision: "introduce",
    decidedAt: addHours(T0, -40),
  });
  const respondedAt = addHours(T0, -39);
  const introduction = await makeIntroduction(db, answer, visitor.id, {
    status: "open",
    createdAt: addHours(T0, -40),
    respondedAt,
    feeBasis: "first_free",
  });
  await db.insert(messages).values([
    { introductionId: introduction.id, senderId: visitor.id, body: "I liked your answer.", createdAt: addHours(T0, -40) },
    { introductionId: introduction.id, senderId: karthikLike, body: ANSWERER_CHAT[key][0], createdAt: addMinutes(respondedAt, 2) },
  ]);
}

/** A visitor's open question that already holds its eight answers, all from named answerers. */
async function fullQuestion(index: number): Promise<void> {
  const visitor = await makeAsker(db, { name: `Visitor with a full question ${index}` });
  const question = await makeQuestion(db, visitor.id, { openedAt: addHours(T0, -20) });
  for (const [, answererId] of named().slice(0, ANSWERS_PER_QUESTION)) {
    await makeAnswer(db, question.id, answererId, { createdAt: addHours(T0, -19) });
  }
}

/** Every statement one run makes through the database, by kind. */
async function statementsInARun(at: Date): Promise<string[]> {
  const kinds = new Set(["select", "selectDistinct", "selectDistinctOn", "insert", "update", "delete", "execute", "transaction"]);
  const statements: string[] = [];
  const counted = new Proxy(db, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof value !== "function" || !kinds.has(String(property))) return value;
      return (...args: unknown[]) => {
        statements.push(String(property));
        return (value as (...args: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  await runEngine(counted, at);
  return statements;
}

describe("the cost of one run of the engine", () => {
  it(
    "does not grow with conversations waiting on the visitor, or with questions whose named answers are all in",
    async () => {
      // Each full question also makes places, which a run gives out. Three are
      // enough to seat everyone waiting, so from then on places cost the same
      // in every run, and what is measured is the rest.
      for (let index = 0; index < 3; index += 1) {
        await conversationWaitingOnHer(index);
        await fullQuestion(index);
      }
      await runEngine(db, LATER);
      const few = await statementsInARun(LATER);

      for (let index = 3; index < 6; index += 1) {
        await conversationWaitingOnHer(index);
        await fullQuestion(index);
      }
      await runEngine(db, LATER);
      const many = await statementsInARun(LATER);

      expect(many).toEqual(few);
    },
    ENGINE_MS,
  );
});
