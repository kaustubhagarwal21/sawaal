import { randomUUID } from "node:crypto";

import { eq, or } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { INTRODUCTION_FEE_INR } from "@/config/rules";
import {
  answers,
  avoidList,
  blocks,
  consents,
  events,
  introductions,
  memberPhotos,
  members,
  messages,
  orders,
  outbox,
  profileViews,
  questions,
  reports,
  sessions,
  users,
} from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { deleteMyAccount, exportMyData } from "./account";
import { listNotices, markNoticesRead, unreadNoticeCount } from "./inbox";
import { notify } from "./notices";
import { REFUND_REASONS } from "./refunds";
import { blockMember, reportMember, subjectRefFor } from "./safety";

/**
 * Rohit's whole history with the product.
 *
 * He answered Ananya's question; she kept it, tagged it, asked a follow-up,
 * introduced herself; he paid and said yes; they wrote to each other; he
 * reported her and she blocked him. He also has a photo, a browser session,
 * two consents, one address on his avoid list and a notice.
 */
async function rohitsHistory() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya Rao", email: "ananya@example.com", employer: "Acme" });
  const rohit = await makeAnswerer(db, { name: "Rohit", email: "rohit@example.com", employer: "Initech" });
  await db.update(users).set({ passwordHash: "ROHIT-SECRET-HASH" }).where(eq(users.id, rohit.id));

  await db.insert(memberPhotos).values({ userId: rohit.id, contentType: "image/svg+xml", data: "<svg/>", updatedAt: NOW });
  await db.insert(sessions).values({ id: "session-hash", userId: rohit.id, createdAt: NOW, expiresAt: addDays(NOW, 30) });
  await db.insert(consents).values([
    { userId: rohit.id, item: "email:product_news", granted: true, noticeVersion: "v1", at: addDays(NOW, -5) },
    { userId: rohit.id, item: "email:product_news", granted: false, noticeVersion: "v1", at: addDays(NOW, -4) },
  ]);
  await db.insert(avoidList).values({ ownerId: rohit.id, emailHash: "a-hash", createdAt: NOW });

  const question = await makeQuestion(db, ananya.id, { text: "What did your first salary teach you?", openedAt: addDays(NOW, -3) });
  const answer = await makeAnswer(db, question.id, rohit.id, {
    text: "That a pressure cooker for my mother mattered more to me than the phone I had planned to buy.",
    createdAt: addDays(NOW, -3),
    readAt: addDays(NOW, -2),
    decision: "introduce",
    decidedAt: addDays(NOW, -2),
    tags: ["thoughtful"],
    followupText: "Does she still use it?",
    followupAskedAt: addDays(NOW, -2),
    followupReply: "Every day, and she tells every guest who bought it.",
    followupRepliedAt: addDays(NOW, -2),
  });
  const introduction = await makeIntroduction(db, answer, ananya.id, {
    status: "open",
    openingLine: "Your mother sounds wonderful.",
    createdAt: addDays(NOW, -2),
    respondedAt: addDays(NOW, -1),
    feeBasis: "paid",
    metAnswererAt: addHours(NOW, -3),
  });
  await db.insert(orders).values({
    userId: rohit.id,
    introductionId: introduction.id,
    amountInr: INTRODUCTION_FEE_INR,
    createdAt: addDays(NOW, -1),
  });
  await db.insert(messages).values([
    { introductionId: introduction.id, senderId: rohit.id, body: "Hello from Rohit.", createdAt: addHours(NOW, -20) },
    { introductionId: introduction.id, senderId: ananya.id, body: "HER PRIVATE WORDS", createdAt: addHours(NOW, -19) },
  ]);
  await db.insert(profileViews).values({ viewerId: ananya.id, subjectId: rohit.id, at: addDays(NOW, -2) });

  await reportMember(db, rohit.id, { subjectId: ananya.id, category: "attached", details: "She mentioned a husband." }, addHours(NOW, -2));
  await blockMember(db, ananya.id, rohit.id, addHours(NOW, -1));

  return { db, ananya, rohit, question, answer, introduction };
}

