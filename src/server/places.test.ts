import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { describe, expect, it } from "vitest";

import { UNREAD_RETURN_DAYS } from "@/config/rules";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { answers, members } from "@/db/schema";
import { addDays } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { advanceClock, appNow, resetClock } from "./clock";
import { admitWaiting, answersLeftThisWeek, answersUsedThisWeek, cityNumbers, waitingPosition } from "./places";

describe("a city's numbers", () => {
  it("counts askers, this week's questions, and answerers with and without a place", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await makeAsker(db);
    await makeAsker(db, { city: "pune" }); // another city: not counted
    await makeAnswerer(db);
    await makeAnswerer(db);
    await makeAnswerer(db, { admittedAt: null }); // waiting for a place
    await makeQuestion(db, ananya.id);
    await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -10) }); // older than a week: not counted

    expect(await cityNumbers(db, "bengaluru", NOW)).toEqual({
      city: "bengaluru",
      askers: 2,
      questionsThisWeek: 1,
      capacity: 8,
      admittedAnswerers: 2,
      waitingAnswerers: 1,
      allowance: 3, // 8 places for 2 people would be 4 each; the allowance stops at 3
    });
  });
});

describe("the weekly allowance in use", () => {
  it("counts an answer until its slot is returned, and forgets answers older than a week", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    const thisWeek = await makeQuestion(db, ananya.id);
    const lastWeek = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -9) });
    const fresh = await makeAnswer(db, thisWeek.id, rohit.id);
    await makeAnswer(db, lastWeek.id, rohit.id, { createdAt: addDays(NOW, -8) });

    expect(await answersUsedThisWeek(db, rohit.id, NOW)).toBe(1);
    expect(await answersLeftThisWeek(db, rohit.id, "bengaluru", NOW)).toBe(2);

    // Marked as the job marks an answer nobody read in time: at the end of its days.
    await db.update(answers).set({ slotReturnedAt: addDays(NOW, UNREAD_RETURN_DAYS) }).where(eq(answers.id, fresh.id));
    expect(await answersUsedThisWeek(db, rohit.id, NOW)).toBe(0);
  });

  it("keeps counting an answer its writer took back, read or not", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    const unread = await makeAnswer(db, (await makeQuestion(db, ananya.id)).id, rohit.id);
    const kept = await makeAnswer(db, (await makeQuestion(db, ananya.id)).id, rohit.id, {
      decision: "keep",
      decidedAt: NOW,
      readAt: NOW,
    });

    for (const answer of [unread, kept]) {
      await db.update(answers).set({ slotReturnedAt: NOW }).where(eq(answers.id, answer.id));
    }
    expect(await answersUsedThisWeek(db, rohit.id, NOW)).toBe(2);
  });
});

describe("waiting for a place", () => {
  it("admits people in the order they joined, only while the city has room", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const first = await makeAnswerer(db, { admittedAt: null, createdAt: addDays(NOW, -3) });
    const second = await makeAnswerer(db, { admittedAt: null, createdAt: addDays(NOW, -2) });
    const third = await makeAnswerer(db, { admittedAt: null, createdAt: addDays(NOW, -1) });

    // Nobody has asked anything, so there is nothing to answer and nobody is admitted.
    expect(await admitWaiting(db, "bengaluru", NOW)).toEqual([]);
    expect(await waitingPosition(db, first.id)).toBe(1);
    expect(await waitingPosition(db, third.id)).toBe(3);

    // One question makes room for eight answers: all three get a place.
    await makeQuestion(db, ananya.id);
    expect(await admitWaiting(db, "bengaluru", NOW)).toEqual([first.id, second.id, third.id]);
    expect(await waitingPosition(db, first.id)).toBeNull();

    const [row] = await db.select().from(members).where(eq(members.userId, second.id));
    expect(row.admittedAt?.getTime()).toBe(NOW.getTime());
  });

  it("stops admitting when everyone already in would no longer get a turn", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await makeQuestion(db, ananya.id); // room for 8
    for (let index = 0; index < 7; index += 1) await makeAnswerer(db);
    const next = await makeAnswerer(db, { admittedAt: null, createdAt: addDays(NOW, -2) });
    const later = await makeAnswerer(db, { admittedAt: null, createdAt: addDays(NOW, -1) });

    expect(await admitWaiting(db, "bengaluru", NOW)).toEqual([next.id]);
    expect(await waitingPosition(db, later.id)).toBe(1);
    expect(await waitingPosition(db, ananya.id)).toBeNull(); // askers never wait
  });

  it("takes the city's lock before counting its places, so two runs at once fill each place only once", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await makeQuestion(db, ananya.id); // room for 8
    for (let index = 0; index < 6; index += 1) await makeAnswerer(db);
    for (let index = 0; index < 5; index += 1) await makeAnswerer(db, { admittedAt: null, createdAt: addDays(NOW, -index - 1) });

    // The same database, with every statement noted in the order it is sent.
    const sent: string[] = [];
    const watched = drizzle((db as unknown as { $client: PGlite }).$client, {
      schema,
      logger: { logQuery: (query) => sent.push(query) },
    }) as unknown as Db;

    const [first, second] = await Promise.all([
      admitWaiting(watched, "bengaluru", NOW),
      admitWaiting(watched, "bengaluru", NOW),
    ]);

    const locks = sent.findIndex((query) => /pg_advisory_xact_lock/i.test(query));
    const counts = sent.findIndex((query) => /select count/i.test(query));
    expect(locks).toBeGreaterThanOrEqual(0);
    expect(counts).toBeGreaterThan(locks);
    expect(first.length + second.length).toBe(2);
    expect((await cityNumbers(db, "bengaluru", NOW)).admittedAnswerers).toBe(8);
  });
});

describe("the app's clock", () => {
  it("is the real time until it is moved, and moves by whole steps", async () => {
    const db = await createTestDb();
    const before = Date.now();
    expect(Math.abs((await appNow(db)).getTime() - before)).toBeLessThan(5_000);

    await advanceClock(db, 12);
    await advanceClock(db, 12);
    const moved = (await appNow(db)).getTime() - Date.now();
    expect(Math.round(moved / 3_600_000)).toBe(24);

    await resetClock(db);
    expect(Math.abs((await appNow(db)).getTime() - Date.now())).toBeLessThan(5_000);
  });
});
