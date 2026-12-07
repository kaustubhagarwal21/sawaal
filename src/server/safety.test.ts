import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { REPORT_FORM_NOTE, reportFiledSentence } from "@/components/safety/sentences";
import { AUTO_HIDE_CATEGORIES, INTRODUCTION_STATUSES, REPORT_CATEGORIES, REPORT_CATEGORY_LABELS } from "@/config/options";
import { GRIEVANCE_DAYS, INTRODUCTION_FEE_INR, REFUND_IF_SILENT_DAYS, RESPONSE_WINDOW_HOURS, TAKEDOWN_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { blocks, events, introductions, members, messages, orders, outbox, reports, tombstones, users } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { inBothWorlds, nameRow, normalise, twoWorlds, whatImranSees, type World } from "../../test/two-worlds";
import { standingFromOffers, unsettledLockoutUntil } from "./lapses";
import { settleRefunds } from "./payments";
import { REFUND_REASONS } from "./refunds";
import {
  REPORT_DETAILS_MAX_CHARS,
  blockByAnswer,
  blockMember,
  isFounder,
  listReports,
  reportByAnswer,
  reportMember,
  resolveReport,
  subjectRefFor,
} from "./safety";
import { profileAccess } from "./visibility";

/** Ananya asked, Rohit answered, and she introduced herself. Most tests start here. */
async function introduced(status: "offered" | "open" = "open") {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  const question = await makeQuestion(db, ananya.id);
  const answer = await makeAnswer(db, question.id, rohit.id, { readAt: NOW, decision: "introduce", decidedAt: NOW });
  const introduction = await makeIntroduction(db, answer, ananya.id, { status });
  return { db, ananya, rohit, question, answer, introduction };
}

async function makeFounder(db: Db) {
  const [founder] = await db
    .insert(users)
    .values({
      email: "founder@example.com",
      passwordHash: "not-a-real-hash",
      displayName: "Founder",
      role: "founder",
      createdAt: NOW,
    })
    .returning();
  return founder;
}

async function introductionRow(db: Db, id: string) {
  const [row] = await db.select().from(introductions).where(eq(introductions.id, id));
  return row;
}

async function memberRow(db: Db, userId: string) {
  const [row] = await db.select().from(members).where(eq(members.userId, userId));
  return row;
}

/** The answerer paid the fee for this introduction. */
async function paidBy(db: Db, userId: string, introductionId: string) {
  await db.insert(orders).values({ userId, introductionId, amountInr: INTRODUCTION_FEE_INR, createdAt: NOW });
}

async function noticesFor(db: Db, userId: string) {
  return db.select().from(outbox).where(eq(outbox.toUserId, userId));
}

describe("who is a founder", () => {
  it("only an account whose role says so", async () => {
    const db = await createTestDb();
    const founder = await makeFounder(db);
    const rohit = await makeAnswerer(db);

    expect(await isFounder(db, founder.id)).toBe(true);
    expect(await isFounder(db, rohit.id)).toBe(false);
    expect(await isFounder(db, randomUUID())).toBe(false);
  });
});

describe("the reference a report keeps to a person", () => {
  it("is the same every time for one person and different for another", () => {
    const one = randomUUID();
    expect(subjectRefFor(one)).toBe(subjectRefFor(one));
    expect(subjectRefFor(one)).not.toBe(subjectRefFor(randomUUID()));
  });

  it("is a hash, and does not contain the id it was made from", () => {
    const id = randomUUID();
    expect(subjectRefFor(id)).toMatch(/^[0-9a-f]{64}$/);
    expect(subjectRefFor(id)).not.toContain(id);
  });
});

describe("blocking", () => {
  it("refuses to block yourself", async () => {
    const { db, ananya } = await introduced();
    const result = await blockMember(db, ananya.id, ananya.id, NOW);

    expect(result).toMatchObject({ ok: false, error: "cannot_block_self" });
    expect(await db.select().from(blocks)).toHaveLength(0);
  });

  it("refuses an id that belongs to nobody", async () => {
    const { db, ananya } = await introduced();
    expect(await blockMember(db, ananya.id, randomUUID(), NOW)).toMatchObject({ ok: false, error: "not_found" });
  });

  it("ends every view between the two at once", async () => {
    const { db, ananya, rohit } = await introduced();
    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("full");

    expect(await blockMember(db, ananya.id, rohit.id, NOW)).toEqual({ ok: true, introductionsEnded: 1 });

    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("none");
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
  });

  it.each(["offered", "open"] as const)("closes an introduction that is %s, noting who ended it and why", async (status) => {
    const { db, ananya, rohit, introduction } = await introduced(status);
    const later = addHours(NOW, 5);
    await blockMember(db, rohit.id, ananya.id, later);

    const row = await introductionRow(db, introduction.id);
    expect(row).toMatchObject({ status: "closed", endedBy: rohit.id, endReason: "blocked" });
    expect(row.endedAt?.getTime()).toBe(later.getTime());
  });

  it("returns his fee when she blocks him after his paid yes without having written, as a withdrawal would", async () => {
    const { db, ananya, rohit, introduction } = await introduced();
    await db
      .update(introductions)
      .set({ feeBasis: "paid", respondedAt: NOW })
      .where(eq(introductions.id, introduction.id));
    await paidBy(db, rohit.id, introduction.id);
    const later = addDays(NOW, 3);

    await blockMember(db, ananya.id, rohit.id, later);

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ status: "refunded", refundReason: REFUND_REASONS.endedWithoutReply });
    expect(order.refundedAt?.getTime()).toBe(later.getTime());
    // What he is told about the money never says that he was blocked.
    const refundNotice = (await noticesFor(db, rohit.id)).find((notice) => notice.subject.includes("refunded"));
    expect(`${refundNotice?.subject} ${refundNotice?.body}`.toLowerCase()).not.toContain("block");
  });

  it("keeps his fee when he is the one who blocks soon after his yes, or when she had written and the day had passed", async () => {
    for (const who of ["he blocks", "she wrote"] as const) {
      const { db, ananya, rohit, introduction } = await introduced();
      await db
        .update(introductions)
        .set({ feeBasis: "paid", respondedAt: NOW })
        .where(eq(introductions.id, introduction.id));
      await paidBy(db, rohit.id, introduction.id);
      if (who === "she wrote") {
        await db.insert(messages).values({ introductionId: introduction.id, senderId: ananya.id, body: "Hi.", createdAt: addHours(NOW, 1) });
        await blockMember(db, ananya.id, rohit.id, addDays(NOW, 3));
      } else {
        await blockMember(db, rohit.id, ananya.id, addHours(NOW, 1));
      }
      expect((await db.select().from(orders))[0].status, who).toBe("paid");
    }
  });

  /** He said yes at NOW and paid. Her opening line came before his yes; `herReplyAt` adds a message from her after it. */
  async function paidYes(herReplyAt?: Date) {
    const { db, ananya, rohit, introduction } = await introduced();
    await db.update(introductions).set({ feeBasis: "paid", respondedAt: NOW }).where(eq(introductions.id, introduction.id));
    await paidBy(db, rohit.id, introduction.id);
    await db.insert(messages).values({ introductionId: introduction.id, senderId: ananya.id, body: "I liked your answer.", createdAt: addHours(NOW, -5) });
    if (herReplyAt) {
      await db.insert(messages).values({ introductionId: introduction.id, senderId: ananya.id, body: "Hello.", createdAt: herReplyAt });
    }
    return { db, ananya, rohit };
  }

  it(`returns his fee at once, and once only, when he blocks her ${REFUND_IF_SILENT_DAYS} days after his yes with no word from her`, async () => {
    const { db, ananya, rohit } = await paidYes();
    const due = addDays(NOW, REFUND_IF_SILENT_DAYS);

    expect(await blockMember(db, rohit.id, ananya.id, due)).toEqual({ ok: true, introductionsEnded: 1 });

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ status: "refunded", refundReason: REFUND_REASONS.silentForDays });
    expect(order.refundedAt?.getTime()).toBe(due.getTime());
    // The job that pays such refunds finds nothing left to pay.
    expect(await settleRefunds(db, addDays(due, 1))).toBe(0);
    const refunds = (await noticesFor(db, rohit.id)).filter((notice) => notice.subject.includes("refunded"));
    expect(refunds).toHaveLength(1);
  });

  it("returns nothing when he blocks her a day before those days are up, or after she wrote since his yes", async () => {
    const cases = [
      { why: "a day early", herReplyAt: undefined, blockAt: addDays(NOW, REFUND_IF_SILENT_DAYS - 1) },
      { why: "she wrote", herReplyAt: addDays(NOW, 1), blockAt: addDays(NOW, REFUND_IF_SILENT_DAYS) },
    ];
    for (const { why, herReplyAt, blockAt } of cases) {
      const { db, ananya, rohit } = await paidYes(herReplyAt);

      expect(await blockMember(db, rohit.id, ananya.id, blockAt), why).toEqual({ ok: true, introductionsEnded: 1 });

      expect((await db.select().from(orders))[0], why).toMatchObject({ status: "paid", refundedAt: null });
      expect(await settleRefunds(db, addDays(blockAt, 30)), why).toBe(0);
      expect((await db.select().from(orders))[0].status, why).toBe("paid");
    }
  });

  it("leaves an offer whose time had already run out to be written down as a lapse", async () => {
    const { db, ananya, rohit, introduction } = await introduced("offered");

    expect(await blockMember(db, ananya.id, rohit.id, addHours(NOW, 80))).toEqual({ ok: true, introductionsEnded: 0 });
    expect((await introductionRow(db, introduction.id)).status).toBe("offered");
  });

  it("leaves alone an introduction that had already ended, and introductions with other people", async () => {
    const { db, ananya, rohit, question, introduction } = await introduced();
    await db
      .update(introductions)
      .set({ status: "withdrawn", endedAt: addDays(NOW, -1), endedBy: ananya.id, endReason: "withdrawn" })
      .where(eq(introductions.id, introduction.id));
    const imran = await makeAnswerer(db, { name: "Imran" });
    const other = await makeIntroduction(db, await makeAnswer(db, question.id, imran.id), ananya.id, { status: "open" });

    expect(await blockMember(db, ananya.id, rohit.id, NOW)).toEqual({ ok: true, introductionsEnded: 0 });

    expect(await introductionRow(db, introduction.id)).toMatchObject({ status: "withdrawn", endReason: "withdrawn" });
    expect((await introductionRow(db, other.id)).status).toBe("open");
  });

  it("is harmless when repeated", async () => {
    const { db, ananya, rohit } = await introduced();
    await blockMember(db, ananya.id, rohit.id, NOW);
    expect(await blockMember(db, ananya.id, rohit.id, addDays(NOW, 1))).toEqual({ ok: true, introductionsEnded: 0 });

    const rows = await db.select().from(blocks);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ blockerId: ananya.id, blockedId: rohit.id });
    expect(rows[0].at.getTime()).toBe(NOW.getTime());
  });

  it("tells the other person only that an introduction ended, never that they were blocked", async () => {
    const { db, ananya, rohit } = await introduced();
    await blockMember(db, ananya.id, rohit.id, NOW);

    const told = await noticesFor(db, rohit.id);
    expect(told).toHaveLength(1);
    expect(`${told[0].subject} ${told[0].body}`.toLowerCase()).not.toContain("block");
    expect(`${told[0].subject} ${told[0].body}`).not.toContain("Ananya");
    expect(told[0].createdAt.getTime()).toBe(NOW.getTime());
    expect(await noticesFor(db, ananya.id)).toHaveLength(0);
  });

  it("sends no notice when there was no introduction to end", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    await makeAnswer(db, (await makeQuestion(db, ananya.id)).id, rohit.id);

    await blockMember(db, ananya.id, rohit.id, NOW);
    expect(await noticesFor(db, rohit.id)).toHaveLength(0);
  });
});

