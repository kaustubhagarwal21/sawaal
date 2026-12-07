import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { FeeBasis, IntroductionStatus } from "@/config/options";
import { INTRODUCTION_FEE_INR, REFUND_IF_SILENT_DAYS, WAIVERS_PER_YEAR } from "@/config/rules";
import type { Db } from "@/db";
import { events, introductions, messages, orders, outbox } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { chargeIntroductionFee, feeFor, ordersFor, settleRefunds } from "./payments";
import { REFUND_REASONS } from "./refunds";
import { blockMember } from "./safety";

/**
 * A new asker introduces herself to `answererId`. Each introduction needs its
 * own asker and question, because one man can answer a question only once.
 */
async function introductionTo(
  db: Db,
  answererId: string,
  fields: { status?: IntroductionStatus; feeBasis?: FeeBasis; createdAt?: Date; respondedAt?: Date } = {},
) {
  const asker = await makeAsker(db);
  const question = await makeQuestion(db, asker.id);
  const answer = await makeAnswer(db, question.id, answererId, { decision: "introduce", decidedAt: NOW, readAt: NOW });
  const introduction = await makeIntroduction(db, answer, asker.id, fields);
  return { asker, introduction };
}

/** He said yes at NOW and paid; nobody has written since. */
async function paidAndOpen() {
  const db = await createTestDb();
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  const { asker, introduction } = await introductionTo(db, rohit.id, {
    status: "open",
    feeBasis: "paid",
    createdAt: addHours(NOW, -5),
    respondedAt: NOW,
  });
  // Her opening line: written when she introduced herself, before his yes.
  await db.insert(messages).values({
    introductionId: introduction.id,
    senderId: asker.id,
    body: "I liked your answer.",
    createdAt: addHours(NOW, -5),
  });
  await db.insert(orders).values({
    userId: rohit.id,
    introductionId: introduction.id,
    amountInr: INTRODUCTION_FEE_INR,
    createdAt: NOW,
  });
  return { db, rohit, asker, introduction };
}

describe("what a yes would cost", () => {
  it("is nothing for a man none of whose introductions has reached his yes", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    expect(await feeFor(db, rohit.id, NOW)).toEqual({ basis: "first_free" });

    // Introductions that ended without a yes do not use up the free one.
    await introductionTo(db, rohit.id, { status: "declined" });
    await introductionTo(db, rohit.id, { status: "lapsed" });
    await introductionTo(db, rohit.id, { status: "offered" });
    expect(await feeFor(db, rohit.id, NOW)).toEqual({ basis: "first_free" });
  });

  it("is the fee once one introduction has reached his yes, with the yearly waiver on offer", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    await introductionTo(db, rohit.id, { status: "closed", feeBasis: "first_free", respondedAt: addDays(NOW, -30) });

    expect(await feeFor(db, rohit.id, NOW)).toEqual({
      basis: "paid",
      amountInr: INTRODUCTION_FEE_INR,
      waiverAvailable: true,
    });
  });

  it("offers no waiver once this year's has been used, and offers it again a year later", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    await introductionTo(db, rohit.id, { status: "closed", feeBasis: "first_free", respondedAt: addDays(NOW, -30) });
    for (let used = 0; used < WAIVERS_PER_YEAR; used += 1) {
      await introductionTo(db, rohit.id, { status: "open", feeBasis: "waiver", respondedAt: addDays(NOW, -10) });
    }

    expect(await feeFor(db, rohit.id, NOW)).toMatchObject({ basis: "paid", waiverAvailable: false });
    expect(await feeFor(db, rohit.id, addDays(NOW, 300))).toMatchObject({ basis: "paid", waiverAvailable: false });
    expect(await feeFor(db, rohit.id, addDays(NOW, 360))).toMatchObject({ basis: "paid", waiverAvailable: true });
  });

  it("is worked out for each man separately", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const imran = await makeAnswerer(db);
    await introductionTo(db, rohit.id, { status: "open", feeBasis: "first_free", respondedAt: NOW });

    expect((await feeFor(db, rohit.id, NOW)).basis).toBe("paid");
    expect((await feeFor(db, imran.id, NOW)).basis).toBe("first_free");
  });
});

