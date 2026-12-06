import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import { DEMO_STEP_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { appMeta, introductions, messages } from "@/db/schema";
import {
  ENGINE_META_KEY,
  IDLE_RESTORE_MINUTES,
  LAST_VISIT_META_KEY,
  RESTORED_META_KEY,
  addMinutes,
  engineValue,
  ensureDemo,
  loadCast,
  sendLineIfUnchanged,
} from "@/demo/engine";
import { restoreEvaluators } from "@/demo/evaluators";
import { addHours } from "@/lib/time";

import { createTestDb } from "./test-db";

/**
 * What counts as using the demo, and when the mark of the last visit is
 * written. A restore after an idle spell is due when that mark is old, so the
 * mark must never claim a visit that did not leave the personas fresh.
 */

// The real restore, which a test can make fail once.
vi.mock("@/demo/evaluators", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/demo/evaluators")>();
  return { ...real, restoreEvaluators: vi.fn(real.restoreEvaluators) };
});

/** When the demo is first used: a Monday evening in Bengaluru. */
const T0 = new Date("2026-12-07T13:30:00Z");

const SEEDING_MS = 120_000;
const CATCHING_UP_MS = 90_000;

let db: Db;

async function metaValue(on: Db, key: string): Promise<string | undefined> {
  const [row] = await on.select({ value: appMeta.value }).from(appMeta).where(eq(appMeta.key, key));
  return row?.value;
}

/** Nobody has used the demo for longer than the idle spell. */
async function leftIdle(on: Db): Promise<string> {
  const longAgo = String(Date.now() - 2 * IDLE_RESTORE_MINUTES * 60_000);
  await on.update(appMeta).set({ value: longAgo }).where(eq(appMeta.key, LAST_VISIT_META_KEY));
  return longAgo;
}

function quietLog(): void {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  onTestFinished(() => logged.mockRestore());
}

beforeAll(async () => {
  db = await createTestDb();
  await ensureDemo(db, T0);
}, SEEDING_MS);

describe("the mark of the last visit", () => {
  it(
    "is written only once a due restore has succeeded, so a failed restore is tried again by the next request",
    async () => {
      quietLog();
      const idleSince = await leftIdle(db);
      vi.mocked(restoreEvaluators).mockRejectedValueOnce(new Error("The restore could not finish."));

      const first = addHours(T0, 1);
      await ensureDemo(db, first);
      expect(await metaValue(db, LAST_VISIT_META_KEY)).toBe(idleSince);
      expect(await metaValue(db, RESTORED_META_KEY)).toBe(T0.toISOString());

      const next = addMinutes(first, 1);
      await ensureDemo(db, next);
      expect(await metaValue(db, RESTORED_META_KEY)).toBe(next.toISOString());
      expect(Number(await metaValue(db, LAST_VISIT_META_KEY))).toBeGreaterThan(Number(idleSince));
    },
    CATCHING_UP_MS,
  );
});

describe("the engine's lease", () => {
  const EVENING = addHours(T0, 2 + DEMO_STEP_HOURS);

  it(
    "is held in real time, so letting an evening pass cannot take it from a run in progress",
    async () => {
      const steps = await metaValue(db, "world_steps_done");
      const held = engineValue(addHours(T0, 2), Date.now() + 5 * 60_000);
      await db.update(appMeta).set({ value: held }).where(eq(appMeta.key, ENGINE_META_KEY));

      await ensureDemo(db, EVENING);
      expect(await metaValue(db, ENGINE_META_KEY)).toBe(held);
      expect(await metaValue(db, "world_steps_done")).toBe(steps);

      // Once the run in progress has let go, the next request catches up with the evening.
      await db
        .update(appMeta)
        .set({ value: engineValue(addHours(T0, 2), 0) })
        .where(eq(appMeta.key, ENGINE_META_KEY));
      await ensureDemo(db, EVENING);
      expect(await metaValue(db, ENGINE_META_KEY)).toBe(engineValue(EVENING, 0));
      expect(Number(await metaValue(db, "world_steps_done"))).toBeGreaterThan(Number(steps));
    },
    CATCHING_UP_MS,
  );

  it("lets a persona's line in only while the conversation holds the messages it was chosen from", async () => {
    const cast = await loadCast(db);
    const meera = cast.evaluators.get("meera") ?? "";
    const karthik = cast.namedAnswerers.get("karthik") ?? "";
    const [talking] = await db
      .select({ id: introductions.id })
      .from(introductions)
      .where(and(eq(introductions.askerId, meera), eq(introductions.answererId, karthik), eq(introductions.status, "open")));
    const held = await db.$count(messages, eq(messages.introductionId, talking.id));
    const due = {
      introductionId: talking.id,
      personaId: karthik,
      line: "Sorry, I was cooking. Where were we?",
      at: EVENING,
      messagesSeen: held - 1,
    };

    expect(await sendLineIfUnchanged(db, due)).toBe(false);
    expect(await db.$count(messages, eq(messages.introductionId, talking.id))).toBe(held);
    expect(await sendLineIfUnchanged(db, { ...due, messagesSeen: held })).toBe(true);
    expect(await db.$count(messages, eq(messages.introductionId, talking.id))).toBe(held + 1);
  });
});

describe("what counts as using the demo", () => {
  it(
    "is a signed-in request: a public page lets the city catch up but neither marks a visit nor restores the personas",
    async () => {
      const idleSince = await leftIdle(db);
      const restoredBefore = await metaValue(db, RESTORED_META_KEY);

      const board = addHours(T0, 3 + DEMO_STEP_HOURS);
      await ensureDemo(db, board, { countsAsUse: false });
      expect(await metaValue(db, ENGINE_META_KEY)).toBe(engineValue(board, 0));
      expect(await metaValue(db, LAST_VISIT_META_KEY)).toBe(idleSince);
      expect(await metaValue(db, RESTORED_META_KEY)).toBe(restoredBefore);

      const signedIn = addMinutes(board, 2);
      await ensureDemo(db, signedIn);
      expect(await metaValue(db, RESTORED_META_KEY)).toBe(signedIn.toISOString());
      expect(Number(await metaValue(db, LAST_VISIT_META_KEY))).toBeGreaterThan(Number(idleSince));
    },
    CATCHING_UP_MS,
  );
});