describe("filing a report", () => {
  const harassment = { category: "harassment", details: "He would not stop messaging." };

  it("refuses a category that does not exist", async () => {
    const { db, ananya, rohit } = await introduced();
    const result = await reportMember(db, ananya.id, { subjectId: rohit.id, category: "boring", details: "" }, NOW);

    expect(result).toMatchObject({ ok: false, error: "unknown_category" });
    expect(await db.select().from(reports)).toHaveLength(0);
  });

  it("refuses details longer than the limit, and accepts details exactly at it", async () => {
    const { db, ananya, rohit } = await introduced();
    const tooLong = "x".repeat(REPORT_DETAILS_MAX_CHARS + 1);
    const result = await reportMember(db, ananya.id, { subjectId: rohit.id, category: "other", details: tooLong }, NOW);
    expect(result).toMatchObject({ ok: false, error: "details_too_long" });
    if (!result.ok) expect(result.message).toContain(String(REPORT_DETAILS_MAX_CHARS));

    const atLimit = "x".repeat(REPORT_DETAILS_MAX_CHARS);
    expect((await reportMember(db, ananya.id, { subjectId: rohit.id, category: "other", details: atLimit }, NOW)).ok).toBe(true);
  });

  it("refuses a report about yourself", async () => {
    const { db, ananya } = await introduced();
    const result = await reportMember(db, ananya.id, { subjectId: ananya.id, ...harassment }, NOW);

    expect(result).toMatchObject({ ok: false, error: "cannot_report_self" });
  });

  it("refuses a report about someone the reporter has never been in contact with", async () => {
    const { db, rohit } = await introduced();
    const stranger = await makeAsker(db, { name: "Meera" });

    expect(await reportMember(db, stranger.id, { subjectId: rohit.id, ...harassment }, NOW)).toMatchObject({
      ok: false,
      error: "no_contact",
    });
    // An id that belongs to nobody gets the same answer, so the form cannot be used to test ids.
    expect(await reportMember(db, stranger.id, { subjectId: randomUUID(), ...harassment }, NOW)).toMatchObject({
      ok: false,
      error: "no_contact",
    });
    expect(await db.select().from(reports)).toHaveLength(0);
    expect((await memberRow(db, rohit.id)).hiddenPendingReview).toBe(false);
  });

  it("refuses to attach an introduction that is not between the two of them", async () => {
    const { db, ananya, rohit, question } = await introduced();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const imrans = await makeIntroduction(db, await makeAnswer(db, question.id, imran.id), ananya.id);

    const result = await reportMember(
      db,
      ananya.id,
      { subjectId: rohit.id, introductionId: imrans.id, ...harassment },
      NOW,
    );
    expect(result).toMatchObject({ ok: false, error: "not_your_introduction" });
    expect(await db.select().from(reports)).toHaveLength(0);
  });

  it("accepts a report in either direction once one has answered the other's question", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    await makeAnswer(db, (await makeQuestion(db, ananya.id)).id, rohit.id);

    expect((await reportMember(db, ananya.id, { subjectId: rohit.id, ...harassment }, NOW)).ok).toBe(true);
    expect((await reportMember(db, rohit.id, { subjectId: ananya.id, ...harassment }, NOW)).ok).toBe(true);
  });

  it("stores the report with a lasting reference to the person, dated by the app's clock", async () => {
    const { db, ananya, rohit, introduction } = await introduced();
    const later = addDays(NOW, 2);
    const result = await reportMember(
      db,
      ananya.id,
      { subjectId: rohit.id, introductionId: introduction.id, category: "harassment", details: "  He would not stop.  " },
      later,
    );

    expect(result.ok).toBe(true);
    const [stored] = await db.select().from(reports);
    expect(stored).toMatchObject({
      reporterId: ananya.id,
      subjectId: rohit.id,
      subjectRef: subjectRefFor(rohit.id),
      introductionId: introduction.id,
      category: "harassment",
      details: "He would not stop.",
      status: "open",
      action: null,
    });
    expect(stored.createdAt.getTime()).toBe(later.getTime());
    if (result.ok) expect(result).toEqual({ ok: true, reportId: stored.id, hiddenNow: false });
  });

  it("does not hide anyone for an ordinary complaint", async () => {
    const { db, ananya, rohit } = await introduced();
    await reportMember(db, ananya.id, { subjectId: rohit.id, ...harassment }, NOW);

    expect((await memberRow(db, rohit.id)).hiddenPendingReview).toBe(false);
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("full");
  });

  it.each(AUTO_HIDE_CATEGORIES)("hides the reported profile at once for a report of %s", async (category) => {
    const { db, ananya, rohit } = await introduced();
    const result = await reportMember(db, rohit.id, { subjectId: ananya.id, category, details: "" }, NOW);

    expect(result).toMatchObject({ ok: true, hiddenNow: true });
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(true);
    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("none");
    // The reporter is not hidden.
    expect((await memberRow(db, rohit.id)).hiddenPendingReview).toBe(false);
  });

  it("hides on one reporter's word only once: a second serious report by the same person is filed but hides nothing", async () => {
    const { db, ananya, rohit } = await introduced();
    const founder = await makeFounder(db);
    const first = await reportMember(db, rohit.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, NOW);
    if (!first.ok) throw new Error("the report should have been accepted");
    await resolveReport(db, founder.id, first.reportId, "dismissed", addHours(NOW, 1));

    const again = await reportMember(
      db,
      rohit.id,
      { subjectId: ananya.id, category: "fake_or_impersonation", details: "" },
      addHours(NOW, 2),
    );

    expect(again).toMatchObject({ ok: true, hiddenNow: false });
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(false);
    expect(await db.select().from(reports)).toHaveLength(2);
  });

  it("counts towards that once only a report that hid her: an ordinary complaint first leaves a serious one free to hide", async () => {
    const { db, ananya, rohit } = await introduced();
    expect(await reportMember(db, rohit.id, { subjectId: ananya.id, ...harassment }, NOW)).toMatchObject({ hiddenNow: false });

    const serious = await reportMember(db, rohit.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, addHours(NOW, 1));

    expect(serious).toMatchObject({ ok: true, hiddenNow: true });
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(true);
  });

  it("does not count a serious report that hid nothing because its reporter was paused at the time", async () => {
    const { db, ananya, rohit } = await introduced();
    await db.update(members).set({ status: "paused" }).where(eq(members.userId, rohit.id));
    const whilePaused = await reportMember(db, rohit.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, NOW);
    expect(whilePaused).toMatchObject({ ok: true, hiddenNow: false });
    await db.update(members).set({ status: "active" }).where(eq(members.userId, rohit.id));

    const back = await reportMember(db, rohit.id, { subjectId: ananya.id, category: "fake_or_impersonation", details: "" }, addHours(NOW, 1));

    expect(back).toMatchObject({ ok: true, hiddenNow: true });
  });

  it.each([
    ["paused", { status: "paused" as const }],
    ["suspended", { status: "suspended" as const }],
    ["hidden for review", { hiddenPendingReview: true }],
  ])("hides nothing on the word of a reporter who is %s, though the report is filed", async (_, standing) => {
    const { db, ananya, rohit } = await introduced();
    await db.update(members).set(standing).where(eq(members.userId, rohit.id));

    const result = await reportMember(db, rohit.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, NOW);

    expect(result).toMatchObject({ ok: true, hiddenNow: false });
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(false);
  });

  it("dates the hide, so an offer she made in that time costs its answerer no lockout", async () => {
    const { db, ananya, rohit } = await introduced();
    await reportMember(db, rohit.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, NOW);
    expect((await memberRow(db, ananya.id)).lastOutOfViewAt).toEqual(NOW);
  });

  it("dates a hide only when it takes her out of view: another member's report that hides her again keeps the first date", async () => {
    const { db, ananya, rohit, question } = await introduced();
    const imran = await makeAnswerer(db, { name: "Imran" });
    await makeAnswer(db, question.id, imran.id);
    await reportMember(db, rohit.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, NOW);

    const again = await reportMember(db, imran.id, { subjectId: ananya.id, category: "fake_or_impersonation", details: "" }, addHours(NOW, 3));

    expect(again).toMatchObject({ ok: true, hiddenNow: true });
    expect((await memberRow(db, ananya.id)).lastOutOfViewAt).toEqual(NOW);
  });

  it("keeps the date she paused when a report hides her while she is paused", async () => {
    const { db, ananya, rohit } = await introduced();
    const paused = addHours(NOW, -5);
    await db.update(members).set({ status: "paused", lastOutOfViewAt: paused }).where(eq(members.userId, ananya.id));

    const result = await reportMember(db, rohit.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, NOW);

    expect(result).toMatchObject({ ok: true, hiddenNow: true });
    expect(await memberRow(db, ananya.id)).toMatchObject({ hiddenPendingReview: true, lastOutOfViewAt: paused });
  });

  it("refuses an id that is not shaped like one, in the words used for a stranger", async () => {
    const { db, ananya } = await introduced();
    expect(await reportMember(db, ananya.id, { subjectId: "not-an-id", ...harassment }, NOW)).toMatchObject({
      ok: false,
      error: "no_contact",
    });
  });

  it("records that a report was filed, for the founder's page", async () => {
    const { db, ananya, rohit } = await introduced();
    const result = await reportMember(db, ananya.id, { subjectId: rohit.id, category: "intimate_image", details: "" }, NOW);

    const [event] = await db.select().from(events).where(eq(events.type, "report_filed"));
    expect(event.userId).toBe(ananya.id);
    expect(event.at.getTime()).toBe(NOW.getTime());
    expect(event.meta).toEqual({
      reportId: result.ok ? result.reportId : null,
      category: "intimate_image",
      hiddenNow: true,
    });
  });
});