describe("taking the fee (simulated)", () => {
  it("writes a paid test order and notes the payment", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const { introduction } = await introductionTo(db, rohit.id);

    const result = await chargeIntroductionFee(db, rohit.id, introduction.id, "success", NOW);
    expect(result).toMatchObject({ ok: true, amountInr: INTRODUCTION_FEE_INR });

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({
      userId: rohit.id,
      introductionId: introduction.id,
      amountInr: INTRODUCTION_FEE_INR,
      status: "paid",
      method: "test",
    });
    expect(order.createdAt.getTime()).toBe(NOW.getTime());

    const [event] = await db.select().from(events);
    expect(event).toMatchObject({ type: "fee_paid", userId: rohit.id });
    expect(event.at.getTime()).toBe(NOW.getTime());
  });

  it("writes nothing at all when the payment fails", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const { introduction } = await introductionTo(db, rohit.id);

    const result = await chargeIntroductionFee(db, rohit.id, introduction.id, "failure", NOW);
    expect(result).toMatchObject({ ok: false, error: "payment_failed" });
    expect(await db.select().from(orders)).toEqual([]);
    expect(await db.select().from(events)).toEqual([]);
  });

  it("refuses to charge anyone but the man the introduction was made to", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const imran = await makeAnswerer(db);
    const { asker, introduction } = await introductionTo(db, rohit.id);

    expect(await chargeIntroductionFee(db, imran.id, introduction.id, "success", NOW)).toMatchObject({ error: "not_yours" });
    expect(await chargeIntroductionFee(db, asker.id, introduction.id, "success", NOW)).toMatchObject({ error: "not_yours" });
    expect(await chargeIntroductionFee(db, rohit.id, randomUUID(), "success", NOW)).toMatchObject({ error: "not_yours" });
    expect(await db.select().from(orders)).toEqual([]);
  });

  it("refuses, and writes nothing, for an introduction no longer waiting for his yes", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const open = await introductionTo(db, rohit.id, { status: "open", feeBasis: "paid", respondedAt: NOW });
    const ended = await introductionTo(db, rohit.id, { status: "withdrawn" });
    const timedOut = await introductionTo(db, rohit.id, { createdAt: addDays(NOW, -4) });

    for (const { introduction } of [open, ended, timedOut]) {
      expect(await chargeIntroductionFee(db, rohit.id, introduction.id, "success", NOW)).toMatchObject({
        ok: false,
        error: "not_waiting",
      });
    }
    expect(await chargeIntroductionFee(db, rohit.id, "not-an-id", "success", NOW)).toMatchObject({ error: "not_yours" });
    expect(await db.select().from(orders)).toEqual([]);
  });

  it("never charges twice for one introduction", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const { introduction } = await introductionTo(db, rohit.id);
    await chargeIntroductionFee(db, rohit.id, introduction.id, "success", NOW);

    expect(await chargeIntroductionFee(db, rohit.id, introduction.id, "success", NOW)).toMatchObject({
      ok: false,
      error: "already_paid",
    });
    expect(await db.select().from(orders)).toHaveLength(1);
  });
});

