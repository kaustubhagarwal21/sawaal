import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { INTRODUCTION_FEE_INR, WAIVER_YEAR_DAYS } from "@/config/rules";
import type { Db } from "@/db";
import { blocks, elitmusDirectory, members, orders, outbox, reports, tombstoneBlocks, tombstones } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAccount, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { deleteMyAccount, exportMyData, KEPT_AFTER_DELETION } from "./account";
import { feeFor } from "./payments";
import { REFUND_REASONS } from "./refunds";
import { blockMember, reportByAnswer, reportMember, resolveReport, subjectRefFor } from "./safety";
import { demoCodeFor, importFromElitmus } from "./verification";

/**
 * Deleting an account and joining again with the same eLitmus record. The
 * person is the same, so a suspension, blocks, a used free introduction or
 * waiver and a running lockout must come back with them.
 */

const ROHITS_RECORD = "7654321";
const IMRANS_RECORD = "7000001";
const ANANYAS_RECORD = "7100002";
const FIELDS = ["import:name", "import:degree", "import:grad_year"];

/** A record in the stand-in for eLitmus's candidate records, held by `claimedBy` if given. */
async function record(db: Db, candidateId: string, email: string, claimedBy: string | null, fullName = "Rohit Shetty") {
  await db.insert(elitmusDirectory).values({
    candidateId,
    email,
    fullName,
    college: "BMS College of Engineering",
    degree: "B.E. Mechanical",
    gradYear: 2019,
    claimedBy,
  });
}

/** Rohit, verified with his record, who answered Ananya's question; Imran, verified with his own. */
async function verifiedRohit() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const rohit = await makeAnswerer(db, { name: "Rohit", email: "rohit@example.com" });
  const imran = await makeAnswerer(db, { name: "Imran", email: "imran@example.com" });
  await record(db, ROHITS_RECORD, "rohit@example.com", rohit.id);
  await record(db, IMRANS_RECORD, "imran@example.com", imran.id);
  const question = await makeQuestion(db, ananya.id);
  const answer = await makeAnswer(db, question.id, rohit.id, { decision: "introduce", decidedAt: NOW, readAt: NOW });
  return { db, ananya, rohit, imran, question, answer };
}

/** Who joins again: Rohit unless a test says otherwise. */
type Rejoiner = Pick<typeof members.$inferInsert, "gender" | "seeking"> & { name: string };
const ROHIT: Rejoiner = { name: "Rohit", gender: "man", seeking: "women" };
const ANANYA: Rejoiner = { name: "Ananya", gender: "woman", seeking: "men" };

/** A new account for the same person, part-way through joining, and its claim of the old record. */
async function joinAgain(db: Db, candidateId: string, email: string, at: Date, who: Rejoiner = ROHIT) {
  const account = await makeAccount(db, { name: who.name, email: `again.${email}` });
  await db.insert(members).values({
    userId: account.id,
    memberCode: `R-${candidateId}`,
    gender: who.gender,
    seeking: who.seeking,
    birthYear: 2000,
    city: "bengaluru",
    homeState: "Karnataka",
    languages: ["English"],
    intent: "long_term",
    status: "onboarding",
    createdAt: at,
  });
  const claimed = await importFromElitmus(
    db,
    account.id,
    { candidateId, email, code: demoCodeFor(candidateId), items: FIELDS },
    at,
  );
  return { account, claimed };
}

async function memberRow(db: Db, userId: string) {
  const [row] = await db.select().from(members).where(eq(members.userId, userId));
  return row;
}

describe("what a deleted account leaves behind", () => {
  it("is written under its eLitmus record: fee history, a running lockout and blocks both ways", async () => {
    const { db, ananya, rohit, imran, answer } = await verifiedRohit();
    await makeIntroduction(db, answer, ananya.id, {
      status: "closed",
      respondedAt: addDays(NOW, -40),
      feeBasis: "first_free",
      endedAt: addDays(NOW, -30),
      endedBy: rohit.id,
    });
    await db.update(members).set({ lockedOutUntil: addDays(NOW, 3) }).where(eq(members.userId, rohit.id));
    await blockMember(db, rohit.id, imran.id, NOW);
    await blockMember(db, ananya.id, rohit.id, NOW);

    expect((await deleteMyAccount(db, rohit.id, addHours(NOW, 1))).ok).toBe(true);

    const [left] = await db.select().from(tombstones);
    expect(left).toMatchObject({ candidateId: ROHITS_RECORD, subjectRef: subjectRefFor(rohit.id), suspendedAt: null });
    expect(left.firstFreeUsedAt).toEqual(addDays(NOW, -40));
    expect(left.lockedOutUntil).toEqual(addDays(NOW, 3));
    const kept = await db.select().from(tombstoneBlocks);
    expect(kept).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ otherUserId: imran.id, otherCandidateId: IMRANS_RECORD, madeByDeleted: true }),
        expect.objectContaining({ otherUserId: ananya.id, otherCandidateId: null, madeByDeleted: false }),
      ]),
    );
    // Nothing from the profile, and no name or email.
    expect(JSON.stringify([left, kept])).not.toMatch(/Rohit|rohit@example\.com/);
  });

  it("is nothing at all for an account that never verified with a record", async () => {
    const db = await createTestDb();
    const someone = await makeAccount(db);

    expect((await deleteMyAccount(db, someone.id, NOW)).ok).toBe(true);
    expect(await db.select().from(tombstones)).toEqual([]);
  });

  it("is named in the export and on the deletion screen's list of what is kept", async () => {
    const { db, rohit } = await verifiedRohit();
    const data = await exportMyData(db, rohit.id, NOW);

    expect(data?.keptIfYouDeleteThisAccount).toEqual([...KEPT_AFTER_DELETION]);
    expect(KEPT_AFTER_DELETION.join(" ")).toContain("candidate id");
  });
});