describe("blocking and reporting through an answer", () => {
  /** Ananya asked and Rohit answered. She has not introduced herself, so he must not learn who she is. */
  async function answered() {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const question = await makeQuestion(db, ananya.id);
    const answer = await makeAnswer(db, question.id, rohit.id);
    return { db, ananya, rohit, question, answer };
  }

  const rude = { category: "harassment", details: "  The follow-up was rude.  " };

  it("takes the writer's own answer back, and blocks nobody, while he has not been told who asked", async () => {
    const { db, ananya, rohit, answer } = await answered();
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("full");

    expect(await blockByAnswer(db, rohit.id, answer.id, NOW)).toEqual({
      ok: true,
      outcome: "taken_back",
      introductionsEnded: 0,
    });

    expect(await db.select().from(blocks)).toHaveLength(0);
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
  });

  it("blocks her, and ends an introduction still going between them, once she has introduced herself through that answer", async () => {
    const { db, ananya, rohit, answer, introduction } = await introduced("offered");

    expect(await blockByAnswer(db, rohit.id, answer.id, NOW)).toEqual({ ok: true, outcome: "blocked", introductionsEnded: 1 });
    expect(await introductionRow(db, introduction.id)).toMatchObject({ status: "closed", endedBy: rohit.id, endReason: "blocked" });
    const told = await noticesFor(db, ananya.id);
    expect(told).toHaveLength(1);
    expect(`${told[0].subject} ${told[0].body}`.toLowerCase()).not.toContain("block");
  });

  it("files a report about the person who asked, stored exactly as a report by id", async () => {
    const { db, ananya, rohit, answer } = await answered();
    const result = await reportByAnswer(db, rohit.id, answer.id, rude, NOW);

    const [stored] = await db.select().from(reports);
    expect(stored).toMatchObject({
      reporterId: rohit.id,
      subjectId: ananya.id,
      subjectRef: subjectRefFor(ananya.id),
      introductionId: null,
      category: "harassment",
      details: "The follow-up was rude.",
      status: "open",
    });
    expect(result).toEqual({ ok: true, reportId: stored.id, hiddenNow: false });
  });

  it("checks what was typed", async () => {
    const { db, rohit, answer } = await answered();

    expect(await reportByAnswer(db, rohit.id, answer.id, { category: "boring", details: "" }, NOW)).toMatchObject({
      ok: false,
      error: "unknown_category",
    });
    const tooLong = { category: "other", details: "x".repeat(REPORT_DETAILS_MAX_CHARS + 1) };
    expect(await reportByAnswer(db, rohit.id, answer.id, tooLong, NOW)).toMatchObject({ ok: false, error: "details_too_long" });
    expect(await db.select().from(reports)).toHaveLength(0);
  });

  it.each(AUTO_HIDE_CATEGORIES)(
    "never hides someone who has not introduced herself, even for %s: the report waits for a person",
    async (category) => {
      const { db, ananya, rohit, answer } = await answered();

      const filed = await reportByAnswer(db, rohit.id, answer.id, { category, details: "" }, NOW);

      expect(filed).toMatchObject({ ok: true, hiddenNow: false });
      const [stored] = await db.select().from(reports);
      expect(stored).toMatchObject({ subjectId: ananya.id, category, status: "open" });
      expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(false);
      // Nothing changed that he could watch for: she is still seen by those who may see her.
      expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("full");
    },
  );

  it("carries the introduction made through that answer, so that an upheld report returns his fee", async () => {
    const { db, rohit, answer, introduction } = await introduced("open");
    await paidBy(db, rohit.id, introduction.id);
    const founder = await makeFounder(db);

    expect(await reportByAnswer(db, rohit.id, answer.id, rude, NOW)).toMatchObject({ ok: true });
    const [stored] = await db.select().from(reports);
    expect(stored.introductionId).toBe(introduction.id);

    expect(await resolveReport(db, founder.id, stored.id, "suspended", addHours(NOW, 1))).toMatchObject({
      ok: true,
      refundedInr: INTRODUCTION_FEE_INR,
    });
    expect((await db.select().from(orders))[0].status).toBe("refunded");
  });

  it("takes the introduction only from his own answer, never from what the form says", async () => {
    const { db, ananya, rohit, answer } = await answered();
    // Whatever id a doctored form might carry is not even read.
    const doctored = { ...rude, introductionId: randomUUID() } as unknown as typeof rude;

    expect(await reportByAnswer(db, rohit.id, answer.id, doctored, NOW)).toMatchObject({ ok: true });
    const [stored] = await db.select().from(reports);
    expect(stored).toMatchObject({ subjectId: ananya.id, introductionId: null });
  });

  it("hides her at once for a serious category once she has introduced herself to him", async () => {
    const { db, ananya, rohit, answer } = await introduced("open");

    const serious = await reportByAnswer(db, rohit.id, answer.id, { category: "intimate_image", details: "" }, NOW);
    expect(serious).toMatchObject({ ok: true, hiddenNow: true });
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(true);
    expect((await memberRow(db, rohit.id)).hiddenPendingReview).toBe(false);
  });

  it("returns and records nothing that identifies the person who asked", async () => {
    const { db, ananya, rohit, answer } = await answered();
    const reported = await reportByAnswer(db, rohit.id, answer.id, rude, NOW);
    const blocked = await blockByAnswer(db, rohit.id, answer.id, NOW);

    for (const result of [reported, blocked]) {
      expect(JSON.stringify(result)).not.toContain(ananya.id);
      expect(JSON.stringify(result)).not.toContain("Ananya");
    }
    const [filed] = await db.select().from(events).where(eq(events.type, "report_filed"));
    expect(filed.userId).toBe(rohit.id);
    expect(JSON.stringify(filed.meta)).not.toContain(ananya.id);
    // Nothing reaches him either: no notice names her or tells him anything.
    expect(await noticesFor(db, rohit.id)).toHaveLength(0);
  });

  it("refuses someone else's answer exactly as it refuses an answer that does not exist", async () => {
    const { db, ananya, answer } = await answered();
    const imran = await makeAnswerer(db, { name: "Imran" });

    const block = {
      stranger: await blockByAnswer(db, imran.id, answer.id, NOW),
      // The asker herself did not write the answer either; she blocks by id, never through his answer.
      asker: await blockByAnswer(db, ananya.id, answer.id, NOW),
      nowhere: await blockByAnswer(db, imran.id, randomUUID(), NOW),
      malformed: await blockByAnswer(db, imran.id, "not-an-id", NOW),
    };
    expect(block.nowhere).toMatchObject({ ok: false, error: "not_found" });
    expect(block.stranger).toEqual(block.nowhere);
    expect(block.asker).toEqual(block.nowhere);
    expect(block.malformed).toEqual(block.nowhere);

    const report = {
      stranger: await reportByAnswer(db, imran.id, answer.id, rude, NOW),
      nowhere: await reportByAnswer(db, imran.id, randomUUID(), rude, NOW),
      malformed: await reportByAnswer(db, imran.id, "not-an-id", rude, NOW),
    };
    expect(report.nowhere).toMatchObject({ ok: false, error: "not_found" });
    expect(report.stranger).toEqual(report.nowhere);
    expect(report.malformed).toEqual(report.nowhere);

    expect(await db.select().from(blocks)).toHaveLength(0);
    expect(await db.select().from(reports)).toHaveLength(0);
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(false);
  });

  /** When she introduced herself through his answer, a day before he reports; when he replied; when it ended. */
  const OFFERED = addDays(NOW, -1);
  const REPLIED = addHours(OFFERED, 2);
  const ENDED = addHours(OFFERED, 5);

  type IntroductionRow = Partial<typeof introductions.$inferInsert>;
  type RowFor = (ids: { ananya: string; rohit: string }) => IntroductionRow;

  /** Ananya asked, Rohit answered, and she introduced herself through that answer; the introduction then stands as the server would have written it. */
  async function introducedThrough(rowFor: RowFor) {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const question = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -6) });
    const row = rowFor({ ananya: ananya.id, rohit: rohit.id });
    const offered = row.createdAt ?? OFFERED;
    const answer = await makeAnswer(db, question.id, rohit.id, {
      createdAt: addDays(NOW, -6),
      readAt: offered,
      decision: "introduce",
      decidedAt: offered,
    });
    const introduction = await makeIntroduction(db, answer, ananya.id, { ...row, createdAt: offered });
    return { db, ananya, rohit, answer, introduction };
  }

  const NAMED_TO_HIM: [string, RowFor][] = [
    ["while it still waits for his reply", () => ({ status: "offered" })],
    ["while they talk after his yes", () => ({ status: "open", respondedAt: REPLIED, feeBasis: "paid" })],
    ["after he stepped back", ({ rohit }) => ({ status: "declined", respondedAt: REPLIED, endedAt: REPLIED, endedBy: rohit })],
    [
      "after she withdrew it following his yes",
      ({ ananya }) => ({ status: "withdrawn", respondedAt: REPLIED, feeBasis: "paid", endedAt: ENDED, endedBy: ananya }),
    ],
    [
      "after it was closed following his yes",
      ({ rohit }) => ({ status: "closed", respondedAt: REPLIED, feeBasis: "paid", endedAt: ENDED, endedBy: rohit }),
    ],
  ];

  it.each(NAMED_TO_HIM)(
    "hides her at once for a serious category through the answer she introduced herself through, %s: his screens name her",
    async (_, rowFor) => {
      const { db, ananya, rohit, answer, introduction } = await introducedThrough(rowFor);

      // His own screens show him who she is, so hiding her tells him nothing new.
      const serious = await reportByAnswer(db, rohit.id, answer.id, { category: "fake_or_impersonation", details: "" }, NOW);
      expect(serious).toMatchObject({ ok: true, hiddenNow: true });
      expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(true);
      const [stored] = await db.select().from(reports);
      expect(stored.introductionId).toBe(introduction.id);
    },
  );

  const NAMELESS_TO_HIM: [string, RowFor][] = [
    ["she withdrew before he replied", ({ ananya }) => ({ status: "withdrawn", endedAt: ENDED, endedBy: ananya })],
    [
      "lapsed without his reply",
      () => ({ status: "lapsed", createdAt: addDays(NOW, -4), endedAt: addHours(addDays(NOW, -4), RESPONSE_WINDOW_HOURS) }),
    ],
    [
      "ran past his time to reply, before the lapse was written down",
      () => ({ status: "offered", createdAt: addHours(NOW, -RESPONSE_WINDOW_HOURS - 1) }),
    ],
    ["was closed by a block before he replied", ({ rohit }) => ({ status: "closed", endedAt: ENDED, endedBy: rohit, endReason: "blocked" })],
  ];

  it.each(NAMELESS_TO_HIM)(
    "files a serious report for review and hides nobody through an answer whose introduction %s: his screens keep her nameless",
    async (_, rowFor) => {
      const { db, ananya, rohit, answer, introduction } = await introducedThrough(rowFor);

      const serious = await reportByAnswer(db, rohit.id, answer.id, { category: "intimate_image", details: "" }, NOW);

      expect(serious).toMatchObject({ ok: true, hiddenNow: false });
      expect(await memberRow(db, ananya.id)).toMatchObject({ hiddenPendingReview: false, lastOutOfViewAt: null });
      // Still about that introduction, for the person who reviews it and for any fee an upheld report returns.
      const [stored] = await db.select().from(reports);
      expect(stored).toMatchObject({ subjectId: ananya.id, introductionId: introduction.id, status: "open" });
    },
  );
});

