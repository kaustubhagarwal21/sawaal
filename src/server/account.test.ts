import { randomUUID } from "node:crypto";

import { eq, or } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { STAYS } from "@/app/(app)/account/account-view";
import { INTRODUCTION_FEE_INR, REFUND_IF_SILENT_DAYS } from "@/config/rules";
import type { Db } from "@/db";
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

import {
  NOW,
  makeAccount,
  makeAnswer,
  makeAnswerer,
  makeAsker,
  makeIntroduction,
  makeQuestion,
} from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { KEPT_AFTER_DELETION, REFUND_FOR_A_REPORT_WAITING, deleteMyAccount, exportMyData } from "./account";
import { listNotices, markNoticesRead, unreadNoticeCount } from "./inbox";
import { myIntroductions } from "./introductions";
import { notify } from "./notices";
import { feeFor, settleRefunds } from "./payments";
import { REFUND_REASONS } from "./refunds";
import { blockMember, reportMember, resolveReport, subjectRefFor } from "./safety";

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

  it("names the person who introduced herself to him only where his list of introductions does", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const introducedThrough = async (text: string, row: Parameters<typeof makeIntroduction>[3]) => {
      const question = await makeQuestion(db, ananya.id, { text, openedAt: addDays(NOW, -3) });
      const answer = await makeAnswer(db, question.id, rohit.id, {
        createdAt: addDays(NOW, -3),
        readAt: addDays(NOW, -1),
        decision: "introduce",
        decidedAt: addDays(NOW, -1),
      });
      await makeIntroduction(db, answer, ananya.id, { createdAt: addDays(NOW, -1), ...row });
    };
    // Still waiting for his reply; withdrawn before he replied; withdrawn after his yes.
    await introducedThrough("Waiting?", { status: "offered" });
    await introducedThrough("Withdrawn early?", { status: "withdrawn", endedAt: addHours(NOW, -20), endedBy: ananya.id });
    await introducedThrough("Withdrawn late?", {
      status: "withdrawn",
      respondedAt: addHours(NOW, -22),
      endedAt: addHours(NOW, -20),
      endedBy: ananya.id,
    });

    const exported = await exportMyData(db, rohit.id, NOW);
    const named = Object.fromEntries((exported?.introductions ?? []).map((entry) => [entry.questionText, entry.withFirstName]));
    expect(named).toEqual({ "Waiting?": "Ananya", "Withdrawn early?": null, "Withdrawn late?": "Ananya" });
    // His list of introductions agrees.
    const listed = Object.fromEntries((await myIntroductions(db, rohit.id, NOW)).map((entry) => [entry.questionText, entry.otherFirstName]));
    expect(listed).toEqual({ "Waiting?": "Ananya", "Withdrawn early?": "", "Withdrawn late?": "Ananya" });

    // She always sees his name: she chose to introduce herself.
    const hers = await exportMyData(db, ananya.id, NOW);
    expect(hers?.introductions.map((entry) => entry.withFirstName)).toEqual(["Rohit", "Rohit", "Rohit"]);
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

  it("says what deleting would leave behind in the Account page's words, the event log included", async () => {
    const { db, rohit } = await rohitsHistory();
    const data = await exportMyData(db, rohit.id, NOW);

    const log = STAYS.find((item) => item.what.startsWith("Lines in the event log"));
    if (!log) throw new Error("The Account page no longer lists the event log.");
    expect(data?.keptIfYouDeleteThisAccount).toContain(`${log.what} ${log.why}`);
    expect(data?.keptIfYouDeleteThisAccount).toEqual([...KEPT_AFTER_DELETION]);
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

  describe("keeps the fee history of the men she was introduced to, all of each man's yeses together", () => {
    const WAIVED = addDays(NOW, -250);
    const PAID = addDays(NOW, -160);

    /**
     * Neha introduced herself to Kabir on two questions. He used his yearly
     * waiver on the first and paid for the second. `order` decides which of
     * the two introductions is stored first, which is the order the database
     * is most likely to hand them back in.
     */
    async function twoYesesToNeha(order: "waiver first" | "paid first") {
      const db = await createTestDb();
      const neha = await makeAsker(db, { name: "Neha" });
      const kabir = await makeAnswerer(db, { name: "Kabir" });
      const yeses = [
        { feeBasis: "waiver" as const, respondedAt: WAIVED },
        { feeBasis: "paid" as const, respondedAt: PAID },
      ];
      for (const yes of order === "waiver first" ? yeses : [...yeses].reverse()) {
        const question = await makeQuestion(db, neha.id, { openedAt: addDays(yes.respondedAt, -2), status: "closed" });
        const answer = await makeAnswer(db, question.id, kabir.id, {
          createdAt: addDays(yes.respondedAt, -2),
          readAt: addDays(yes.respondedAt, -1),
          decision: "introduce",
          decidedAt: addDays(yes.respondedAt, -1),
        });
        await makeIntroduction(db, answer, neha.id, {
          status: "closed",
          createdAt: addDays(yes.respondedAt, -1),
          respondedAt: yes.respondedAt,
          feeBasis: yes.feeBasis,
          endedAt: addDays(yes.respondedAt, 3),
          endedBy: kabir.id,
        });
      }
      return { db, neha, kabir };
    }

    async function feeDates(db: Db, userId: string) {
      const [row] = await db
        .select({ firstFreeUsedAt: members.firstFreeUsedAt, waiverUsedAt: members.waiverUsedAt })
        .from(members)
        .where(eq(members.userId, userId));
      return { firstFreeUsedAt: row.firstFreeUsedAt?.getTime() ?? null, waiverUsedAt: row.waiverUsedAt?.getTime() ?? null };
    }

    it.each(["waiver first", "paid first"] as const)(
      "keeps his waiver used and his first yes dated, whichever introduction comes first (%s)",
      async (order) => {
        const { db, neha, kabir } = await twoYesesToNeha(order);
        expect(await feeFor(db, kabir.id, NOW)).toEqual({ basis: "paid", amountInr: INTRODUCTION_FEE_INR, waiverAvailable: false });

        expect((await deleteMyAccount(db, neha.id, NOW)).ok).toBe(true);

        expect(await feeDates(db, kabir.id)).toEqual({ firstFreeUsedAt: WAIVED.getTime(), waiverUsedAt: WAIVED.getTime() });
        // Her account and both introductions are gone, and still no second waiver within the year.
        expect(await db.select().from(introductions)).toHaveLength(0);
        expect(await feeFor(db, kabir.id, NOW)).toEqual({ basis: "paid", amountInr: INTRODUCTION_FEE_INR, waiverAvailable: false });
      },
    );

    it("never moves a stored first-yes date later or a stored waiver date earlier, and never clears either", async () => {
      const { db, neha, kabir } = await twoYesesToNeha("waiver first");
      // Dates carried from introductions that went before: an earlier first yes, a later waiver.
      const earlierFirstYes = addDays(NOW, -300);
      const laterWaiver = addDays(NOW, -100);
      await db
        .update(members)
        .set({ firstFreeUsedAt: earlierFirstYes, waiverUsedAt: laterWaiver })
        .where(eq(members.userId, kabir.id));

      await deleteMyAccount(db, neha.id, NOW);

      expect(await feeDates(db, kabir.id)).toEqual({
        firstFreeUsedAt: earlierFirstYes.getTime(),
        waiverUsedAt: laterWaiver.getTime(),
      });
    });

    it("writes each man's own history, and leaves a man with no waiver among her yeses as he was", async () => {
      const { db, neha, kabir } = await twoYesesToNeha("paid first");
      const rohit = await makeAnswerer(db, { name: "Rohit" });
      const storedWaiver = addDays(NOW, -30);
      await db.update(members).set({ waiverUsedAt: storedWaiver }).where(eq(members.userId, rohit.id));
      const question = await makeQuestion(db, neha.id, { openedAt: addDays(NOW, -5) });
      const answer = await makeAnswer(db, question.id, rohit.id, {
        createdAt: addDays(NOW, -5),
        readAt: addDays(NOW, -4),
        decision: "introduce",
        decidedAt: addDays(NOW, -4),
      });
      await makeIntroduction(db, answer, neha.id, {
        status: "open",
        createdAt: addDays(NOW, -4),
        respondedAt: addDays(NOW, -3),
        feeBasis: "first_free",
      });

      await deleteMyAccount(db, neha.id, NOW);

      expect(await feeDates(db, kabir.id)).toEqual({ firstFreeUsedAt: WAIVED.getTime(), waiverUsedAt: WAIVED.getTime() });
      expect(await feeDates(db, rohit.id)).toEqual({
        firstFreeUsedAt: addDays(NOW, -3).getTime(),
        waiverUsedAt: storedWaiver.getTime(),
      });
    });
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

describe("deleting an account while a report about it waits for review", () => {
  /**
   * Neha introduced herself to Kabir, he paid, and she wrote to him after his
   * yes, so no ending of hers would return his fee. He reported her in it.
   * `status` is where the introduction stands when she deletes her account.
   */
  async function kabirReportedNeha(status: "open" | "closed", feeBasis: "paid" | "first_free" = "paid") {
    const db = await createTestDb();
    const neha = await makeAsker(db, { name: "Neha" });
    const kabir = await makeAnswerer(db, { name: "Kabir" });
    const founder = await makeAccount(db, { role: "founder" });
    const question = await makeQuestion(db, neha.id, { openedAt: addDays(NOW, -10) });
    const answer = await makeAnswer(db, question.id, kabir.id, {
      createdAt: addDays(NOW, -10),
      readAt: addDays(NOW, -9),
      decision: "introduce",
      decidedAt: addDays(NOW, -9),
    });
    const introduction = await makeIntroduction(db, answer, neha.id, {
      status,
      createdAt: addDays(NOW, -9),
      respondedAt: addDays(NOW, -8),
      feeBasis,
      ...(status === "closed" ? { endedAt: addDays(NOW, -2), endedBy: kabir.id, endReason: "We did not get on." } : {}),
    });
    if (feeBasis === "paid") {
      await db.insert(orders).values({
        userId: kabir.id,
        introductionId: introduction.id,
        amountInr: INTRODUCTION_FEE_INR,
        createdAt: addDays(NOW, -8),
      });
    }
    await db.insert(messages).values({ introductionId: introduction.id, senderId: neha.id, body: "Hello.", createdAt: addDays(NOW, -7) });
    const filed = await reportMember(
      db,
      kabir.id,
      { subjectId: neha.id, introductionId: introduction.id, category: "asked_for_money", details: "She asked me for money." },
      addDays(NOW, -1),
    );
    if (!filed.ok) throw new Error("the report should have been accepted");
    return { db, neha, kabir, founder, reportId: filed.reportId };
  }

  async function refundNotices(db: Db, userId: string) {
    const told = await db.select().from(outbox).where(eq(outbox.toUserId, userId));
    return told.filter((notice) => notice.subject === `Rs ${INTRODUCTION_FEE_INR} refunded`);
  }

  it("returns his fee in the deletion itself, and the review that follows returns nothing more", async () => {
    const { db, neha, kabir, founder, reportId } = await kabirReportedNeha("closed");

    expect(await deleteMyAccount(db, neha.id, NOW)).toEqual({ ok: true, deleted: true });

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({
      userId: kabir.id,
      introductionId: null, // the introduction went with her account
      status: "refunded",
      refundedAt: NOW,
      refundReason: REFUND_FOR_A_REPORT_WAITING,
    });
    const told = await refundNotices(db, kabir.id);
    expect(told).toHaveLength(1);
    // The words say why the money came back, and nothing about her account.
    expect(JSON.stringify(told).toLowerCase()).not.toMatch(/deleted|left the service|account/);

    // The report is still there to be reviewed, and upholding it now finds nothing left to return.
    const reviewed = await resolveReport(db, founder.id, reportId, "warned", addHours(NOW, 1));
    expect(reviewed).toEqual({ ok: true, reportId, action: "warned", refundedInr: 0 });
    expect(await refundNotices(db, kabir.id)).toHaveLength(1);
    expect((await db.select().from(orders))[0]).toMatchObject({ status: "refunded", refundedAt: NOW });
  });

  it("never returns a fee twice: a conversation still going is refunded once, as any ending by her deletion is", async () => {
    const { db, neha, kabir } = await kabirReportedNeha("open");

    await deleteMyAccount(db, neha.id, NOW);

    expect((await db.select().from(orders))[0]).toMatchObject({ status: "refunded", refundReason: REFUND_REASONS.endedEarly });
    expect(await refundNotices(db, kabir.id)).toHaveLength(1);
  });

  it("returns nothing when the report was decided before she left, or when he paid nothing", async () => {
    const decided = await kabirReportedNeha("closed");
    await resolveReport(decided.db, decided.founder.id, decided.reportId, "dismissed", addHours(NOW, -1));
    await deleteMyAccount(decided.db, decided.neha.id, NOW);
    expect((await decided.db.select().from(orders))[0]).toMatchObject({ status: "paid", refundedAt: null });
    expect(await refundNotices(decided.db, decided.kabir.id)).toHaveLength(0);

    const free = await kabirReportedNeha("closed", "first_free");
    await deleteMyAccount(free.db, free.neha.id, NOW);
    expect(await free.db.select().from(orders)).toHaveLength(0);
    expect(await refundNotices(free.db, free.kabir.id)).toHaveLength(0);
  });

  it("returns nothing to a reporter who introduced himself, because the person he reported is the one who paid", async () => {
    const db = await createTestDb();
    // In a balanced city both can ask and answer. Rohit asked, Ananya answered, Rohit introduced himself, she paid.
    const rohit = await makeAnswerer(db, { name: "Rohit", canAsk: true });
    const ananya = await makeAsker(db, { name: "Ananya", canAnswer: true, admittedAt: NOW });
    const question = await makeQuestion(db, rohit.id, { openedAt: addDays(NOW, -10) });
    const answer = await makeAnswer(db, question.id, ananya.id, {
      createdAt: addDays(NOW, -10),
      readAt: addDays(NOW, -9),
      decision: "introduce",
      decidedAt: addDays(NOW, -9),
    });
    const introduction = await makeIntroduction(db, answer, rohit.id, {
      status: "closed",
      createdAt: addDays(NOW, -9),
      respondedAt: addDays(NOW, -8),
      feeBasis: "paid",
      endedAt: addDays(NOW, -2),
      endedBy: rohit.id,
    });
    await db.insert(orders).values({
      userId: ananya.id,
      introductionId: introduction.id,
      amountInr: INTRODUCTION_FEE_INR,
      createdAt: addDays(NOW, -8),
    });
    const filed = await reportMember(
      db,
      rohit.id,
      { subjectId: ananya.id, introductionId: introduction.id, category: "harassment", details: "Kept writing after I closed it." },
      addDays(NOW, -1),
    );
    expect(filed.ok).toBe(true);

    await deleteMyAccount(db, ananya.id, NOW);

    expect((await db.select().from(orders))[0]).toMatchObject({ userId: null, status: "paid", refundedAt: null });
    expect(await refundNotices(db, rohit.id)).toHaveLength(0);
  });
});

describe("deleting his account while a conversation he paid for is open", () => {
  /** When he said yes, so that NOW is exactly the moment her silence earns his fee back. */
  const YES = addDays(NOW, -REFUND_IF_SILENT_DAYS);

  /**
   * Neha introduced herself to Kabir, and he said yes at YES and paid. Her
   * opening line came before his yes; `herReplyAt` adds a message from her
   * after it.
   */
  async function kabirPaidForNeha(herReplyAt?: Date) {
    const db = await createTestDb();
    const neha = await makeAsker(db, { name: "Neha" });
    const kabir = await makeAnswerer(db, { name: "Kabir" });
    const question = await makeQuestion(db, neha.id, { openedAt: addDays(YES, -3) });
    const answer = await makeAnswer(db, question.id, kabir.id, {
      createdAt: addDays(YES, -3),
      readAt: addDays(YES, -2),
      decision: "introduce",
      decidedAt: addDays(YES, -2),
    });
    const introduction = await makeIntroduction(db, answer, neha.id, {
      status: "open",
      createdAt: addDays(YES, -1),
      respondedAt: YES,
      feeBasis: "paid",
    });
    await db.insert(orders).values({ userId: kabir.id, introductionId: introduction.id, amountInr: INTRODUCTION_FEE_INR, createdAt: YES });
    await db.insert(messages).values({ introductionId: introduction.id, senderId: neha.id, body: "I liked your answer.", createdAt: addDays(YES, -1) });
    if (herReplyAt) {
      await db.insert(messages).values({ introductionId: introduction.id, senderId: neha.id, body: "Hello.", createdAt: herReplyAt });
    }
    return { db, neha, kabir };
  }

  it(`returns his fee in the deletion itself once ${REFUND_IF_SILENT_DAYS} days have passed since his yes with no word from her`, async () => {
    const { db, kabir } = await kabirPaidForNeha();

    expect(await deleteMyAccount(db, kabir.id, NOW)).toEqual({ ok: true, deleted: true });

    // The order is kept for the accounts, linked to nobody, and refunded.
    expect(await db.select().from(orders)).toEqual([
      expect.objectContaining({
        userId: null,
        introductionId: null,
        status: "refunded",
        refundedAt: NOW,
        refundReason: REFUND_REASONS.silentForDays,
      }),
    ]);
    expect(await settleRefunds(db, addDays(NOW, 1))).toBe(0);
    expect((await db.select().from(orders))[0]).toMatchObject({ status: "refunded", refundedAt: NOW });
  });

  it("returns nothing when he deletes it a day before those days are up, or after she wrote since his yes", async () => {
    const cases = [
      { why: "a day early", herReplyAt: undefined, deleteAt: addDays(NOW, -1) },
      { why: "she wrote", herReplyAt: addDays(YES, 1), deleteAt: NOW },
    ];
    for (const { why, herReplyAt, deleteAt } of cases) {
      const { db, kabir } = await kabirPaidForNeha(herReplyAt);

      expect(await deleteMyAccount(db, kabir.id, deleteAt), why).toEqual({ ok: true, deleted: true });

      expect(await db.select().from(orders), why).toEqual([
        expect.objectContaining({ userId: null, introductionId: null, status: "paid", refundedAt: null, refundReason: null }),
      ]);
      expect(await settleRefunds(db, addDays(NOW, 30)), why).toBe(0);
    }
  });

  it("gives up a refund that only a later review could have given: his report still waiting returns nothing, then or when upheld", async () => {
    // She wrote after his yes, so her silence earned him nothing.
    const { db, neha, kabir } = await kabirPaidForNeha(addDays(YES, 1));
    const founder = await makeAccount(db, { role: "founder" });
    const [introduction] = await db.select({ id: introductions.id }).from(introductions);
    const filed = await reportMember(
      db,
      kabir.id,
      { subjectId: neha.id, introductionId: introduction.id, category: "asked_for_money", details: "" },
      addDays(YES, 2),
    );
    if (!filed.ok) throw new Error("the report should have been accepted");

    await deleteMyAccount(db, kabir.id, NOW);
    expect((await db.select().from(orders))[0]).toMatchObject({ status: "paid", refundedAt: null });

    // The introduction went with his account, so upholding the report finds no fee to return.
    expect(await resolveReport(db, founder.id, filed.reportId, "warned", addHours(NOW, 1))).toMatchObject({ ok: true, refundedInr: 0 });
    expect((await db.select().from(orders))[0]).toMatchObject({ status: "paid", refundedAt: null });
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