describe("the refund when no reply comes", () => {
  it(`returns the fee once ${REFUND_IF_SILENT_DAYS} days have passed without a word from her`, async () => {
    const { db, rohit } = await paidAndOpen();
    const later = addDays(NOW, REFUND_IF_SILENT_DAYS);

    expect(await settleRefunds(db, later)).toBe(1);

    const [order] = await db.select().from(orders);
    expect(order.status).toBe("refunded");
    expect(order.refundedAt?.getTime()).toBe(later.getTime());
    expect(order.refundReason).toBe(`No reply came within ${REFUND_IF_SILENT_DAYS} days of your yes.`);
    const notices = await db.select().from(outbox).where(eq(outbox.toUserId, rohit.id));
    expect(notices).toHaveLength(1);

    // Nothing is left to refund the next time the clock moves.
    expect(await settleRefunds(db, addDays(later, 1))).toBe(0);
  });

  it("waits the full time before refunding", async () => {
    const { db } = await paidAndOpen();

    expect(await settleRefunds(db, addHours(addDays(NOW, REFUND_IF_SILENT_DAYS), -1))).toBe(0);
    expect((await db.select().from(orders))[0].status).toBe("paid");
  });

  it("refunds nothing if she replied after his yes, however briefly", async () => {
    const { db, asker, introduction } = await paidAndOpen();
    await db.insert(messages).values({
      introductionId: introduction.id,
      senderId: asker.id,
      body: "Hello.",
      createdAt: addDays(NOW, 2),
    });

    expect(await settleRefunds(db, addDays(NOW, REFUND_IF_SILENT_DAYS + 1))).toBe(0);
    expect((await db.select().from(orders))[0].status).toBe("paid");
  });

  it("does not count his own messages as her reply", async () => {
    const { db, rohit, introduction } = await paidAndOpen();
    await db.insert(messages).values({
      introductionId: introduction.id,
      senderId: rohit.id,
      body: "Hello, are you there?",
      createdAt: addDays(NOW, 1),
    });

    expect(await settleRefunds(db, addDays(NOW, REFUND_IF_SILENT_DAYS))).toBe(1);
  });

  it("has nothing to return for an introduction that cost him nothing", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    await introductionTo(db, rohit.id, { status: "open", feeBasis: "first_free", respondedAt: NOW });

    expect(await settleRefunds(db, addDays(NOW, REFUND_IF_SILENT_DAYS + 1))).toBe(0);
  });

  it("leaves alone a conversation he ended, or one the service ended", async () => {
    for (const endedBy of ["him", "nobody"] as const) {
      const { db, rohit, introduction } = await paidAndOpen();
      await db
        .update(introductions)
        .set({ status: "closed", endedAt: NOW, endedBy: endedBy === "him" ? rohit.id : null })
        .where(eq(introductions.id, introduction.id));

      expect(await settleRefunds(db, addDays(NOW, REFUND_IF_SILENT_DAYS + 1))).toBe(0);
      expect((await db.select().from(orders))[0].status).toBe("paid");
    }
  });

  it.each(["closed", "withdrawn"] as const)(
    "returns the fee, whatever the timing, when she %s it herself without ever writing",
    async (status) => {
      const { db, asker, introduction } = await paidAndOpen();
      await db
        .update(introductions)
        .set({ status, endedAt: addDays(NOW, 2), endedBy: asker.id })
        .where(eq(introductions.id, introduction.id));

      // Ending it is not a reply: the fee goes back at once, not after the days of silence.
      expect(await settleRefunds(db, addDays(NOW, 2))).toBe(1);
      expect((await db.select().from(orders))[0]).toMatchObject({
        status: "refunded",
        refundReason: REFUND_REASONS.endedWithoutReply,
      });
    },
  );

  it.each([
    ["closed it", null],
    ["blocked her", "blocked"],
  ] as const)(
    `returns the fee when he %s ${REFUND_IF_SILENT_DAYS} days or more after his yes with no word from her, before the job ran`,
    async (_, endReason) => {
      const { db, rohit, introduction } = await paidAndOpen();
      // As closeIntroduction and blockMember write it when he ends it himself.
      await db
        .update(introductions)
        .set({ status: "closed", endedAt: addDays(NOW, REFUND_IF_SILENT_DAYS), endedBy: rohit.id, endReason })
        .where(eq(introductions.id, introduction.id));
      const jobRuns = addDays(NOW, REFUND_IF_SILENT_DAYS + 3);

      expect(await settleRefunds(db, jobRuns)).toBe(1);
      const [order] = await db.select().from(orders);
      expect(order).toMatchObject({ status: "refunded", refundReason: REFUND_REASONS.silentForDays });
      expect(order.refundedAt?.getTime()).toBe(jobRuns.getTime());
      expect(await settleRefunds(db, addDays(jobRuns, 1))).toBe(0);
    },
  );

  it("returns the fee once when he blocks her after those days, whether the block or a later run pays it", async () => {
    const { db, rohit, asker } = await paidAndOpen();
    expect((await blockMember(db, rohit.id, asker.id, addDays(NOW, REFUND_IF_SILENT_DAYS + 1))).ok).toBe(true);

    await settleRefunds(db, addDays(NOW, REFUND_IF_SILENT_DAYS + 2));
    expect(await settleRefunds(db, addDays(NOW, REFUND_IF_SILENT_DAYS + 3))).toBe(0);
    expect((await db.select().from(orders))[0]).toMatchObject({
      status: "refunded",
      refundReason: REFUND_REASONS.silentForDays,
    });
    const refundNotices = await db.select().from(outbox).where(eq(outbox.toUserId, rohit.id));
    expect(refundNotices.filter((notice) => notice.subject.includes("refunded"))).toHaveLength(1);
  });

  it("leaves alone a conversation he ended a moment before those days were up", async () => {
    const { db, rohit, introduction } = await paidAndOpen();
    await db
      .update(introductions)
      .set({ status: "closed", endedAt: addHours(addDays(NOW, REFUND_IF_SILENT_DAYS), -1), endedBy: rohit.id })
      .where(eq(introductions.id, introduction.id));

    expect(await settleRefunds(db, addDays(NOW, 60))).toBe(0);
    expect((await db.select().from(orders))[0].status).toBe("paid");
  });

  it("keeps the fee when he ended it after those days but she had written since his yes", async () => {
    const { db, rohit, asker, introduction } = await paidAndOpen();
    await db.insert(messages).values({
      introductionId: introduction.id,
      senderId: asker.id,
      body: "Hello.",
      createdAt: addDays(NOW, 3),
    });
    await db
      .update(introductions)
      .set({ status: "closed", endedAt: addDays(NOW, REFUND_IF_SILENT_DAYS + 1), endedBy: rohit.id })
      .where(eq(introductions.id, introduction.id));

    expect(await settleRefunds(db, addDays(NOW, REFUND_IF_SILENT_DAYS + 2))).toBe(0);
    expect((await db.select().from(orders))[0].status).toBe("paid");
  });

  it("keeps the fee when she wrote after his yes and then closed the conversation", async () => {
    const { db, asker, introduction } = await paidAndOpen();
    await db.insert(messages).values({
      introductionId: introduction.id,
      senderId: asker.id,
      body: "Hello.",
      createdAt: addDays(NOW, 1),
    });
    await db
      .update(introductions)
      .set({ status: "closed", endedAt: addDays(NOW, 2), endedBy: asker.id })
      .where(eq(introductions.id, introduction.id));

    expect(await settleRefunds(db, addDays(NOW, REFUND_IF_SILENT_DAYS + 1))).toBe(0);
    expect((await db.select().from(orders))[0].status).toBe("paid");
  });
});

describe("a member's own orders", () => {
  it("lists his payments newest first, and nobody else's", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const imran = await makeAnswerer(db);
    const first = await introductionTo(db, rohit.id);
    const second = await introductionTo(db, rohit.id);
    const other = await introductionTo(db, imran.id);
    await chargeIntroductionFee(db, rohit.id, first.introduction.id, "success", NOW);
    await chargeIntroductionFee(db, rohit.id, second.introduction.id, "success", addDays(NOW, 1));
    await chargeIntroductionFee(db, imran.id, other.introduction.id, "success", NOW);

    const mine = await ordersFor(db, rohit.id);
    expect(mine.map((order) => order.introductionId)).toEqual([second.introduction.id, first.introduction.id]);
    expect(mine[0]).toEqual({
      id: expect.any(String),
      amountInr: INTRODUCTION_FEE_INR,
      status: "paid",
      createdAt: addDays(NOW, 1),
      refundedAt: null,
      refundReason: null,
      introductionId: second.introduction.id,
    });
    expect(await ordersFor(db, first.asker.id)).toEqual([]);
  });
});
