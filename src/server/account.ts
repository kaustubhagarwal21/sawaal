import "server-only";

import { and, asc, count, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";

import type { Db } from "@/db";
import {
  answers,
  avoidList,
  consents,
  introductions,
  memberPhotos,
  members,
  messages,
  orders,
  outbox,
  questions,
  reports,
  users,
} from "@/db/schema";

import { liveIntroductionAt } from "./lapses";
import { recordEvent } from "./notices";
import { REFUND_REASONS, refundIntroductionFee, refundWhenAnswererEnds } from "./refunds";
import { fail, type Result } from "./result";
import { introductionNamesHer, subjectRefFor, tellIntroductionEnded } from "./safety";
import { writeTombstone } from "./tombstones";

/**
 * A member's two rights over their own data: to see all of it, and to have
 * it deleted.
 */

/** Only the first name of the other person in a conversation is ever exported. */
function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? "";
}

/**
 * Everything held about one member, as one plain object the member can
 * download. Always pass the signed-in member's id.
 *
 * It is their data and nobody else's, so several things are left out on
 * purpose:
 *   - what an asker decided about their answers, and her tags. An answerer
 *     only ever learns that an answer was read, and an export must not be a
 *     way round that.
 *   - why an introduction ended, unless they ended it themselves. Otherwise
 *     a blocked person would find the word "blocked" in the file.
 *   - other people's words (messages, questions' answers) and anything about
 *     them beyond a first name the member has already been shown.
 *   - what was decided about people they reported, and the flag that hides a
 *     profile while a report about them is reviewed.
 *   - the password hash and the avoid list, which is stored only as hashes
 *     and cannot be shown back.
 *
 * Returns null when there is no such account.
 */
