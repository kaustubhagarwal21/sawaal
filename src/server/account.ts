import "server-only";

import { asc, count, eq, inArray, or } from "drizzle-orm";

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

import { recordEvent } from "./notices";
import { fail, type Result } from "./result";
import { subjectRefFor } from "./safety";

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
    return {
      myRole: iAsked ? ("asker" as const) : ("answerer" as const),
      withFirstName: nameOf.get(iAsked ? row.answererId : row.askerId) ?? null,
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
  };
}

export type MyData = NonNullable<Awaited<ReturnType<typeof exportMyData>>>;

/**
 * Deletes a member's account and everything attached to it, for good. Always
 * pass the signed-in member's id.
 *
 * Deleting the account row removes the profile, photo, sessions, consents,
 * questions, answers, introductions, messages, blocks and notices with it:
 * the database is set up so that they cannot exist without their owner.
 *
 * Two things are kept, with the link to the person cleared, and the privacy
 * page says so:
 *   - orders, because accounts of money received must survive;
 *   - reports about this person, which keep only a hash reference, so that
 *     deleting an account is not a way to escape a review.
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

  const removed = await db.transaction(async (tx) => {
    // The reference was written when each report was filed. Writing it again
    // here costs nothing and makes sure it is right before the id disappears.
    await tx.update(reports).set({ subjectRef: subjectRefFor(userId) }).where(eq(reports.subjectId, userId));
    return tx.delete(users).where(eq(users.id, userId)).returning({ id: users.id });
  });
  if (removed.length === 0) return fail("not_found", "We could not find that account.");

  // Counted for the founder's page, with nothing that says whose account it was.
  await recordEvent(db, { type: "account_deleted", now });
  return { ok: true, deleted: true };
}