describe("joining again with the same record", () => {
  it("is refused after a suspension, and the record stays unclaimed", async () => {
    const { db, rohit } = await verifiedRohit();
    await db.update(members).set({ status: "suspended" }).where(eq(members.userId, rohit.id));
    await deleteMyAccount(db, rohit.id, NOW);

    const { claimed } = await joinAgain(db, ROHITS_RECORD, "rohit@example.com", addDays(NOW, 1));

    expect(claimed).toMatchObject({ ok: false, error: "barred" });
    const [held] = await db.select().from(elitmusDirectory).where(eq(elitmusDirectory.candidateId, ROHITS_RECORD));
    expect(held.claimedBy).toBeNull();
  });

  it("is refused when a report about the deleted account is upheld with a suspension after it left", async () => {
    const { db, ananya, rohit } = await verifiedRohit();
    const founder = await makeAccount(db, { role: "founder" });
    const filed = await reportMember(db, ananya.id, { subjectId: rohit.id, category: "harassment", details: "" }, NOW);
    if (!filed.ok) throw new Error("the report should have been accepted");
    await deleteMyAccount(db, rohit.id, addHours(NOW, 1));
    expect((await resolveReport(db, founder.id, filed.reportId, "suspended", addHours(NOW, 2))).ok).toBe(true);

    expect((await joinAgain(db, ROHITS_RECORD, "rohit@example.com", addDays(NOW, 1))).claimed).toMatchObject({
      error: "barred",
    });
  });

  it("brings back his fee history, his lockout and his blocks, and uses up what was kept", async () => {
    const { db, ananya, rohit, imran, answer } = await verifiedRohit();
    const usedWaiverAt = addDays(NOW, -20);
    await makeIntroduction(db, answer, ananya.id, {
      status: "closed",
      respondedAt: usedWaiverAt,
      feeBasis: "waiver",
      endedAt: addDays(NOW, -10),
      endedBy: rohit.id,
    });
    await db.update(members).set({ lockedOutUntil: addDays(NOW, 3) }).where(eq(members.userId, rohit.id));
    await blockMember(db, imran.id, rohit.id, NOW);
    await deleteMyAccount(db, rohit.id, NOW);

    const { account, claimed } = await joinAgain(db, ROHITS_RECORD, "rohit@example.com", addDays(NOW, 1));
    expect(claimed.ok).toBe(true);

    // Not a second free first introduction, and not a second waiver in the same year.
    expect(await feeFor(db, account.id, addDays(NOW, 1))).toEqual({
      basis: "paid",
      amountInr: INTRODUCTION_FEE_INR,
      waiverAvailable: false,
    });
    expect((await feeFor(db, account.id, addDays(usedWaiverAt, WAIVER_YEAR_DAYS + 1))).basis).toBe("paid");
    expect(await feeFor(db, account.id, addDays(usedWaiverAt, WAIVER_YEAR_DAYS + 1))).toMatchObject({ waiverAvailable: true });
    expect((await memberRow(db, account.id)).lockedOutUntil).toEqual(addDays(NOW, 3));
    expect(await db.select().from(blocks)).toEqual([expect.objectContaining({ blockerId: imran.id, blockedId: account.id })]);
    expect(await db.select().from(tombstones)).toEqual([]);
    expect(await db.select().from(tombstoneBlocks)).toEqual([]);
  });

  it("puts back a block between two people who both left, once both have come back", async () => {
    const { db, rohit, imran } = await verifiedRohit();
    await blockMember(db, rohit.id, imran.id, NOW);
    await deleteMyAccount(db, rohit.id, addHours(NOW, 1));
    await deleteMyAccount(db, imran.id, addHours(NOW, 2));

    const rohitAgain = await joinAgain(db, ROHITS_RECORD, "rohit@example.com", addDays(NOW, 1));
    // Imran is still away: nothing to block yet, but nothing forgotten either.
    expect(await db.select().from(blocks)).toEqual([]);
    const imranAgain = await joinAgain(db, IMRANS_RECORD, "imran@example.com", addDays(NOW, 2));

    expect(await db.select().from(blocks)).toEqual([
      expect.objectContaining({ blockerId: rohitAgain.account.id, blockedId: imranAgain.account.id }),
    ]);
  });

  it("brings back a serious report still waiting for review, which hides the new profile until it is decided", async () => {
    const { db, ananya, rohit } = await verifiedRohit();
    await makeIntroduction(db, (await verifiedRohitAnswer(db, ananya.id, rohit.id)).answer, ananya.id, { status: "open" });
    const filed = await reportMember(
      db,
      ananya.id,
      { subjectId: rohit.id, category: "fake_or_impersonation", details: "" },
      NOW,
    );
    if (!filed.ok || !filed.hiddenNow) throw new Error("the report should have hidden him");
    await deleteMyAccount(db, rohit.id, addHours(NOW, 1));

    const { account } = await joinAgain(db, ROHITS_RECORD, "rohit@example.com", addDays(NOW, 1));

    const [report] = await db.select().from(reports).where(eq(reports.id, filed.reportId));
    expect(report.subjectId).toBe(account.id);
    // Hidden, and dated as every hide is.
    expect(await memberRow(db, account.id)).toMatchObject({ hiddenPendingReview: true, lastOutOfViewAt: addDays(NOW, 1) });
  });

  it("does not hide the new profile for a serious report still waiting that hid nobody when it was filed", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya", email: "ananya@example.com" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    await record(db, ANANYAS_RECORD, "ananya@example.com", ananya.id, "Ananya Rao");
    const question = await makeQuestion(db, ananya.id);
    const answer = await makeAnswer(db, question.id, rohit.id, { readAt: NOW });
    // She has not introduced herself through his answer, so his report is filed for review and hides nobody.
    const filed = await reportByAnswer(db, rohit.id, answer.id, { category: "fake_or_impersonation", details: "" }, NOW);
    if (!filed.ok || filed.hiddenNow) throw new Error("the report should have been filed without hiding her");
    expect((await memberRow(db, ananya.id)).hiddenPendingReview).toBe(false);
    await deleteMyAccount(db, ananya.id, addHours(NOW, 1));

    const { account, claimed } = await joinAgain(db, ANANYAS_RECORD, "ananya@example.com", addDays(NOW, 1), ANANYA);
    expect(claimed.ok).toBe(true);

    // The report follows her and still waits for review, but it hides her now no more than it did then.
    const [report] = await db.select().from(reports).where(eq(reports.id, filed.reportId));
    expect(report).toMatchObject({ subjectId: account.id, status: "open" });
    expect(await memberRow(db, account.id)).toMatchObject({ hiddenPendingReview: false, lastOutOfViewAt: null });
  });
});