/**
 * Imran knows Meera by name: she introduced herself through his answer to her
 * first question. He also answered a second question whose asker he has not
 * been told. These tests build the world twice, once where that question is
 * Meera's and once where it is a stranger's, and check that nothing a report
 * gives back, says or stores, and nothing he can observe afterwards, differs.
 */
describe("a report through an answer tells its writer nothing about who asked", () => {
  const LATER = addHours(NOW, 1);

  /** All the members' hide marks, in an order that is the same in both worlds. */
  async function hideMarks(world: World) {
    return world.db
      .select({ userId: members.userId, hidden: members.hiddenPendingReview, outOfViewSince: members.lastOutOfViewAt })
      .from(members)
      .orderBy(members.memberCode);
  }

  /**
   * What a report gave back and said, and what was stored about hiding anyone,
   * ready to compare across worlds. The reports themselves are included apart
   * from whom they are about: the introduction each one carries decides
   * whether an upheld report returns a fee, which he would see.
   */
  async function filed(world: World, result: Awaited<ReturnType<typeof reportByAnswer>>) {
    const marks = await hideMarks(world);
    const logged = await world.db
      .select({ userId: events.userId, meta: events.meta })
      .from(events)
      .where(eq(events.type, "report_filed"))
      .orderBy(events.id);
    const stored = await world.db
      .select({ id: reports.id, introductionId: reports.introductionId, category: reports.category, status: reports.status })
      .from(reports)
      .orderBy(reports.createdAt);
    const sentence = result.ok ? reportFiledSentence(result.hiddenNow) : result.message;
    return {
      hiddenNow: result.ok && result.hiddenNow,
      anyoneHidden: marks.some((mark) => mark.hidden || mark.outOfViewSince !== null),
      sentence,
      everything: normalise(world, { result, sentence, marks, logged, stored }),
    };
  }

  /** He reports through his answer to the second question, whose asker he does not know. */
  function reportThroughQ2(world: World, category: string, at = LATER) {
    return reportByAnswer(world.db, world.imran.id, world.answer2.id, { category, details: "" }, at);
  }

  // What he sees is compared whole in every test below: his Seen-by list (a
  // line that does not name its viewer stays whatever becomes of her, so
  // hiding Meera cannot end the line for the second question only where it
  // was hers), his data export (it names the other person of an introduction
  // only where his list of introductions does), and the menu on Meera's
  // profile page (it names only an introduction that still names her).

  it("starts from two worlds that look the same to him", async () => {
    const [hers, strangers] = await twoWorlds();
    expect(await whatImranSees(hers, NOW)).toEqual(await whatImranSees(strangers, NOW));
  });

  it.each(["withdrawn", "lapsed"] as const)(
    "hides nobody and says the plain sentence when the asker of the second question introduced herself through his answer to it and it %s before he replied",
    async (ended) => {
      // Reported from that introduction's own page, whose menu names his answer to the second question.
      const [hers, strangers] = await inBothWorlds({ introduction2: ended }, async (world) => ({
        report: await filed(world, await reportThroughQ2(world, "intimate_image")),
        sees: await whatImranSees(world, LATER),
      }));

      expect(hers).toEqual(strangers);
      expect(hers.report).toMatchObject({ hiddenNow: false, anyoneHidden: false, sentence: reportFiledSentence(false) });
    },
  );

  it.each(INTRODUCTION_STATUSES)(
    "hides nobody and says the plain sentence for the most serious kind, when he and she have an introduction through another answer that is %s",
    async (status) => {
      const [hers, strangers] = await inBothWorlds({ introduction: status }, async (world) => ({
        report: await filed(world, await reportThroughQ2(world, "intimate_image")),
        sees: await whatImranSees(world, LATER),
      }));

      expect(hers).toEqual(strangers);
      expect(hers.report).toMatchObject({ hiddenNow: false, anyoneHidden: false, sentence: reportFiledSentence(false) });
    },
  );

  it.each(REPORT_CATEGORIES)("files a report of %s for review, hiding nobody, in both worlds alike", async (category) => {
    const [hers, strangers] = await inBothWorlds({}, async (world) => filed(world, await reportThroughQ2(world, category)));

    expect(hers).toEqual(strangers);
    expect(hers).toMatchObject({ hiddenNow: false, anyoneHidden: false, sentence: reportFiledSentence(false) });
  });

  it.each(["harassment", "intimate_image"])(
    "never uses up the one hide on his word: after a report of %s through that answer, a serious report from their conversation hides her in both worlds",
    async (first) => {
      const [hers, strangers] = await inBothWorlds({}, async (world) => {
        await reportThroughQ2(world, first);
        // The menu on their conversation names his answer to her first question.
        const later = await reportByAnswer(
          world.db,
          world.imran.id,
          world.answer1.id,
          { category: "fake_or_impersonation", details: "" },
          addHours(LATER, 1),
        );
        return { report: await filed(world, later), sees: await whatImranSees(world, addHours(LATER, 1)) };
      });

      expect(hers).toEqual(strangers);
      expect(hers.report).toMatchObject({ hiddenNow: true, sentence: reportFiledSentence(true) });
    },
  );

  it("never uses up the one hide on his word for a report about her by name either", async () => {
    const [hers, strangers] = await inBothWorlds({}, async (world) => {
      await reportThroughQ2(world, "intimate_image");
      const later = await reportMember(
        world.db,
        world.imran.id,
        { subjectId: world.meera.id, introductionId: world.introduction.id, category: "intimate_image", details: "" },
        addHours(LATER, 1),
      );
      return { report: await filed(world, later), sees: await whatImranSees(world, addHours(LATER, 1)) };
    });

    expect(hers).toEqual(strangers);
    expect(hers.report).toMatchObject({ hiddenNow: true, sentence: reportFiledSentence(true) });
  });

  /** Kabir also answered Meera's first question, so he may report her. Present in both worlds. */
  async function addKabir(world: World) {
    const kabir = await makeAnswerer(world.db, { name: "Kabir", email: "kabir@example.com", memberCode: "T-KABIR" });
    const answer = await makeAnswer(world.db, world.q1.id, kabir.id, { createdAt: addHours(world.q1.openedAt, 5) });
    nameRow(world, kabir.id, "kabir");
    nameRow(world, answer.id, "kabirs-answer");
    return kabir;
  }

  it("never hides her later: deciding someone else's report about her leaves her shown in both worlds", async () => {
    const [hers, strangers] = await inBothWorlds({}, async (world) => {
      const kabir = await addKabir(world);
      const founder = await makeFounder(world.db);
      await reportThroughQ2(world, "intimate_image");
      const kabirs = await reportMember(world.db, kabir.id, { subjectId: world.meera.id, category: "harassment", details: "" }, addHours(LATER, 1));
      if (!kabirs.ok) throw new Error("Kabir's report should have been accepted");

      await resolveReport(world.db, founder.id, kabirs.reportId, "dismissed", addHours(LATER, 2));
      return { marks: normalise(world, await hideMarks(world)), sees: await whatImranSees(world, addHours(LATER, 2)) };
    });

    expect(hers).toEqual(strangers);
    expect(JSON.stringify(hers.marks)).not.toContain('"hidden":true');
  });

  it("never keeps her hidden: when the report that hid her is decided, she is shown again in both worlds", async () => {
    const [hers, strangers] = await inBothWorlds({}, async (world) => {
      const kabir = await addKabir(world);
      const founder = await makeFounder(world.db);
      await reportThroughQ2(world, "intimate_image");
      const kabirs = await reportMember(
        world.db,
        kabir.id,
        { subjectId: world.meera.id, category: "fake_or_impersonation", details: "" },
        addHours(LATER, 1),
      );
      if (!kabirs.ok || !kabirs.hiddenNow) throw new Error("Kabir's report should have hidden her");

      await resolveReport(world.db, founder.id, kabirs.reportId, "dismissed", addHours(LATER, 2));
      return { marks: normalise(world, await hideMarks(world)), sees: await whatImranSees(world, addHours(LATER, 2)) };
    });

    expect(hers).toEqual(strangers);
    expect(JSON.stringify(hers.marks)).not.toContain('"hidden":true');
  });
});