export async function exportMyData(db: Db, userId: string, now: Date) {
  const [account] = await db
    .select({ email: users.email, displayName: users.displayName, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!account) return null;

  const [profile] = await db
    .select({
      memberCode: members.memberCode,
      gender: members.gender,
      seeking: members.seeking,
      birthYear: members.birthYear,
      city: members.city,
      homeState: members.homeState,
      languages: members.languages,
      intent: members.intent,
      roleTitle: members.roleTitle,
      degree: members.degree,
      college: members.college,
      gradYear: members.gradYear,
      showCollege: members.showCollege,
      employer: members.employer,
      aboutWeekend: members.aboutWeekend,
      aboutSurprise: members.aboutSurprise,
      aboutLookingFor: members.aboutLookingFor,
      verification: members.verification,
      verifiedAt: members.verifiedAt,
      singleDeclaredAt: members.singleDeclaredAt,
      canAsk: members.canAsk,
      canAnswer: members.canAnswer,
      admittedAt: members.admittedAt,
      status: members.status,
      lockedOutUntil: members.lockedOutUntil,
      hideFromCollege: members.hideFromCollege,
      hideFromEmployer: members.hideFromEmployer,
      hideFromHomeState: members.hideFromHomeState,
      createdAt: members.createdAt,
    })
    .from(members)
    .where(eq(members.userId, userId))
    .limit(1);

  const [photo] = await db
    .select({ contentType: memberPhotos.contentType, data: memberPhotos.data, updatedAt: memberPhotos.updatedAt })
    .from(memberPhotos)
    .where(eq(memberPhotos.userId, userId))
    .limit(1);

  const [avoided] = await db.select({ n: count() }).from(avoidList).where(eq(avoidList.ownerId, userId));

  const consentHistory = await db
    .select({ item: consents.item, granted: consents.granted, noticeVersion: consents.noticeVersion, at: consents.at })
    .from(consents)
    .where(eq(consents.userId, userId))
    .orderBy(asc(consents.at), asc(consents.id));

  const asked = await db
    .select({
      text: questions.text,
      cardId: questions.cardId,
      city: questions.city,
      minAge: questions.minAge,
      maxAge: questions.maxAge,
      intents: questions.intents,
      requireSharedLanguage: questions.requireSharedLanguage,
      requireSameHomeState: questions.requireSameHomeState,
      showLanguagesInStub: questions.showLanguagesInStub,
      status: questions.status,
      openedAt: questions.openedAt,
      closedAt: questions.closedAt,
    })
    .from(questions)
    .where(eq(questions.askerId, userId))
    .orderBy(asc(questions.openedAt));

  // No decision, no decision date and no tags: see the note above.
  const written = await db
    .select({
      questionText: questions.text,
      text: answers.text,
      pasted: answers.pasted,
      createdAt: answers.createdAt,
      readAt: answers.readAt,
      followupText: answers.followupText,
      followupAskedAt: answers.followupAskedAt,
      followupReply: answers.followupReply,
      followupRepliedAt: answers.followupRepliedAt,
      slotReturnedAt: answers.slotReturnedAt,
    })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .where(eq(answers.answererId, userId))
    .orderBy(asc(answers.createdAt));

  const mine = await db
    .select({
      id: introductions.id,
      askerId: introductions.askerId,
      answererId: introductions.answererId,
      questionText: questions.text,
      openingLine: introductions.openingLine,
      status: introductions.status,
      createdAt: introductions.createdAt,
      respondedAt: introductions.respondedAt,
      feeBasis: introductions.feeBasis,
      endedAt: introductions.endedAt,
      endedBy: introductions.endedBy,
      endReason: introductions.endReason,
      metAskerAt: introductions.metAskerAt,
      metAnswererAt: introductions.metAnswererAt,
    })
    .from(introductions)
    .innerJoin(questions, eq(questions.id, introductions.questionId))
    .where(or(eq(introductions.askerId, userId), eq(introductions.answererId, userId)))
    .orderBy(asc(introductions.createdAt));

  const otherIds = [...new Set(mine.map((row) => (row.askerId === userId ? row.answererId : row.askerId)))];
  const others =
    otherIds.length === 0
      ? []
      : await db.select({ id: users.id, displayName: users.displayName }).from(users).where(inArray(users.id, otherIds));
  const nameOf = new Map(others.map((other) => [other.id, firstName(other.displayName)]));

  const sent = await db
    .select({ introductionId: messages.introductionId, body: messages.body, createdAt: messages.createdAt })
    .from(messages)
    .where(eq(messages.senderId, userId))
    .orderBy(asc(messages.id));

  const conversations = mine.map((row) => {
    const iAsked = row.askerId === userId;
    const endedByMe = row.endedBy === userId;
    // The other person's first name only where the member's own list of
    // introductions shows it: always to her, who chose to introduce herself;
    // to him, while the introduction is going or once he replied to it
    // (`introductionNamesHer`). One she withdrew, or that lapsed, before he
    // replied leaves her nameless on his screens, and so it does here.
    const named = iAsked || introductionNamesHer(row, now);
    return {
      myRole: iAsked ? ("asker" as const) : ("answerer" as const),
      withFirstName: named ? (nameOf.get(iAsked ? row.answererId : row.askerId) ?? null) : null,
      questionText: row.questionText,
      // The opening line is the asker's own words, and the fee is the answerer's own business.
      openingLine: iAsked ? row.openingLine : null,
      feeBasis: iAsked ? null : row.feeBasis,
      status: row.status,
      createdAt: row.createdAt,
      respondedAt: row.respondedAt,
      endedAt: row.endedAt,
      endedByMe,
      endReason: endedByMe ? row.endReason : null,
      iSaidWeMetAt: iAsked ? row.metAskerAt : row.metAnswererAt,
      myMessages: sent
        .filter((message) => message.introductionId === row.id)
        .map((message) => ({ body: message.body, createdAt: message.createdAt })),
    };
  });

  const paid = await db
    .select({
      amountInr: orders.amountInr,
      status: orders.status,
      method: orders.method,
      createdAt: orders.createdAt,
      refundedAt: orders.refundedAt,
      refundReason: orders.refundReason,
    })
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(asc(orders.createdAt));

  // Not the action taken: that concerns the other person.
  const filed = await db
    .select({
      category: reports.category,
      details: reports.details,
      status: reports.status,
      createdAt: reports.createdAt,
      resolvedAt: reports.resolvedAt,
    })
    .from(reports)
    .where(eq(reports.reporterId, userId))
    .orderBy(asc(reports.createdAt));

  const notices = await db
    .select({
      subject: outbox.subject,
      body: outbox.body,
      link: outbox.link,
      createdAt: outbox.createdAt,
      readAt: outbox.readAt,
    })
    .from(outbox)
    .where(eq(outbox.toUserId, userId))
    .orderBy(asc(outbox.createdAt), asc(outbox.id));

  return {
    exportedAt: now,
    account,
    profile: profile ?? null,
    photo: photo ?? null,
    avoidListEntries: avoided.n,
    consents: consentHistory,
    questions: asked,
    answers: written,
    introductions: conversations,
    orders: paid,
    reportsFiled: filed,
    notices,
    // Not data held about them, but what deleting the account would leave behind, so the file answers that too.
    keptIfYouDeleteThisAccount: [...KEPT_AFTER_DELETION],
  };
}

export type MyData = NonNullable<Awaited<ReturnType<typeof exportMyData>>>;

/**
 * What survives a deletion, returned in every export. The account page's own
 * list (`STAYS` in account-view.ts) and the privacy page say the same; the
 * event-log line is the account page's, word for word.
 */
export const KEPT_AFTER_DELETION = [
  "Reports about you, with a hashed reference in place of your account, so that leaving is not a way out of a review.",
  "Reports you made, without your name, so that the person you reported is still reviewed.",
  "Payment records, with the link to you cleared, because accounts must add up.",
  "Lines in the event log, with the link to you cleared. Each notes something that happened and when, such as an answer being written, never the words of a question, answer or message. It is the record of how the service has been used, and that record should not change because someone left.",
  "If you verified with an eLitmus record: under that record's candidate id, whether your membership was suspended, the blocks between you and others, whether your free first introduction and this year's waiver were used, and any lockout still running. If you join again with the same record, these carry over; after a suspension, joining again is refused.",
] as const;

/**
 * Why a fee goes back when the person he reported in that introduction
 * deletes her account before the report is reviewed (see `deleteMyAccount`).
 * The terms list this case among the refunds ("Refunds" in
 * src/content/docs/terms.ts). Like every refund reason (refunds.ts), it says
 * why the money came back and not how anything ended. Read beside the terms
 * it tells him that she deleted her account, which he can already see: the
 * introduction leaves his list with her account.
 */
export const REFUND_FOR_A_REPORT_WAITING = "Your report about this introduction was still waiting for review.";

/**
 * Deletes a member's account and everything attached to it, for good. Always
 * pass the signed-in member's id.
 *
 * Deleting the account row removes the profile, photo, sessions, consents,
 * questions, answers, introductions, messages, blocks and notices with it:
 * the database is set up so that they cannot exist without their owner.
 *
 * Before that, in the same transaction, the few things that must outlive the
 * account are written down (`KEPT_AFTER_DELETION`):
 *   - every fee paid to talk to her in a conversation that is still open
 *     goes back: the conversation disappears for him too;
 *   - so does the fee of an introduction she began, whatever its state, if
 *     the man who paid it reported her in it and the report is still waiting
 *     for review. Upholding the report would have returned it, but once the
 *     introduction is gone the review can no longer find the fee;
 *   - when the man who paid is the one leaving, his fee for a conversation
 *     still open goes back only if her silence had already earned it back
 *     (`refundWhenAnswererEnds`), as when he closes it. Leaving is his own
 *     choice, but it must not cost him a refund he was owed, and once the
 *     introduction is gone the job that pays such refunds can no longer find it.
 *     A report he made about her in it that is still waiting returns nothing:
 *     paying on a report nobody has upheld would let anyone buy a fee back
 *     with a report and a deletion, so leaving gives up a refund that only a
 *     later review could have given;
 *   - the people she was introduced to keep their own history of fees: if
 *     one of them used his free first introduction or his waiver on her, his
 *     member row now says so, as the introduction that showed it is going;
 *   - if she verified with an eLitmus record, its tombstone (tombstones.ts);
 *   - reports about her keep only a hash reference.
 * Orders are kept with the link to the person cleared. Afterwards everyone
 * whose introduction with her was still going is told, in the same neutral
 * words a block or a suspension uses, that it has ended.
 *
 * A demo persona is refused. Every visitor signs in to the same few personas,
 * and the demo can put a persona's activity back but cannot bring back a
 * deleted account, so one visitor would be taking it from everyone after them.
 */
export async function deleteMyAccount(
  db: Db,
  userId: string,
  now: Date,
): Promise<Result<{ deleted: true }, "not_found" | "demo_account">> {
  const [account] = await db.select({ isDemo: users.isDemo }).from(users).where(eq(users.id, userId)).limit(1);
  if (!account) return fail("not_found", "We could not find that account.");
  if (account.isDemo) {
    return fail(
      "demo_account",
      "This is a shared demo account, so it cannot be deleted. An account you create for yourself can be deleted at any time.",
    );
  }

  const outcome = await db.transaction(async (tx) => {
    // Reports about her are held first, before any introduction, the order
    // the founder's review takes them in, so the two never wait on each other
    // and a review deciding one of them at this moment is seen here.
    const waiting = await tx
      .select({ introductionId: reports.introductionId, reporterId: reports.reporterId })
      .from(reports)
      .where(and(eq(reports.subjectId, userId), ne(reports.status, "resolved")))
      .for("update");

    const live = await tx
      .select({
        id: introductions.id,
        askerId: introductions.askerId,
        answererId: introductions.answererId,
        status: introductions.status,
        feeBasis: introductions.feeBasis,
        respondedAt: introductions.respondedAt,
      })
      .from(introductions)
      .where(and(or(eq(introductions.askerId, userId), eq(introductions.answererId, userId)), liveIntroductionAt(now)))
      .for("update");
    for (const introduction of live) {
      if (introduction.askerId === userId) {
        if (introduction.status === "open" && introduction.feeBasis === "paid") {
          await refundIntroductionFee(tx, introduction.id, REFUND_REASONS.endedEarly, now);
        }
      } else {
        const refundReason = await refundWhenAnswererEnds(tx, introduction, now);
        if (refundReason !== null) await refundIntroductionFee(tx, introduction.id, refundReason, now);
      }
    }
    // Only an order still paid is ever touched, so a fee returned above (or
    // by anything earlier) is never returned a second time.
    for (const introductionId of await feesPaidByHerReporters(tx, userId, waiting)) {
      await refundIntroductionFee(tx, introductionId, REFUND_FOR_A_REPORT_WAITING, now);
    }

    await carryFeeHistoryOfOthers(tx, userId);
    const subjectRef = subjectRefFor(userId);
    await writeTombstone(tx, userId, subjectRef, now);
    // The reference was written when each report was filed. Writing it again
    // here costs nothing and makes sure it is right before the id disappears.
    await tx.update(reports).set({ subjectRef }).where(eq(reports.subjectId, userId));

    const removed = await tx.delete(users).where(eq(users.id, userId)).returning({ id: users.id });
    const others = live.map((introduction) =>
      introduction.askerId === userId ? introduction.answererId : introduction.askerId,
    );
    return { deleted: removed.length > 0, others: [...new Set(others)] };
  });
  if (!outcome.deleted) return fail("not_found", "We could not find that account.");

  for (const other of outcome.others) await tellIntroductionEnded(db, other, now);
  // A line in the event log, with nothing that says whose account it was. No
  // figure is counted from it and nothing reads it back: it is kept only as
  // part of the record of how the service has been used.
  await recordEvent(db, { type: "account_deleted", now });
  return { ok: true, deleted: true };
}

/**
 * The introductions whose fee goes back because a report about the member
 * being deleted is still waiting: reports made in an introduction she began
 * (she introduced herself, so the person who paid is not the one she wronged,
 * which is when an upheld report returns the fee: see `resolveReport`), by
 * the man on the other side of it, who paid. Whether anything is still paid
 * is for `refundIntroductionFee` to find.
 */
async function feesPaidByHerReporters(
  tx: Db,
  userId: string,
  waiting: readonly { introductionId: string | null; reporterId: string | null }[],
): Promise<string[]> {
  const named = waiting.flatMap(({ introductionId, reporterId }) =>
    introductionId !== null && reporterId !== null ? [{ introductionId, reporterId }] : [],
  );
  if (named.length === 0) return [];
  const begun = await tx
    .select({ id: introductions.id, answererId: introductions.answererId })
    .from(introductions)
    .where(
      and(
        inArray(introductions.id, [...new Set(named.map((report) => report.introductionId))]),
        eq(introductions.askerId, userId),
      ),
    );
  return begun
    .filter((introduction) =>
      named.some((report) => report.introductionId === introduction.id && report.reporterId === introduction.answererId),
    )
    .map((introduction) => introduction.id);
}

/** A moment as a query parameter, or null, typed for a timestamp column. */
function momentParam(date: Date | null) {
  return sql`${date === null ? null : date.toISOString()}::timestamptz`;
}

/** The earlier of two moments, or whichever one is known. */
function earlierOf(a: Date | null, b: Date | null): Date | null {
  if (a === null || b === null) return a ?? b;
  return a < b ? a : b;
}

/** The later of two moments, or whichever one is known. */
function laterOf(a: Date | null, b: Date | null): Date | null {
  if (a === null || b === null) return a ?? b;
  return a > b ? a : b;
}

/**
 * Whether a man has used his free first introduction, and when he last used
 * his yearly waiver, is read from his introductions. Those made to him by the
 * member being deleted are about to disappear with her account, so what they
 * show is written on his own row first. Otherwise her leaving would give him
 * a second free introduction or a second waiver in a year.
 *
 * He may have said yes to her more than once, on different questions, so all
 * of his yeses to her are put together before anything is written: his first
 * yes dates the free one, and his latest waiver dates the yearly one. Each is
 * then merged with what his row already holds, in the update itself: the
 * first-yes date can only move earlier and the waiver date only later, and
 * neither is ever cleared. (Postgres's `least` and `greatest` skip a null, so
 * a date on one side alone is kept as it is.) Writing row by row from values
 * read beforehand would let a later row put back what an earlier one had just
 * written.
 */
async function carryFeeHistoryOfOthers(tx: Db, userId: string): Promise<void> {
  const yeses = await tx
    .select({
      answererId: introductions.answererId,
      feeBasis: introductions.feeBasis,
      respondedAt: introductions.respondedAt,
    })
    .from(introductions)
    .where(
      and(
        eq(introductions.askerId, userId),
        isNotNull(introductions.feeBasis),
        isNotNull(introductions.respondedAt),
      ),
    );

  const byAnswerer = new Map<string, { firstYes: Date | null; lastWaiver: Date | null }>();
  for (const yes of yeses) {
    if (yes.respondedAt === null || yes.answererId === userId) continue;
    const seen = byAnswerer.get(yes.answererId) ?? { firstYes: null, lastWaiver: null };
    byAnswerer.set(yes.answererId, {
      firstYes: earlierOf(seen.firstYes, yes.respondedAt),
      lastWaiver: yes.feeBasis === "waiver" ? laterOf(seen.lastWaiver, yes.respondedAt) : seen.lastWaiver,
    });
  }

  // One write per man, in a fixed order, so that two deletions running at
  // once lock the rows they share in the same order and never wait on each other.
  const inOrder = [...byAnswerer].sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [answererId, { firstYes, lastWaiver }] of inOrder) {
    await tx
      .update(members)
      .set({
        firstFreeUsedAt: sql`least(${members.firstFreeUsedAt}, ${momentParam(firstYes)})`,
        waiverUsedAt: sql`greatest(${members.waiverUsedAt}, ${momentParam(lastWaiver)})`,
      })
      .where(eq(members.userId, answererId));
  }
}