describe("exporting my data", () => {
  it("returns nothing for an account that does not exist", async () => {
    const db = await createTestDb();
    expect(await exportMyData(db, randomUUID(), NOW)).toBeNull();
  });

  it("gives the account, the whole profile, the photo and the full consent history", async () => {
    const { db, rohit } = await rohitsHistory();
    const data = await exportMyData(db, rohit.id, NOW);

    expect(data?.exportedAt.getTime()).toBe(NOW.getTime());
    expect(data?.account).toEqual({ email: "rohit@example.com", displayName: "Rohit", createdAt: NOW });
    expect(data?.profile).toMatchObject({
      gender: "man",
      seeking: "women",
      birthYear: 2000,
      city: "bengaluru",
      employer: "Initech", // never shown to anyone else, but it is his own and so it is in his export
      canAnswer: true,
      status: "active",
    });
    expect(data?.photo).toEqual({ contentType: "image/svg+xml", data: "<svg/>", updatedAt: NOW });
    expect(data?.avoidListEntries).toBe(1);
    expect(data?.consents).toEqual([
      { item: "email:product_news", granted: true, noticeVersion: "v1", at: addDays(NOW, -5) },
      { item: "email:product_news", granted: false, noticeVersion: "v1", at: addDays(NOW, -4) },
    ]);
  });

  it("gives his answers as he knows them: written, read, and any follow-up", async () => {
    const { db, rohit } = await rohitsHistory();
    const data = await exportMyData(db, rohit.id, NOW);

    expect(data?.answers).toEqual([
      {
        questionText: "What did your first salary teach you?",
        text: "That a pressure cooker for my mother mattered more to me than the phone I had planned to buy.",
        pasted: false,
        createdAt: addDays(NOW, -3),
        readAt: addDays(NOW, -2),
        followupText: "Does she still use it?",
        followupAskedAt: addDays(NOW, -2),
        followupReply: "Every day, and she tells every guest who bought it.",
        followupRepliedAt: addDays(NOW, -2),
        slotReturnedAt: null,
      },
    ]);
  });

  it("gives his introductions with the other person's first name and only his own messages", async () => {
    const { db, rohit } = await rohitsHistory();
    const data = await exportMyData(db, rohit.id, NOW);

    expect(data?.introductions).toEqual([
      {
        myRole: "answerer",
        withFirstName: "Ananya",
        questionText: "What did your first salary teach you?",
        openingLine: null, // her words, not his
        feeBasis: "paid",
        status: "closed",
        createdAt: addDays(NOW, -2),
        respondedAt: addDays(NOW, -1),
        endedAt: addHours(NOW, -1),
        endedByMe: false,
        endReason: null, // she blocked him, and the file must not say so
        iSaidWeMetAt: addHours(NOW, -3),
        myMessages: [{ body: "Hello from Rohit.", createdAt: addHours(NOW, -20) }],
      },
    ]);
  });

  it("gives his orders, the reports he filed and his notices", async () => {
    const { db, rohit } = await rohitsHistory();
    const data = await exportMyData(db, rohit.id, NOW);

    // She blocked him within a day of his paid yes, so the fee went back, in words that do not say why it ended.
    expect(data?.orders).toEqual([
      {
        amountInr: INTRODUCTION_FEE_INR,
        status: "refunded",
        method: "test",
        createdAt: addDays(NOW, -1),
        refundedAt: addHours(NOW, -1),
        refundReason: REFUND_REASONS.endedSoon,
      },
    ]);
    expect(data?.reportsFiled).toEqual([
      { category: "attached", details: "She mentioned a husband.", status: "open", createdAt: addHours(NOW, -2), resolvedAt: null },
    ]);
    // The refund, and the neutral notice sent when the introduction ended. Neither says that he was blocked.
    expect(data?.notices.map((notice) => notice.subject)).toEqual([`Rs ${INTRODUCTION_FEE_INR} refunded`, "An introduction has ended"]);
    expect(data?.notices[1]).toMatchObject({ link: "/introductions", readAt: null });
    expect(JSON.stringify(data?.notices).toLowerCase()).not.toContain("block");
  });

  it("leaves out everything that is not his to know", async () => {
    const { db, ananya, rohit } = await rohitsHistory();
    const text = JSON.stringify(await exportMyData(db, rohit.id, NOW));

    const secrets = [
      "ROHIT-SECRET-HASH", // his password hash
      "passwordHash",
      ananya.id,
      "ananya@example.com",
      "Rao", // her family name
      "Acme", // her employer
      "HER PRIVATE WORDS", // her messages
      "Your mother sounds wonderful.", // her opening line
      "blocked",
      "thoughtful", // her tag on his answer
      '"decision"',
      '"decidedAt"',
      '"tags"',
      "hiddenPendingReview",
      "a-hash", // the avoid list is counted, not shown
      "session-hash",
    ];
    for (const secret of secrets) expect(text).not.toContain(secret);
  });

  it("gives an asker her questions, her own opening line and why she ended an introduction", async () => {
    const { db, ananya } = await rohitsHistory();
    const data = await exportMyData(db, ananya.id, NOW);

    expect(data?.questions).toHaveLength(1);
    expect(data?.questions[0]).toMatchObject({
      text: "What did your first salary teach you?",
      cardId: null,
      city: "bengaluru",
      minAge: 24,
      maxAge: 31,
      status: "open",
      closedAt: null,
    });
    expect(data?.answers).toEqual([]);
    expect(data?.introductions).toHaveLength(1);
    expect(data?.introductions[0]).toMatchObject({
      myRole: "asker",
      withFirstName: "Rohit",
      openingLine: "Your mother sounds wonderful.",
      feeBasis: null, // what he paid is his business
      endedByMe: true,
      endReason: "blocked",
      iSaidWeMetAt: null,
      myMessages: [{ body: "HER PRIVATE WORDS" }],
    });

    // The report about her is not in her export, and nor is the hidden flag or his answer.
    const text = JSON.stringify(data);
    for (const secret of ["She mentioned a husband.", "pressure cooker", "Hello from Rohit.", "Initech", "rohit@example.com"]) {
      expect(text).not.toContain(secret);
    }
    expect(data?.reportsFiled).toEqual([]);
  });

  it("does not tell a reporter what was decided about the other person", async () => {
    const { db, rohit } = await rohitsHistory();
    await db.update(reports).set({ status: "resolved", action: "suspended", resolvedAt: NOW }).where(eq(reports.reporterId, rohit.id));

    const data = await exportMyData(db, rohit.id, NOW);
    expect(data?.reportsFiled[0]).toMatchObject({ status: "resolved", resolvedAt: NOW });
    expect(JSON.stringify(data?.reportsFiled)).not.toContain("suspended");
  });

  it("works for an account that has not started a profile", async () => {
    const db = await createTestDb();
    const [bare] = await db
      .insert(users)
      .values({ email: "new@example.com", passwordHash: "x", displayName: "New", createdAt: NOW })
      .returning();

    expect(await exportMyData(db, bare.id, NOW)).toMatchObject({
      account: { email: "new@example.com" },
      profile: null,
      photo: null,
      avoidListEntries: 0,
      consents: [],
      questions: [],
      answers: [],
      introductions: [],
      orders: [],
      reportsFiled: [],
      notices: [],
    });
  });
});