describe("the founder's queue", () => {
  it("is closed to everyone but a founder", async () => {
    const { db, ananya } = await introduced();
    expect(await listReports(db, ananya.id, NOW)).toMatchObject({ ok: false, error: "not_allowed" });
    expect(await listReports(db, randomUUID(), NOW)).toMatchObject({ ok: false, error: "not_allowed" });
  });

  it("lists reports newest first, each with the time by which it must be dealt with", async () => {
    const { db, ananya, rohit } = await introduced();
    const founder = await makeFounder(db);
    await reportMember(db, ananya.id, { subjectId: rohit.id, category: "harassment", details: "Rude." }, NOW);
    const second = addHours(NOW, 1);
    await reportMember(db, rohit.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, second);

    const result = await listReports(db, founder.id, addHours(NOW, 2));
    if (!result.ok) throw new Error("the founder should be allowed");
    expect(result.reports).toHaveLength(2);

    expect(result.reports[0]).toMatchObject({
      category: "intimate_image",
      categoryLabel: REPORT_CATEGORY_LABELS.intimate_image,
      status: "open",
      action: null,
      overdue: false,
      subjectId: ananya.id,
      subjectName: "Ananya",
      subjectHidden: true,
      reporterName: "Rohit",
    });
    expect(result.reports[0].dueBy.getTime()).toBe(addHours(second, TAKEDOWN_HOURS).getTime());

    expect(result.reports[1]).toMatchObject({
      category: "harassment",
      categoryLabel: REPORT_CATEGORY_LABELS.harassment,
      details: "Rude.",
      overdue: false,
      subjectId: rohit.id,
      subjectName: "Rohit",
      subjectHidden: false,
      reporterName: "Ananya",
    });
    expect(result.reports[1].createdAt.getTime()).toBe(NOW.getTime());
    expect(result.reports[1].dueBy.getTime()).toBe(addDays(NOW, GRIEVANCE_DAYS).getTime());
  });

  it("marks a report overdue once its time has passed, unless it has been decided", async () => {
    const { db, ananya, rohit } = await introduced();
    const founder = await makeFounder(db);
    const urgent = await reportMember(db, ananya.id, { subjectId: rohit.id, category: "fake_or_impersonation", details: "" }, NOW);
    await reportMember(db, ananya.id, { subjectId: rohit.id, category: "asked_for_money", details: "" }, NOW);

    const justLate = addHours(NOW, TAKEDOWN_HOURS + 1);
    const soon = await listReports(db, founder.id, justLate);
    if (!soon.ok || !urgent.ok) throw new Error("setup failed");
    const overdueBy = (list: typeof soon.reports) => Object.fromEntries(list.map((line) => [line.category, line.overdue]));
    expect(overdueBy(soon.reports)).toEqual({ fake_or_impersonation: true, asked_for_money: false });

    const muchLater = await listReports(db, founder.id, addDays(NOW, GRIEVANCE_DAYS + 1));
    if (!muchLater.ok) throw new Error("setup failed");
    expect(overdueBy(muchLater.reports)).toEqual({ fake_or_impersonation: true, asked_for_money: true });

    await resolveReport(db, founder.id, urgent.reportId, "dismissed", justLate);
    const afterwards = await listReports(db, founder.id, addDays(NOW, GRIEVANCE_DAYS + 1));
    if (!afterwards.ok) throw new Error("setup failed");
    expect(overdueBy(afterwards.reports)).toEqual({ fake_or_impersonation: false, asked_for_money: true });
  });

  it("still shows a report after the reported member has deleted their account, without a name", async () => {
    const { db, ananya, rohit } = await introduced();
    const founder = await makeFounder(db);
    await reportMember(db, ananya.id, { subjectId: rohit.id, category: "harassment", details: "" }, NOW);
    await db.delete(users).where(eq(users.id, rohit.id));

    const result = await listReports(db, founder.id, NOW);
    if (!result.ok) throw new Error("the founder should be allowed");
    expect(result.reports).toHaveLength(1);
    expect(result.reports[0]).toMatchObject({ subjectId: null, subjectName: null, subjectHidden: false, reporterName: "Ananya" });
  });
});

