import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { RESPONSE_WINDOW_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { answers, appMeta, introductions } from "@/db/schema";
import {
  IDLE_RESTORE_MINUTES,
  LAST_VISIT_META_KEY,
  RESTORED_META_KEY,
  addMinutes,
  ensureDemo,
  loadCast,
  runEngine,
  type Cast,
} from "@/demo/engine";
import { NAMED_ASKERS } from "@/demo/personas";
import { addDays, addHours } from "@/lib/time";
import { submitAnswer } from "@/server/answers";
import { findMember } from "@/server/facts";
import { myIntroductions, respondByFor } from "@/server/introductions";
import { waitingPosition } from "@/server/places";
import { myQuestions } from "@/server/questions";

import { makeAnswerer } from "./factories";
import { createTestDb } from "./test-db";

const CONSIDERED =
  "Last Sunday I played football at the HSR turf from 7 to 9, then cooked dalma for my flatmate Ankit and called my mother in Sambalpur. Small things, but they are what my week is built around.";

/**
 * The demo after nobody has used it for a while: the next visit brings the
 * city up to date and then puts the evaluator personas back as they started,
 * whatever the gap.
 */

/** When the demo is first used: a Monday evening in Bengaluru. */
const T0 = new Date("2026-12-07T13:30:00Z");

/** Seeding the whole city in an in-memory Postgres takes a while; each catch-up is quick. */
const SEEDING_MS = 120_000;
const CATCHING_UP_MS = 90_000;

let db: Db;
let cast: Cast;

function idOf(map: Map<string, string>, key: string): string {
  const id = map.get(key);
  if (!id) throw new Error(`The seed has no account for ${key}.`);
  return id;
}

/** Nobody has used the demo for longer than the idle spell: the last visit was long ago by the wall clock. */
async function leftIdle(on: Db): Promise<void> {
  const longAgo = Date.now() - 2 * IDLE_RESTORE_MINUTES * 60_000;
  await on.update(appMeta).set({ value: String(longAgo) }).where(eq(appMeta.key, LAST_VISIT_META_KEY));
}

async function restoredAt(on: Db): Promise<string | undefined> {
  const [row] = await on.select({ value: appMeta.value }).from(appMeta).where(eq(appMeta.key, RESTORED_META_KEY));
  return row?.value;
}

/** Vikram is still about twelfth in the queue, and Imran still holds one introduction made a few hours ago. */
async function expectWaitingAndOffered(now: Date): Promise<void> {
  const position = await waitingPosition(db, idOf(cast.evaluators, "vikram"));
  expect(position).toBeGreaterThanOrEqual(10);
  expect(position).toBeLessThanOrEqual(14);

  const offered = (await myIntroductions(db, idOf(cast.evaluators, "imran"), now)).filter(
    (introduction) => introduction.status === "offered",
  );
  expect(offered).toHaveLength(1);
  const hoursOld = (now.getTime() - offered[0].createdAt.getTime()) / 3_600_000;
  expect(hoursOld).toBeGreaterThanOrEqual(1);
  expect(hoursOld).toBeLessThanOrEqual(6);
  expect(offered[0].needsMyResponse).toBe(true);
}

beforeAll(async () => {
  db = await createTestDb();
  await ensureDemo(db, T0);
  cast = await loadCast(db);
}, SEEDING_MS);

describe("the first visit after an idle spell", () => {
  it(
    "after twelve quiet hours, brings the city up to date and then restores the personas as they started",
    async () => {
      const at = addHours(T0, 12);
      await leftIdle(db);
      await ensureDemo(db, at);
      expect(await restoredAt(db)).toBe(at.toISOString());
      await expectWaitingAndOffered(at);
    },
    CATCHING_UP_MS,
  );

  it(
    "after five quiet days, does the same",
    async () => {
      const at = addDays(addHours(T0, 12), 5);
      await leftIdle(db);
      await ensureDemo(db, at);
      expect(await restoredAt(db)).toBe(at.toISOString());
      await expectWaitingAndOffered(at);
    },
    CATCHING_UP_MS,
  );
});

describe("a named asker reading a real answer after a quiet spell", () => {
  it(
    "introduces herself at the run, so he has the whole time to respond and is never locked out",
    async () => {
      const written = addMinutes(addDays(addHours(T0, 12), 5), 5);
      const visitor = await makeAnswerer(db, { name: "Visitor answering before a quiet spell" });
      const introducing = NAMED_ASKERS.filter(
        (persona) => persona.script.whenAnswerIsConsidered === "introduce" && !persona.script.goesSilent,
      ).map((persona) => persona.key);
      const answerId = await answerNamedAsker(visitor.id, introducing, CONSIDERED, written);

      // Nothing runs for three days; then the engine catches up.
      const later = addDays(written, 3);
      await runEngine(db, later);

      const [introduction] = await db.select().from(introductions).where(eq(introductions.answerId, answerId));
      expect(introduction).toMatchObject({ status: "offered", answererId: visitor.id });
      expect(introduction.createdAt.getTime()).toBe(later.getTime());
      expect(respondByFor(introduction.createdAt).getTime() - later.getTime()).toBe(RESPONSE_WINDOW_HOURS * 3_600_000);
      expect(await findMember(db, visitor.id)).toMatchObject({ lockedOutUntil: null });
      const [answer] = await db.select().from(answers).where(eq(answers.id, answerId));
      expect(answer.decidedAt?.getTime()).toBe(later.getTime());
    },
    CATCHING_UP_MS,
  );
});

/** Writes an answer to the open question of the first of these named askers that will take it. */
async function answerNamedAsker(writerId: string, keys: string[], text: string, at: Date): Promise<string> {
  for (const key of keys) {
    const [open] = await myQuestions(db, idOf(cast.namedAskers, key), at);
    if (!open || open.status !== "open") continue;
    const written = await submitAnswer(db, writerId, open.questionId, { text, pasted: false }, at);
    if (written.ok) return written.answerId;
  }
  throw new Error("No named asker's question would take that answer.");
}