describe("deleting my account", () => {
  it("refuses an account that does not exist", async () => {
    const db = await createTestDb();
    expect(await deleteMyAccount(db, randomUUID(), NOW)).toMatchObject({ ok: false, error: "not_found" });
  });

  it("removes everything of theirs, and keeps only an unlinked report and unlinked orders", async () => {
    const { db, ananya, rohit, question } = await rohitsHistory();
    // In a balanced city Rohit could also ask. He has a question of his own, which Ananya answered,
    // so that deleting him has to clear rows on both sides of the exchange.
    await db.update(members).set({ canAsk: true }).where(eq(members.userId, rohit.id));
    await db.update(members).set({ canAnswer: true, admittedAt: NOW }).where(eq(members.userId, ananya.id));
    const his = await makeQuestion(db, rohit.id, { text: "Which street food would you defend?" });
    const hers = await makeAnswer(db, his.id, ananya.id);
    await makeIntroduction(db, hers, rohit.id, { status: "offered" });
    // Ananya reports him. This is the report that must survive.
    const filed = await reportMember(db, ananya.id, { subjectId: rohit.id, category: "harassment", details: "Kept writing." }, NOW);
    if (!filed.ok) throw new Error("the report should have been accepted");

    expect(await deleteMyAccount(db, rohit.id, addDays(NOW, 1))).toEqual({ ok: true, deleted: true });

    // Nothing of his remains.
    expect(await db.select().from(users).where(eq(users.id, rohit.id))).toHaveLength(0);
    expect(await db.select().from(members).where(eq(members.userId, rohit.id))).toHaveLength(0);
    expect(await db.select().from(memberPhotos).where(eq(memberPhotos.userId, rohit.id))).toHaveLength(0);
    expect(await db.select().from(sessions).where(eq(sessions.userId, rohit.id))).toHaveLength(0);
    expect(await db.select().from(consents).where(eq(consents.userId, rohit.id))).toHaveLength(0);
    expect(await db.select().from(avoidList).where(eq(avoidList.ownerId, rohit.id))).toHaveLength(0);
    expect(await db.select().from(outbox).where(eq(outbox.toUserId, rohit.id))).toHaveLength(0);
    expect(await db.select().from(questions).where(eq(questions.askerId, rohit.id))).toHaveLength(0);
    // Not his answers, and not the answer written to his question either.
    expect(await db.select().from(answers)).toHaveLength(0);
    expect(await db.select().from(introductions)).toHaveLength(0);
    expect(await db.select().from(messages)).toHaveLength(0);
    expect(
      await db.select().from(profileViews).where(or(eq(profileViews.viewerId, rohit.id), eq(profileViews.subjectId, rohit.id))),
    ).toHaveLength(0);
    expect(await db.select().from(blocks)).toHaveLength(0);

    // The report about him survives without his id, still recognisable as being about the same person.
    const [about] = await db.select().from(reports).where(eq(reports.id, filed.reportId));
    expect(about).toMatchObject({
      subjectId: null,
      subjectRef: subjectRefFor(rohit.id),
      reporterId: ananya.id,
      category: "harassment",
      details: "Kept writing.",
    });
    // The report he filed about her stays too, without his id.
    const [byHim] = await db.select().from(reports).where(eq(reports.category, "attached"));
    expect(byHim).toMatchObject({ reporterId: null, subjectId: ananya.id });

    // His order survives for the accounts, linked to nobody. (It was refunded when she blocked him within a day of his yes.)
    const kept = await db.select().from(orders);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ userId: null, introductionId: null, amountInr: INTRODUCTION_FEE_INR, status: "refunded" });

    // The other person keeps her account and her own question.
    expect(await db.select().from(members).where(eq(members.userId, ananya.id))).toHaveLength(1);
    const left = await db.select().from(questions);
    expect(left.map((row) => row.id)).toEqual([question.id]);
  });

  it("records that an account was deleted, without saying whose", async () => {
    const { db, rohit } = await rohitsHistory();
    const when = addDays(NOW, 1);
    await deleteMyAccount(db, rohit.id, when);

    const [event] = await db.select().from(events).where(eq(events.type, "account_deleted"));
    expect(event.userId).toBeNull();
    expect(event.meta).toBeNull();
    expect(event.at.getTime()).toBe(when.getTime());
    // Nothing recorded earlier still points at him.
    expect(await db.select().from(events).where(eq(events.userId, rohit.id))).toHaveLength(0);
  });

  it("cannot be repeated", async () => {
    const { db, rohit } = await rohitsHistory();
    await deleteMyAccount(db, rohit.id, NOW);
    expect(await deleteMyAccount(db, rohit.id, NOW)).toMatchObject({ ok: false, error: "not_found" });
  });

  it("refuses a shared demo persona, says why, and leaves it exactly as it was", async () => {
    const { db, rohit } = await rohitsHistory();
    await db.update(users).set({ isDemo: true }).where(eq(users.id, rohit.id));
    const before = await exportMyData(db, rohit.id, NOW);

    const refused = await deleteMyAccount(db, rohit.id, NOW);

    expect(refused).toMatchObject({ ok: false, error: "demo_account" });
    expect(!refused.ok && refused.message).toBe(
      "This is a shared demo account, so it cannot be deleted. An account you create for yourself can be deleted at any time.",
    );
    expect(await exportMyData(db, rohit.id, NOW)).toEqual(before);
    expect(await db.select().from(events).where(eq(events.type, "account_deleted"))).toHaveLength(0);
  });
});