describe("deciding on a report", () => {
  /** Rohit reports Ananya for a fake profile, which hides her at once. */
  async function reported(category = "fake_or_impersonation") {
    const world = await introduced();
    const founder = await makeFounder(world.db);
    const filed = await reportMember(
      world.db,
      world.rohit.id,
      { subjectId: world.ananya.id, introductionId: world.introduction.id, category, details: "" },
      NOW,
    );
    if (!filed.ok) throw new Error("the report should have been accepted");
    return { ...world, founder, reportId: filed.reportId };
  }

  const LATER = addHours(NOW, 1);

  it("is closed to everyone but a founder", async () => {
    const { db, rohit, ananya, reportId } = await reported();

    expect(await resolveReport(db, rohit.id, reportId, "suspended", LATER)).toMatchObject({ ok: false, error: "not_allowed" });
    const [report] = await db.select().from(reports);
    expect(report.status).toBe("open");
    expect((await memberRow(db, ananya.id)).status).toBe("active");
  });

  it("refuses an action that does not exist", async () => {
    const { db, founder, reportId } = await reported();
    expect(await resolveReport(db, founder.id, reportId, "banished", LATER)).toMatchObject({ ok: false, error: "unknown_action" });
  });

  it("refuses a report that does not exist", async () => {
    const { db, founder } = await reported();
    expect(await resolveReport(db, founder.id, randomUUID(), "dismissed", LATER)).toMatchObject({ ok: false, error: "not_found" });
  });

  it("refuses to decide the same report twice", async () => {
    const { db, founder, ananya, reportId } = await reported();
    await resolveReport(db, founder.id, reportId, "dismissed", LATER);

    const again = await resolveReport(db, founder.id, reportId, "suspended", addHours(LATER, 1));
    expect(again).toMatchObject({ ok: false, error: "already_resolved" });
    expect((await memberRow(db, ananya.id)).status).toBe("active");
    const [report] = await db.select().from(reports);
    expect(report.action).toBe("dismissed");
  });

  it("marks the report resolved, with the action and the time", async () => {
    const { db, founder, reportId } = await reported();
    const result = await resolveReport(db, founder.id, reportId, "dismissed", LATER);

    expect(result).toEqual({ ok: true, reportId, action: "dismissed", refundedInr: 0 });
    const [report] = await db.select().from(reports);
    expect(report).toMatchObject({ status: "resolved", action: "dismissed" });
    expect(report.resolvedAt?.getTime()).toBe(LATER.getTime());
    expect(report.acknowledgedAt?.getTime()).toBe(LATER.getTime());
  });

  it("keeps the time a report was first acknowledged", async () => {
    const { db, founder, reportId } = await reported();
    const acknowledged = addHours(NOW, 0.5);
    await db.update(reports).set({ status: "acknowledged", acknowledgedAt: acknowledged }).where(eq(reports.id, reportId));

    await resolveReport(db, founder.id, reportId, "warned", LATER);
    const [report] = await db.select().from(reports);
    expect(report.acknowledgedAt?.getTime()).toBe(acknowledged.getTime());
    expect(report.resolvedAt?.getTime()).toBe(LATER.getTime());
  });

  it("dismissed: shows the profile again and says nothing to the person reported", async () => {
    const { db, founder, ananya, rohit, reportId, introduction } = await reported();
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(true);

    await resolveReport(db, founder.id, reportId, "dismissed", LATER);

    expect(await memberRow(db, ananya.id)).toMatchObject({ hiddenPendingReview: false, status: "active" });
    expect(await profileAccess(db, rohit.id, ananya.id, LATER)).toBe("full");
    expect((await introductionRow(db, introduction.id)).status).toBe("open");
    expect(await noticesFor(db, ananya.id)).toHaveLength(0);
  });

  it("warned: shows the profile again and reminds the person reported of the rules", async () => {
    const { db, founder, ananya, reportId, introduction } = await reported();
    await resolveReport(db, founder.id, reportId, "warned", LATER);

    expect(await memberRow(db, ananya.id)).toMatchObject({ hiddenPendingReview: false, status: "active" });
    expect((await introductionRow(db, introduction.id)).status).toBe("open");
    const told = await noticesFor(db, ananya.id);
    expect(told).toHaveLength(1);
    expect(told[0].body).toContain("rules");
    expect(told[0].link).toBe("/legal/rules");
    expect(told[0].createdAt.getTime()).toBe(LATER.getTime());
    // She is not told who complained.
    expect(`${told[0].subject} ${told[0].body}`).not.toContain("Rohit");
  });

  it("suspended: removes the member, ends every introduction of theirs and refunds the one reported", async () => {
    const { db, founder, ananya, rohit, question, reportId, introduction } = await reported("asked_for_money");
    // Rohit had paid for this introduction. Ananya also has one waiting with Imran, and an old one with Kabir.
    await paidBy(db, rohit.id, introduction.id);
    const imran = await makeAnswerer(db, { name: "Imran" });
    const waiting = await makeIntroduction(db, await makeAnswer(db, question.id, imran.id), ananya.id, { status: "offered" });
    const kabir = await makeAnswerer(db, { name: "Kabir" });
    const old = await makeIntroduction(db, await makeAnswer(db, question.id, kabir.id), ananya.id, { status: "declined" });
    // An introduction between two other people is none of this report's business.
    const meera = await makeAsker(db, { name: "Meera" });
    const elsewhere = await makeIntroduction(
      db,
      await makeAnswer(db, (await makeQuestion(db, meera.id)).id, imran.id),
      meera.id,
      { status: "open" },
    );

    const result = await resolveReport(db, founder.id, reportId, "suspended", LATER);
    expect(result).toEqual({ ok: true, reportId, action: "suspended", refundedInr: INTRODUCTION_FEE_INR });

    expect((await memberRow(db, ananya.id)).status).toBe("suspended");
    expect(await profileAccess(db, rohit.id, ananya.id, LATER)).toBe("none");
    for (const id of [introduction.id, waiting.id]) {
      const row = await introductionRow(db, id);
      expect(row).toMatchObject({ status: "closed", endedBy: null, endReason: "member_suspended" });
      expect(row.endedAt?.getTime()).toBe(LATER.getTime());
    }
    expect((await introductionRow(db, old.id)).status).toBe("declined");
    expect((await introductionRow(db, elsewhere.id)).status).toBe("open");

    const [order] = await db.select().from(orders);
    expect(order.status).toBe("refunded");
    expect(order.refundedAt?.getTime()).toBe(LATER.getTime());

    // She is told, and pointed to the Grievance Officer. Imran learns only that an introduction ended.
    const toldHer = await noticesFor(db, ananya.id);
    expect(toldHer).toHaveLength(1);
    expect(toldHer[0].link).toBe("/legal/grievance");
    const toldImran = await noticesFor(db, imran.id);
    expect(toldImran).toHaveLength(1);
    expect(`${toldImran[0].subject} ${toldImran[0].body}`.toLowerCase()).not.toMatch(/suspend|report|complain/);
    expect(await noticesFor(db, kabir.id)).toHaveLength(0);
  });

  it("suspended: dates the moment she went out of view when she was still in view", async () => {
    const { db, founder, ananya, reportId } = await reported("harassment");
    expect((await memberRow(db, ananya.id)).lastOutOfViewAt).toBeNull();

    await resolveReport(db, founder.id, reportId, "suspended", LATER);

    expect(await memberRow(db, ananya.id)).toMatchObject({ status: "suspended", lastOutOfViewAt: LATER });
  });

  it("suspended: keeps the date she was hidden when a report had already taken her out of view", async () => {
    const { db, founder, ananya, reportId } = await reported();

    await resolveReport(db, founder.id, reportId, "suspended", LATER);

    expect(await memberRow(db, ananya.id)).toMatchObject({ status: "suspended", lastOutOfViewAt: NOW });
  });

  it("suspended: returns the fee of every conversation it ends with someone who paid to talk to her, named or not", async () => {
    const { db, ananya, rohit, introduction } = await introduced();
    const founder = await makeFounder(db);
    await paidBy(db, rohit.id, introduction.id);
    // The report names no introduction: the suspension still ends this one, which he paid for.
    const filed = await reportMember(db, rohit.id, { subjectId: ananya.id, category: "harassment", details: "" }, NOW);
    if (!filed.ok) throw new Error("the report should have been accepted");

    expect(await resolveReport(db, founder.id, filed.reportId, "suspended", LATER)).toMatchObject({
      ok: true,
      refundedInr: INTRODUCTION_FEE_INR,
    });
    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ status: "refunded", refundReason: REFUND_REASONS.endedEarly });
    // The words say nothing about why it ended.
    expect(order.refundReason?.toLowerCase()).not.toMatch(/suspend|report|review|block/);
  });

  it("dismissed: refunds nothing", async () => {
    const { db, founder, rohit, reportId, introduction } = await reported();
    await paidBy(db, rohit.id, introduction.id);

    expect(await resolveReport(db, founder.id, reportId, "dismissed", LATER)).toMatchObject({ ok: true, refundedInr: 0 });
    const [order] = await db.select().from(orders);
    expect(order.status).toBe("paid");
  });

  it("warned: upholds the report, so the fee he paid for the introduction it names goes back, and they may go on talking", async () => {
    const { db, founder, rohit, reportId, introduction } = await reported();
    await paidBy(db, rohit.id, introduction.id);

    expect(await resolveReport(db, founder.id, reportId, "warned", LATER)).toMatchObject({
      ok: true,
      refundedInr: INTRODUCTION_FEE_INR,
    });
    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ status: "refunded", refundReason: REFUND_REASONS.reportUpheld });
    expect(order.refundedAt?.getTime()).toBe(LATER.getTime());
    expect((await introductionRow(db, introduction.id)).status).toBe("open");
  });

  it.each(["warned", "suspended"] as const)("%s: never returns a fee to the member reported because of the report, though he paid", async (action) => {
    const { db, ananya, rohit, introduction } = await introduced();
    const founder = await makeFounder(db);
    await paidBy(db, rohit.id, introduction.id);
    // She reports him, about the introduction he paid for.
    const filed = await reportMember(
      db,
      ananya.id,
      { subjectId: rohit.id, introductionId: introduction.id, category: "asked_for_money", details: "" },
      NOW,
    );
    if (!filed.ok) throw new Error("the report should have been accepted");

    expect(await resolveReport(db, founder.id, filed.reportId, action, LATER)).toMatchObject({ ok: true, refundedInr: 0 });
    expect((await db.select().from(orders))[0].status).toBe("paid");
  });

  /**
   * Rohit said yes to Ananya at NOW and paid. Her opening line came before his
   * yes; `herReplyAt` adds a word from her after it. An hour after his yes she
   * reported him in that introduction.
   */
  async function sheReportedHimAfterHisPaidYes(herReplyAt?: Date) {
    const { db, ananya, rohit, introduction } = await introduced();
    const founder = await makeFounder(db);
    await db.update(introductions).set({ feeBasis: "paid", respondedAt: NOW }).where(eq(introductions.id, introduction.id));
    await paidBy(db, rohit.id, introduction.id);
    await db.insert(messages).values({ introductionId: introduction.id, senderId: ananya.id, body: "I liked your answer.", createdAt: addHours(NOW, -5) });
    if (herReplyAt) {
      await db.insert(messages).values({ introductionId: introduction.id, senderId: ananya.id, body: "Hello.", createdAt: herReplyAt });
    }
    const filed = await reportMember(
      db,
      ananya.id,
      { subjectId: rohit.id, introductionId: introduction.id, category: "harassment", details: "" },
      addHours(NOW, 1),
    );
    if (!filed.ok) throw new Error("the report should have been accepted");
    return { db, founder, rohit, reportId: filed.reportId };
  }

  it(`suspended: still pays him at once, and once only, a refund her silence had earned him ${REFUND_IF_SILENT_DAYS} days after his yes`, async () => {
    const { db, founder, rohit, reportId } = await sheReportedHimAfterHisPaidYes();
    const due = addDays(NOW, REFUND_IF_SILENT_DAYS);

    expect(await resolveReport(db, founder.id, reportId, "suspended", due)).toEqual({
      ok: true,
      reportId,
      action: "suspended",
      refundedInr: INTRODUCTION_FEE_INR,
    });

    // The same refund, for the same reason, that the job would have paid had it run before the decision.
    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ status: "refunded", refundReason: REFUND_REASONS.silentForDays });
    expect(order.refundedAt?.getTime()).toBe(due.getTime());
    expect(await settleRefunds(db, addDays(due, 1))).toBe(0);
    const refunds = (await noticesFor(db, rohit.id)).filter((notice) => notice.subject.includes("refunded"));
    expect(refunds).toHaveLength(1);
  });

  it("suspended: returns him nothing a day before those days are up, or after she wrote since his yes, and the job finds nothing later", async () => {
    const cases = [
      { why: "a day early", herReplyAt: undefined, decideAt: addDays(NOW, REFUND_IF_SILENT_DAYS - 1) },
      { why: "she wrote", herReplyAt: addDays(NOW, 1), decideAt: addDays(NOW, REFUND_IF_SILENT_DAYS) },
    ];
    for (const { why, herReplyAt, decideAt } of cases) {
      const { db, founder, reportId } = await sheReportedHimAfterHisPaidYes(herReplyAt);

      expect(await resolveReport(db, founder.id, reportId, "suspended", decideAt), why).toMatchObject({ ok: true, refundedInr: 0 });

      expect((await db.select().from(orders))[0], why).toMatchObject({ status: "paid", refundedAt: null });
      expect(await settleRefunds(db, addDays(decideAt, 30)), why).toBe(0);
      expect((await db.select().from(orders))[0].status, why).toBe("paid");
    }
  });

  it("suspended after the member deleted the account: notes the suspension on what the account left behind", async () => {
    const { db, founder, ananya, reportId } = await reported();
    await db.insert(tombstones).values({ candidateId: "1234567", subjectRef: subjectRefFor(ananya.id), deletedAt: NOW });
    await db.delete(users).where(eq(users.id, ananya.id));

    expect((await resolveReport(db, founder.id, reportId, "suspended", LATER)).ok).toBe(true);
    const [left] = await db.select().from(tombstones);
    expect(left.suspendedAt?.getTime()).toBe(LATER.getTime());
  });

  it("keeps a profile hidden while another serious report about the same person is still waiting", async () => {
    const { db, founder, ananya, question, reportId } = await reported();
    const imran = await makeAnswerer(db, { name: "Imran" });
    await makeAnswer(db, question.id, imran.id);
    const second = await reportMember(db, imran.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, NOW);
    if (!second.ok) throw new Error("the report should have been accepted");

    await resolveReport(db, founder.id, reportId, "dismissed", LATER);
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(true);

    await resolveReport(db, founder.id, second.reportId, "dismissed", LATER);
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(false);
  });

  it("does not keep a profile hidden for a waiting report that never hid it, such as the same reporter's second", async () => {
    const { db, founder, ananya, rohit, reportId } = await reported();
    const second = await reportMember(db, rohit.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, addHours(NOW, 0.5));
    expect(second).toMatchObject({ ok: true, hiddenNow: false });

    await resolveReport(db, founder.id, reportId, "dismissed", LATER);

    // The second report still waits for a person, within its own clock, but it hides nothing on his word.
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(false);
    const [waiting] = await db.select().from(reports).where(eq(reports.status, "open"));
    expect(waiting.category).toBe("intimate_image");
  });

  it.each(["dismissed", "warned", "suspended"] as const)(
    "%s: tells the reporter that the report was reviewed, and not what was decided",
    async (action) => {
      const { db, founder, rohit, reportId } = await reported();
      await resolveReport(db, founder.id, reportId, action, LATER);

      const told = (await noticesFor(db, rohit.id)).filter((notice) => notice.subject === "Your report was reviewed");
      expect(told).toHaveLength(1);
      expect(told[0].createdAt.getTime()).toBe(LATER.getTime());
      expect(told[0].body.toLowerCase()).not.toMatch(/dismiss|warn|suspend/);
    },
  );

  it("can still close a report after the reported member has deleted their account", async () => {
    const { db, founder, ananya, reportId } = await reported();
    await db.delete(users).where(eq(users.id, ananya.id));

    expect(await resolveReport(db, founder.id, reportId, "suspended", LATER)).toMatchObject({ ok: true, refundedInr: 0 });
    const [report] = await db.select().from(reports);
    expect(report).toMatchObject({ status: "resolved", action: "suspended", subjectId: null, subjectRef: subjectRefFor(ananya.id) });
  });
});

