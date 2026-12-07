import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { AUTO_HIDE_CATEGORIES, REPORT_CATEGORY_LABELS } from "@/config/options";
import { GRIEVANCE_DAYS, INTRODUCTION_FEE_INR, TAKEDOWN_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { blocks, events, introductions, members, messages, orders, outbox, reports, tombstones, users } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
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

  it("keeps his fee when he is the one who blocks, or when she had written and the day had passed", async () => {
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

  it("blocks the person who asked, worked out on the server from the writer's own answer", async () => {
    const { db, ananya, rohit, answer } = await answered();
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("full");

    expect(await blockByAnswer(db, rohit.id, answer.id, NOW)).toEqual({ ok: true, introductionsEnded: 0 });

    const rows = await db.select().from(blocks);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ blockerId: rohit.id, blockedId: ananya.id });
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
  });

  it("ends an introduction still going between them, as a block by id would", async () => {
    const { db, ananya, rohit, answer, introduction } = await introduced("offered");

    expect(await blockByAnswer(db, rohit.id, answer.id, NOW)).toEqual({ ok: true, introductionsEnded: 1 });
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

  it.each(["warned", "suspended"] as const)("%s: never returns a fee to the member reported, though he paid", async (action) => {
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
