import "server-only";

import { and, desc, eq, inArray, or } from "drizzle-orm";

import { KEEP_DAYS } from "@/config/rules";
import type { Decision, IntroductionStatus } from "@/config/options";
import type { Db } from "@/db";
import { answers, blocks, introductions, members, profileViews, questions, users } from "@/db/schema";
import { addDays } from "@/lib/time";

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

/**
 * Does an answer still let the asker read its writer's profile?
 * Yes while she has not decided (and the answer has not timed out), while
 * she is keeping it (for a limited time), and while an introduction that came
 * from it is alive. Not after a pass, and not after an introduction has ended.
 */
export function answerOpensProfile(
  answer: { decision: Decision | null; decidedAt: Date | null; slotReturnedAt: Date | null },
  introductionStatus: IntroductionStatus | null,
  now: Date,
): boolean {
  if (introductionStatus !== null) return LIVE.includes(introductionStatus);
  if (answer.decision === null) return answer.slotReturnedAt === null;
  if (answer.decision === "keep") return answer.decidedAt !== null && addDays(answer.decidedAt, KEEP_DAYS) > now;
  return false;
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
        inArray(introductions.status, LIVE),
      ),
    );
  if (introduced.some((row) => row.status === "open")) return "full";

  // 2. Did the subject answer one of the viewer's questions?
  const answered = await db
    .select({
      decision: answers.decision,
      decidedAt: answers.decidedAt,
      slotReturnedAt: answers.slotReturnedAt,
      introductionStatus: introductions.status,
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
  if (viewerId === subjectId) return;
  await db.insert(profileViews).values({ viewerId, subjectId, at: now });
}

/** One line of the "Seen by" list. */
export type SeenByEntry = {
  viewerId: string;
  /**
   * Null when the viewer is someone whose question I answered and who has not
   * introduced herself. She can read my profile; I must not learn who she is.
   */
  viewerName: string | null;
  reason: "i_answered" | "i_introduced_myself";
  access: "intro" | "full";
  since: Date;
  questionText: string;
  answerId: string;
  /** Present when there is an introduction that could be withdrawn or closed. */
  introductionId: string | null;
  /** The last time this person actually opened my profile, if ever. */
  lastOpenedAt: Date | null;
};

/**
 * The mirror of `profileAccess`: everyone who can see my profile right now,
 * and why. A new asker's list is empty, and the product says so on her first
 * screen: "Seen by 0 people".
 */
export async function whoCanSeeMe(db: Db, userId: string, now: Date): Promise<SeenByEntry[]> {
  if (!(await isShowable(db, userId))) return [];
  const entries: SeenByEntry[] = [];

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
      introductionStatus: introductions.status,
    })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .innerJoin(users, eq(users.id, questions.askerId))
    .leftJoin(introductions, eq(introductions.answerId, answers.id))
    .where(eq(answers.answererId, userId));

  for (const row of myAnswers) {
    if (!answerOpensProfile(row, row.introductionStatus, now)) continue;
    const introduced = row.introductionStatus !== null;
    entries.push({
      viewerId: row.askerId,
      viewerName: introduced ? row.askerName : null,
      reason: "i_answered",
      access: "full",
      since: row.createdAt,
      questionText: row.questionText,
      answerId: row.answerId,
      introductionId: row.introductionId,
      lastOpenedAt: null,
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
    .where(and(eq(introductions.askerId, userId), inArray(introductions.status, LIVE)));

  for (const row of myIntroductions) {
    entries.push({
      viewerId: row.answererId,
      viewerName: row.answererName,
      reason: "i_introduced_myself",
      access: row.status === "open" ? "full" : "intro",
      since: row.createdAt,
      questionText: row.questionText,
      answerId: row.answerId,
      introductionId: row.introductionId,
      lastOpenedAt: null,
    });
  }

  // Leave out anyone who could not actually load the profile (blocked, suspended, paused).
  const visible: SeenByEntry[] = [];
  for (const entry of entries) {
    if ((await profileAccess(db, entry.viewerId, userId, now)) === "none") continue;
    const opened = await db
      .select({ at: profileViews.at })
      .from(profileViews)
      .where(and(eq(profileViews.viewerId, entry.viewerId), eq(profileViews.subjectId, userId)))
      .orderBy(desc(profileViews.at))
      .limit(1);
    visible.push({ ...entry, lastOpenedAt: opened[0]?.at ?? null });
  }

  return visible.sort((a, b) => b.since.getTime() - a.since.getTime());
}