/**
 * A lapse costs its answerer nothing when the asker went out of view at a
 * moment inside his time to respond (`lapseLocksOut`). The date stored on her
 * row is the moment she last went out of view, so it must not move while she
 * is already out of view: a hide or a suspension after his time is not a
 * moment she went out of view. Either way, his lapse is judged on his time
 * alone, so nothing done to her account afterwards can lock him out or tell
 * him about it.
 */
describe("the date a member went out of view, which a lapse is judged by", () => {
  /**
   * Ananya introduced herself to Rohit at NOW. An hour before his time ran
   * out, Kabir's report hid her, so he could not answer her for part of it.
   * Imran also answered her question.
   */
  async function hiddenDuringHisTime() {
    const { db, ananya, rohit, question } = await introduced("offered");
    const kabir = await makeAnswerer(db, { name: "Kabir" });
    const imran = await makeAnswerer(db, { name: "Imran" });
    await makeAnswer(db, question.id, kabir.id);
    await makeAnswer(db, question.id, imran.id);
    const hidden = addHours(NOW, RESPONSE_WINDOW_HOURS - 1);
    const kabirs = await reportMember(db, kabir.id, { subjectId: ananya.id, category: "fake_or_impersonation", details: "" }, hidden);
    if (!kabirs.ok || !kabirs.hiddenNow) throw new Error("Kabir's report should have hidden her");
    const afterHisTime = addHours(NOW, RESPONSE_WINDOW_HOURS + 2);
    // His lapse is free to begin with.
    expect(await standingFromOffers(db, rohit.id, afterHisTime)).toBeNull();
    return { db, ananya, rohit, imran, hidden, kabirsReport: kabirs.reportId, afterHisTime };
  }

  it("does not move when another member's first report hides her again after his time, and his lapse stays free", async () => {
    const { db, ananya, rohit, imran, hidden, afterHisTime } = await hiddenDuringHisTime();

    const imrans = await reportMember(db, imran.id, { subjectId: ananya.id, category: "intimate_image", details: "" }, afterHisTime);

    expect(imrans).toMatchObject({ ok: true, hiddenNow: true });
    expect((await memberRow(db, ananya.id)).lastOutOfViewAt).toEqual(hidden);
    expect(await standingFromOffers(db, rohit.id, addHours(afterHisTime, 1))).toBeNull();
    expect(await unsettledLockoutUntil(db, rohit.id, addHours(afterHisTime, 1))).toBeNull();
  });

  it("does not move when she is suspended after his time while still hidden, and his lapse stays free", async () => {
    const { db, ananya, rohit, hidden, kabirsReport, afterHisTime } = await hiddenDuringHisTime();
    const founder = await makeFounder(db);

    await resolveReport(db, founder.id, kabirsReport, "suspended", afterHisTime);

    expect(await memberRow(db, ananya.id)).toMatchObject({ status: "suspended", lastOutOfViewAt: hidden });
    expect(await standingFromOffers(db, rohit.id, addHours(afterHisTime, 1))).toBeNull();
    expect(await unsettledLockoutUntil(db, rohit.id, addHours(afterHisTime, 1))).toBeNull();
  });
});

describe("what the report form says before anyone sends a report", () => {
  it("names both kinds that hide a profile at once, and every case in which they hide nobody", () => {
    for (const category of AUTO_HIDE_CATEGORIES) expect(REPORT_FORM_NOTE).toContain(REPORT_CATEGORY_LABELS[category]);
    // A second report from the same account about someone one of its reports already hid (`mayHideOnTheirWord`).
    expect(REPORT_FORM_NOTE).toContain("once for each person you report from this account");
    // A reporter who is paused or hidden themselves.
    expect(REPORT_FORM_NOTE).toContain("your own profile is paused or hidden");
    // Sent from the page of an introduction she made through his answer (`reportByAnswer`). Elsewhere, such
    // as from her answer on a question he asked, a report about her can hide her whatever he answered.
    expect(REPORT_FORM_NOTE).toContain(
      "If you send it from the page of an introduction they made through your answer to their question",
    );
    expect(REPORT_FORM_NOTE).toContain("while that introduction lasts or once you have replied to it");
    expect(REPORT_FORM_NOTE).not.toContain("If you answered their question");
  });

  it("is written in plain words, with no dash or exclamation mark", () => {
    expect(REPORT_FORM_NOTE).not.toMatch(/[\u2014\u2013!]/);
  });
});
