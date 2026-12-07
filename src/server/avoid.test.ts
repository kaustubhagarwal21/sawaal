import { describe, expect, it } from "vitest";

import { QUESTION_OPEN_DAYS } from "@/config/rules";
import { avoidList, events, orders, outbox } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import {
  AVOID_LIST_CLEARED,
  CLEARING_WAITS,
  addToAvoidList,
  avoidEachOther,
  avoidListSize,
  clearAvoidList,
  excludedByAvoidLists,
  hashEmail,
  questionTheListGuards,
} from "./avoid";
import { closeQuestion } from "./questions";
import { refundIntroductionFee } from "./refunds";

describe("the avoid list", () => {
  it("stores only hashes, and treats an address the same however it is typed", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);

    expect(await addToAvoidList(db, ananya.id, ["  Ex.Boyfriend@Example.com ", "ex.boyfriend@example.com", "not an email"], NOW)).toBe(1);

    const [row] = await db.select().from(avoidList);
    expect(row.emailHash).toBe(hashEmail("ex.boyfriend@example.com"));
    expect(row.emailHash).not.toContain("ex.boyfriend");
    expect(await avoidListSize(db, ananya.id)).toBe(1);
  });

  it("keeps two people apart in both directions when either has listed the other", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { email: "ananya@example.com" });
    const ex = await makeAnswerer(db, { email: "ex@example.com" });
    const rohit = await makeAnswerer(db, { email: "rohit@example.com" });
    await addToAvoidList(db, ananya.id, ["ex@example.com"], NOW);

    // From her side: of these two men, the one she listed is excluded.
    expect(await excludedByAvoidLists(db, ananya, [ex, rohit])).toEqual(new Set([ex.id]));
    // From his side: she is excluded for him too, although he listed nobody.
    expect(await excludedByAvoidLists(db, ex, [ananya])).toEqual(new Set([ananya.id]));
    expect(await avoidEachOther(db, ananya, ex)).toBe(true);
    expect(await avoidEachOther(db, ananya, rohit)).toBe(false);

    await clearAvoidList(db, ananya.id, NOW);
    expect(await avoidEachOther(db, ananya, ex)).toBe(false);
  });

  it("dates a clearing, so that the questions open at that moment can be kept away, and dates nothing when the list was empty", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await clearAvoidList(db, ananya.id, NOW);
    expect(await db.select().from(events)).toEqual([]);

    await addToAvoidList(db, ananya.id, ["ex@example.com"], NOW);
    await clearAvoidList(db, ananya.id, NOW);

    expect(await avoidListSize(db, ananya.id)).toBe(0);
    const recorded = await db.select().from(events);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ type: AVOID_LIST_CLEARED, userId: ananya.id, meta: null });
    expect(recorded[0].at.getTime()).toBe(NOW.getTime());
  });

  it("refuses to clear an asker's list while her question is open, saying why and when it can be cleared", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await addToAvoidList(db, ananya.id, ["ex@example.com"], NOW);
    await makeQuestion(db, ananya.id, { openedAt: NOW });

    expect(await clearAvoidList(db, ananya.id, addHours(NOW, 1))).toEqual({
      ok: false,
      error: "question_open",
      message: CLEARING_WAITS,
    });
    expect(CLEARING_WAITS).toContain(`${QUESTION_OPEN_DAYS} days after you posted the question`);
    expect(CLEARING_WAITS).toContain("closing the question while it is still taking answers");
    expect(CLEARING_WAITS).not.toMatch(/[—!]/);
  });

  it("has nothing to refuse when the list is already empty", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await makeQuestion(db, ananya.id, { openedAt: NOW });

    expect(await clearAvoidList(db, ananya.id, addHours(NOW, 1))).toEqual({ ok: true });
    expect(await db.select().from(events)).toEqual([]);
  });
});

describe("the question an asker's list guards", () => {
  it("is her question that is not closed and is still within its days, with when those days end and its answers so far", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    await addToAvoidList(db, ananya.id, ["ex@example.com"], addHours(NOW, -1));
    await addToAvoidList(db, rohit.id, ["ex@example.com"], addHours(NOW, -1));
    expect(await questionTheListGuards(db, ananya.id, NOW)).toBeNull();

    const question = await makeQuestion(db, ananya.id, { openedAt: NOW });
    await makeAnswer(db, question.id, rohit.id);
    const until = addDays(NOW, QUESTION_OPEN_DAYS);

    expect(await questionTheListGuards(db, ananya.id, addHours(NOW, 1))).toEqual({
      questionId: question.id,
      openedAt: NOW,
      until,
      answers: 1,
    });
    expect(await questionTheListGuards(db, ananya.id, until)).toBeNull();
    // Someone who asks nothing has no question for a list to guard.
    expect(await questionTheListGuards(db, rohit.id, NOW)).toBeNull();
  });

  it("is nothing when no address on her list was there when the question was posted", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await makeQuestion(db, ananya.id, { openedAt: NOW });
    expect(await questionTheListGuards(db, ananya.id, addHours(NOW, 1))).toBeNull();

    // Added afterwards, an address applies from her next question, not to this one.
    await addToAvoidList(db, ananya.id, ["ex@example.com"], addHours(NOW, 1));
    expect(await questionTheListGuards(db, ananya.id, addHours(NOW, 2))).toBeNull();
  });

  it("is nothing once she has closed her question", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await addToAvoidList(db, ananya.id, ["ex@example.com"], addHours(NOW, -1));
    const question = await makeQuestion(db, ananya.id, { openedAt: NOW });

    await closeQuestion(db, ananya.id, question.id, addHours(NOW, 1));

    expect(await questionTheListGuards(db, ananya.id, addHours(NOW, 2))).toBeNull();
  });
});

describe("refunding an introduction fee", () => {
  it("marks the paid order refunded, tells the payer, and does nothing a second time", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    const question = await makeQuestion(db, ananya.id);
    const answer = await makeAnswer(db, question.id, rohit.id);
    const introduction = await makeIntroduction(db, answer, ananya.id, { status: "open" });
    await db.insert(orders).values({ userId: rohit.id, introductionId: introduction.id, amountInr: 149, createdAt: NOW });

    expect(await refundIntroductionFee(db, introduction.id, "She did not reply within 7 days.", NOW)).toBe(149);

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ status: "refunded", refundReason: "She did not reply within 7 days." });
    expect(order.refundedAt?.getTime()).toBe(NOW.getTime());
    const notices = await db.select().from(outbox);
    expect(notices).toHaveLength(1);
    expect(notices[0].toUserId).toBe(rohit.id);

    expect(await refundIntroductionFee(db, introduction.id, "again", NOW)).toBe(0);
  });
});