describe("a member's notices", () => {
  async function threeNotices() {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const imran = await makeAnswerer(db);
    await notify(db, { toUserId: rohit.id, subject: "First", body: "One.", now: addHours(NOW, -3) });
    await notify(db, { toUserId: rohit.id, subject: "Second", body: "Two.", link: "/readout", now: addHours(NOW, -2) });
    await notify(db, { toUserId: imran.id, subject: "For Imran", body: "Not Rohit's.", now: addHours(NOW, -1) });
    return { db, rohit, imran };
  }

  it("are listed newest first, and only his own", async () => {
    const { db, rohit } = await threeNotices();
    const list = await listNotices(db, rohit.id);

    expect(list.map((notice) => notice.subject)).toEqual(["Second", "First"]);
    expect(list[0]).toEqual({
      id: expect.any(Number),
      subject: "Second",
      body: "Two.",
      link: "/readout",
      createdAt: addHours(NOW, -2),
      readAt: null,
    });
    expect(list[1].link).toBeNull();
  });

  it("are counted while unread", async () => {
    const { db, rohit, imran } = await threeNotices();
    expect(await unreadNoticeCount(db, rohit.id)).toBe(2);
    expect(await unreadNoticeCount(db, imran.id)).toBe(1);
    expect(await unreadNoticeCount(db, randomUUID())).toBe(0);
  });

  it("are marked read all at once, for him alone, keeping the time each was first read", async () => {
    const { db, rohit, imran } = await threeNotices();
    await markNoticesRead(db, rohit.id, NOW);
    expect(await unreadNoticeCount(db, rohit.id)).toBe(0);
    expect(await unreadNoticeCount(db, imran.id)).toBe(1);

    await notify(db, { toUserId: rohit.id, subject: "Third", body: "Three.", now: addHours(NOW, 1) });
    expect(await unreadNoticeCount(db, rohit.id)).toBe(1);
    await markNoticesRead(db, rohit.id, addHours(NOW, 2));

    const list = await listNotices(db, rohit.id);
    expect(list.map((notice) => [notice.subject, notice.readAt?.getTime()])).toEqual([
      ["Third", addHours(NOW, 2).getTime()],
      ["Second", NOW.getTime()],
      ["First", NOW.getTime()],
    ]);
  });
});
