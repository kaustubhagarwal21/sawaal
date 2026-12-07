import "server-only";

import { and, desc, eq, gte, or } from "drizzle-orm";

import { KEEP_DAYS, UNREAD_RETURN_DAYS } from "@/config/rules";
import type { Decision, IntroductionStatus } from "@/config/options";
import type { Db } from "@/db";
import { answers, blocks, introductions, members, profileViews, questions, users } from "@/db/schema";
import { wasTakenBack, type ReturnFacts } from "@/lib/answer-return";
import { isId } from "@/lib/ids";
import { addDays } from "@/lib/time";

import { introductionStatusAt, liveIntroductionAt } from "./lapses";

/**
 * THE RULE THIS PRODUCT RESTS ON.
 *
 * Nobody is listed and nobody can browse. A member's profile is visible to
 * another member only through a deliberate act of its owner:
 *
 *   - answering that member's question (the asker may then read the profile
 *     of the person who wrote to her), or
 *   - introducing yourself to them (he may then see a little of her, and the
 *     rest once he has said yes).
 *
 * Every page, photo and chat header that shows a person goes through
 * `profileAccess`. There is no other way to load someone's profile.
 */

/**
 * none   nothing may be shown
 * intro  she has introduced herself and he has not yet said yes: first name,
 *        age, photo, city, her three lines. Not what she does or where she is from.
 * full   the whole profile
 * self   it is your own
 */
export type ProfileAccess = "none" | "intro" | "full" | "self";

const LIVE: IntroductionStatus[] = ["offered", "open"];

type AnswerState = { decision: Decision | null; decidedAt: Date | null; slotReturnedAt: Date | null; createdAt: Date };

/**
 * Has an answer gone back to its writer unread? Once it has waited
 * `UNREAD_RETURN_DAYS` with no decision it has, whether or not the job that
 * writes `slotReturnedAt` (returnUnreadSlots) has run yet: what anyone sees
 * must not depend on when that job last ran.
 *
 * An answer its writer took back did not go back unread, even though the
 * same column marks it (`howAnswerReturned`, src/lib/answer-return.ts): it is
 * shown as taken back, and its slot stays used.
 */
export function wentBackUnread(answer: ReturnFacts, now: Date): boolean {
  if (answer.decision !== null || wasTakenBack(answer)) return false;
  return answer.slotReturnedAt !== null || addDays(answer.createdAt, UNREAD_RETURN_DAYS) <= now;
}

/**
 * Whether nothing more can be done with an answer: it went back to its writer
 * unread, or he took it back. Every act of hers on an answer (a keep, a pass,
 * a tag, a follow-up, introducing herself) is refused once this is true, and
 * an answer for which it is true no longer waits for her decision.
 */
export function outOfHerHands(answer: ReturnFacts, now: Date): boolean {
  return wasTakenBack(answer) || wentBackUnread(answer, now);
}

/**
 * Does an answer still let the asker read its writer's profile?
 *
 * Not once its writer has taken it back ("Stop showing my profile to this
 * person"), decided or not: from that moment it shows her nothing of him.
 * Otherwise, with an introduction that came from it: while that introduction
 * is offered or open. Before she has decided: until the answer goes back to
 * its writer unread. Once she has decided, keep or pass alike: until
 * `KEEP_DAYS` after the decision. Keep and pass end at the same moment on
 * purpose. The writer's Seen-by list mirrors this rule, and an honest list
 * must not tell him which of the two she chose.
 *
 * (An answer is never taken back while an introduction through it names her
 * to him: then he knows who she is, so Block blocks her and "Stop showing my
 * profile" changes nothing. See `blockByAnswer` and `takeBackAnswer`.)
 */
export function answerOpensProfile(answer: AnswerState, introductionStatus: IntroductionStatus | null, now: Date): boolean {
  if (wasTakenBack(answer)) return false;
  if (introductionStatus !== null) return LIVE.includes(introductionStatus);
  if (answer.decision === null) return !wentBackUnread(answer, now);
  return answer.decidedAt !== null && addDays(answer.decidedAt, KEEP_DAYS) > now;
}

/**
 * When the view an answer opens will end as things stand, for the Seen-by
 * line. Null while an introduction is alive: it lasts as long as that does.
 * Never later than the moment its writer took it back.
 */
function answerViewEnds(
  answer: AnswerState & { createdAt: Date },
  introductionStatus: IntroductionStatus | null,
): Date | null {
  if (wasTakenBack(answer)) return answer.slotReturnedAt;
  if (introductionStatus !== null) return null;
  if (answer.decision === null) return addDays(answer.createdAt, UNREAD_RETURN_DAYS);
  return answer.decidedAt === null ? null : addDays(answer.decidedAt, KEEP_DAYS);
}