/** One more answer of Rohit's to a question of Ananya's, for an introduction between them. */
async function verifiedRohitAnswer(db: Db, askerId: string, answererId: string) {
  const question = await makeQuestion(db, askerId);
  return { answer: await makeAnswer(db, question.id, answererId, { decision: "introduce", decidedAt: NOW, readAt: NOW }) };
}

describe("when the person who introduced herself deletes her account", () => {
  it("returns his fee for a conversation still open, and tells him only that it ended", async () => {
    const { db, ananya, rohit, answer } = await verifiedRohit();
    const introduction = await makeIntroduction(db, answer, ananya.id, {
      status: "open",
      respondedAt: addDays(NOW, -1),
      feeBasis: "paid",
    });
    await db.insert(orders).values({ userId: rohit.id, introductionId: introduction.id, amountInr: INTRODUCTION_FEE_INR, createdAt: addDays(NOW, -1) });

    expect((await deleteMyAccount(db, ananya.id, NOW)).ok).toBe(true);

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ userId: rohit.id, status: "refunded", refundReason: REFUND_REASONS.endedEarly });
    const told = await db.select().from(outbox).where(eq(outbox.toUserId, rohit.id));
    expect(told.map((notice) => notice.subject)).toEqual(
      expect.arrayContaining([`Rs ${INTRODUCTION_FEE_INR} refunded`, "An introduction has ended"]),
    );
    expect(JSON.stringify(told).toLowerCase()).not.toMatch(/deleted|left the service/);
  });

  it("keeps his free first introduction used, though the introduction it was used on is gone", async () => {
    const { db, ananya, rohit, answer } = await verifiedRohit();
    await makeIntroduction(db, answer, ananya.id, { status: "open", respondedAt: addDays(NOW, -2), feeBasis: "first_free" });
    expect((await feeFor(db, rohit.id, NOW)).basis).toBe("paid");

    await deleteMyAccount(db, ananya.id, NOW);

    expect((await feeFor(db, rohit.id, NOW)).basis).toBe("paid");
    expect((await memberRow(db, rohit.id)).firstFreeUsedAt).toEqual(addDays(NOW, -2));
  });
});