/** Seen by names people by first name only. Kept here because profiles.ts already depends on this file. */
function firstNameOf(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? "";
}

export async function isBlockedEitherWay(db: Db, a: string, b: string): Promise<boolean> {
  const rows = await db
    .select({ blockerId: blocks.blockerId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)),
        and(eq(blocks.blockerId, b), eq(blocks.blockedId, a)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** A member whose profile may be shown at all: joined, not paused, not suspended, not hidden for review. */
async function isShowable(db: Db, userId: string): Promise<boolean> {
  const rows = await db
    .select({ status: members.status, hidden: members.hiddenPendingReview })
    .from(members)
    .where(eq(members.userId, userId))
    .limit(1);
  return rows.length > 0 && rows[0].status === "active" && !rows[0].hidden;
}

/** How much of `subjectId`'s profile `viewerId` may see right now. */
export async function profileAccess(db: Db, viewerId: string, subjectId: string, now: Date): Promise<ProfileAccess> {
  // The subject's id comes from a page address or a photo link that anyone can type.
  if (!isId(viewerId) || !isId(subjectId)) return "none";
  if (viewerId === subjectId) return "self";
  if (await isBlockedEitherWay(db, viewerId, subjectId)) return "none";
  // A suspended or paused viewer sees nobody; a suspended, paused or hidden subject is seen by nobody.
  if (!(await isShowable(db, viewerId)) || !(await isShowable(db, subjectId))) return "none";

  // 1. Did the subject introduce themselves to the viewer?
  const introduced = await db
    .select({ status: introductions.status })
    .from(introductions)
    .where(
      and(
        eq(introductions.askerId, subjectId),
        eq(introductions.answererId, viewerId),
        // An offer whose time ran out shows her to him no longer, written down or not.
        liveIntroductionAt(now),
      ),
    );
  if (introduced.some((row) => row.status === "open")) return "full";

  // 2. Did the subject answer one of the viewer's questions?
  const answered = await db
    .select({
      decision: answers.decision,
      decidedAt: answers.decidedAt,
      slotReturnedAt: answers.slotReturnedAt,
      createdAt: answers.createdAt,
      introductionStatus: introductionStatusAt(now),
    })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .leftJoin(introductions, eq(introductions.answerId, answers.id))
    .where(and(eq(answers.answererId, subjectId), eq(questions.askerId, viewerId)));
  if (answered.some((row) => answerOpensProfile(row, row.introductionStatus, now))) return "full";

  return introduced.length > 0 ? "intro" : "none";
}

export async function canViewProfile(db: Db, viewerId: string, subjectId: string, now: Date): Promise<boolean> {
  return (await profileAccess(db, viewerId, subjectId, now)) !== "none";
}

/** Notes that a profile was opened. Shown to its owner in their "Seen by" list. */
export async function recordProfileView(db: Db, viewerId: string, subjectId: string, now: Date): Promise<void> {
  if (viewerId === subjectId || !isId(viewerId) || !isId(subjectId)) return;
  await db.insert(profileViews).values({ viewerId, subjectId, at: now });
}

/** One line of the "Seen by" list. */
export type SeenByEntry = {
  /** Stable and unique within the list, and made only of my own records, so it says nothing about the viewer. */
  key: string;
  /**
   * Null unless that person has introduced herself to me or I introduced
   * myself to them. Someone whose question I answered, and who has not
   * introduced herself, can read my profile; I must not learn who she is.
   */
  viewerId: string | null;
  /** A first name only, and null exactly when `viewerId` is. */
  viewerName: string | null;
  reason: "i_answered" | "i_introduced_myself";
  access: "intro" | "full";
  since: Date;
  /** When the view ends as things stand; null while it lasts as long as an introduction does. */
  until: Date | null;
  questionText: string;
  answerId: string;
  /** Present when there is an introduction that could be withdrawn or closed. */
  introductionId: string | null;
  /**
   * The last time this person opened my profile since this line began. Always
   * null on a line that does not name its viewer: someone opens a profile, not
   * a question, so one shared time on two of her lines would tell me that both
   * questions came from the same person.
   */
  lastOpenedAt: Date | null;
};

/** A line before the checks: the viewer's id is needed to check and date it, and is dropped unless they are named. */
type Candidate = Omit<SeenByEntry, "viewerId" | "lastOpenedAt"> & { viewer: string; named: boolean };

/**
 * When `viewerId` last opened `subjectId`'s profile, counting only opens at or
 * after `since`. An open from before the line began belongs to an earlier
 * chapter between the two (another question, an introduction that ended) and
 * says nothing about this one.
 */
async function lastOpenedSince(db: Db, viewerId: string, subjectId: string, since: Date): Promise<Date | null> {
  const opened = await db
    .select({ at: profileViews.at })
    .from(profileViews)
    .where(
      and(eq(profileViews.viewerId, viewerId), eq(profileViews.subjectId, subjectId), gte(profileViews.at, since)),
    )
    .orderBy(desc(profileViews.at))
    .limit(1);
  return opened[0]?.at ?? null;
}

/**
 * The mirror of `profileAccess`: everyone who can see my profile right now,
 * why, and until when. A new asker's list is empty, and the product says so
 * on her first screen: "Seen by 0 people".
 *
 * Exact for every line that names its viewer. A line that does not (someone
 * whose question I answered and who has not introduced herself) follows only
 * my answer and her decision on it, so it may outlast her access while she is
 * out of view or after a block: see the note at the end.
 */
export async function whoCanSeeMe(db: Db, userId: string, now: Date): Promise<SeenByEntry[]> {
  if (!isId(userId) || !(await isShowable(db, userId))) return [];
  const entries: Candidate[] = [];

  // People whose questions I answered.
  const myAnswers = await db
    .select({
      answerId: answers.id,
      createdAt: answers.createdAt,
      decision: answers.decision,
      decidedAt: answers.decidedAt,
      slotReturnedAt: answers.slotReturnedAt,
      questionText: questions.text,
      askerId: questions.askerId,
      askerName: users.displayName,
      introductionId: introductions.id,
      introductionStatus: introductionStatusAt(now),
    })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .innerJoin(users, eq(users.id, questions.askerId))
    .leftJoin(introductions, eq(introductions.answerId, answers.id))
    .where(eq(answers.answererId, userId));

  for (const row of myAnswers) {
    if (!answerOpensProfile(row, row.introductionStatus, now)) continue;
    // Past the check above, an introduction on this answer is a live one: she has introduced herself.
    const introduced = row.introductionStatus !== null;
    entries.push({
      key: `answer:${row.answerId}`,
      viewer: row.askerId,
      named: introduced,
      viewerName: introduced ? firstNameOf(row.askerName) : null,
      reason: "i_answered",
      access: "full",
      since: row.createdAt,
      until: answerViewEnds(row, row.introductionStatus),
      questionText: row.questionText,
      answerId: row.answerId,
      introductionId: row.introductionId,
    });
  }

  // People I introduced myself to.
  const myIntroductions = await db
    .select({
      introductionId: introductions.id,
      status: introductions.status,
      createdAt: introductions.createdAt,
      answerId: introductions.answerId,
      answererId: introductions.answererId,
      answererName: users.displayName,
      questionText: questions.text,
    })
    .from(introductions)
    .innerJoin(users, eq(users.id, introductions.answererId))
    .innerJoin(questions, eq(questions.id, introductions.questionId))
    .where(and(eq(introductions.askerId, userId), liveIntroductionAt(now)));

  for (const row of myIntroductions) {
    entries.push({
      key: `introduction:${row.introductionId}`,
      viewer: row.answererId,
      named: true,
      viewerName: firstNameOf(row.answererName),
      reason: "i_introduced_myself",
      access: row.status === "open" ? "full" : "intro",
      since: row.createdAt,
      until: null,
      questionText: row.questionText,
      answerId: row.answerId,
      introductionId: row.introductionId,
    });
  }

  // Leave out anyone named who could not actually load the profile (blocked,
  // suspended, paused, hidden for review). A line that names nobody is not
  // checked against its viewer: it lasts until the end its answer gives it,
  // whatever becomes of her. Were it to go when she pauses, is hidden, or a
  // block is made between us, it would go at the same moment as the line and
  // the conversation of someone I know by name exactly when the question was
  // hers, and tell me who asked it. The price is that such a line can outlast
  // her access, which errs towards listing someone who can no longer see me,
  // never towards leaving out someone who can. My own standing was checked at
  // the top.
  const visible: SeenByEntry[] = [];
  for (const { viewer, named, ...entry } of entries) {
    if (named && (await profileAccess(db, viewer, userId, now)) === "none") continue;
    visible.push({
      ...entry,
      viewerId: named ? viewer : null,
      viewerName: named ? entry.viewerName : null,
      lastOpenedAt: named ? await lastOpenedSince(db, viewer, userId, entry.since) : null,
    });
  }

  return visible.sort((a, b) => b.since.getTime() - a.since.getTime());
}
