import "server-only";

import { and, eq, isNotNull } from "drizzle-orm";

import { ANSWER_TAGS, type AnswerTag } from "@/config/options";
import { TAG_LOOKBACK_DAYS, TAG_SUPPRESSION_MIN } from "@/config/rules";
import type { Db } from "@/db";
import { answers, introductions, profileViews, questions } from "@/db/schema";
import { inTen, shareWithNone } from "@/lib/odds";
import { addDays } from "@/lib/time";

import { MONTH, WEEK, inPeriod, periodStats, type PeriodStats } from "./board";
import { findMember, isActive } from "./facts";
import { answersUsedThisWeek, cityNumbers, waitingPosition } from "./places";

/**
 * The Readout: an answerer's private weekly report.
 *
 * On most dating apps a man who hears nothing cannot tell whether he was
 * unlucky or doing something wrong, and the silence is what makes people pay
 * for boosts. Here he is shown what happened to his answers beside what
 * happened to everyone's, and told plainly how common his result is.
 *
 * Two things must never appear in it:
 *   - whether an answer was kept or passed. He learns only that it was read.
 *   - anything that identifies an asker. Askers are looked up below only to
 *     count them; no id, name or question text is returned.
 * It is not a score, and nobody else can see it.
 */

/** How far back the tags look; the value lives in the rules. Re-exported for older callers. */
export { TAG_LOOKBACK_DAYS };

export type MyPeriod = {
  /** Answers he wrote in the period. */
  written: number;
  /** How many of those have been read. */
  read: number;
  /** How many of those were followed by the asker opening his profile. */
  profilesOpened: number;
  /** How many of those drew a follow-up question. */
  followupsReceived: number;
  /** Introductions made to him in the period. */
  introductions: number;
  /** How many of those he said yes to. */
  saidYes: number;
};

export type Luck = {
  /** His answers in the last four weeks. */
  answers: number;
  /** The city's introductions per answer over the same four weeks. */
  cityRate: number;
  /** The share of people who would have had no introduction after that many answers at that rate. */
  shareWithNone: number;
  /** The same share in words, for example "about 6 in 10". */
  inTen: string;
};

export type TagCount = { tag: AnswerTag; count: number };

export type Readout = {
  place: { admitted: boolean; position: number | null };
  allowance: { perWeek: number; usedThisWeek: number };
  mine: { week: MyPeriod; month: MyPeriod };
  city: { week: PeriodStats; month: PeriodStats };
  /** Null when there is nothing to base it on. */
  luck: Luck | null;
  /** Null until enough different readers have tagged his answers. */
  tags: TagCount[] | null;
};

async function myPeriod(db: Db, answererId: string, days: number, now: Date): Promise<MyPeriod> {
  const since = addDays(now, -days);

  const written = await db
    .select({
      createdAt: answers.createdAt,
      readAt: answers.readAt,
      followupAskedAt: answers.followupAskedAt,
      askerId: questions.askerId,
    })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .where(and(eq(answers.answererId, answererId), inPeriod(answers.createdAt, since, now)));

  const views = await db
    .select({ viewerId: profileViews.viewerId, at: profileViews.at })
    .from(profileViews)
    .where(eq(profileViews.subjectId, answererId));

  // An answer led to his profile being opened if the person who asked that
  // question opened it at any time from the moment he answered.
  const profilesOpened = written.filter((answer) =>
    views.some((view) => view.viewerId === answer.askerId && view.at >= answer.createdAt),
  ).length;

  const received = await db
    .select({ respondedAt: introductions.respondedAt, feeBasis: introductions.feeBasis })
    .from(introductions)
    .where(and(eq(introductions.answererId, answererId), inPeriod(introductions.createdAt, since, now)));

  return {
    written: written.length,
    read: written.filter((answer) => answer.readAt !== null).length,
    profilesOpened,
    followupsReceived: written.filter((answer) => answer.followupAskedAt !== null).length,
    introductions: received.length,
    // The fee basis is written only at his yes (see periodStats).
    saidYes: received.filter((row) => row.respondedAt !== null && row.feeBasis !== null).length,
  };
}

/**
 * One of his answers that a reader tagged and has decided on, with who read
 * it (used only to count readers) and when she first decided on it.
 */
export type TaggedAnswer = { answerId: string; askerId: string; decidedAt: Date; tags: readonly AnswerTag[] };

/**
 * When a reader first decided on an answer: a keep, a pass or introducing
 * herself. Both dates are written at that moment. `readAt` is never written
 * again, while `decidedAt` is moved on when she introduces herself to an
 * answer she had kept, so the earlier of the two is the first decision.
 */
function firstDecisionAt(answer: { readAt: Date | null; decidedAt: Date | null }): Date | null {
  const { readAt, decidedAt } = answer;
  if (readAt === null || decidedAt === null) return readAt ?? decidedAt;
  return readAt < decidedAt ? readAt : decidedAt;
}

/**
 * His tagged answers in the order their readers first decided on them, cut
 * into blocks that each hold the tags of at least `TAG_SUPPRESSION_MIN`
 * different readers. The last block, still filling, is left out. Answers
 * decided at the same moment are taken in the order of their ids.
 *
 * Only whole blocks are ever shown, and a block once shown never changes:
 *   - only decided answers count, and her tags are fixed once she decides
 *     (answers.ts refuses a later change), so nothing in a block can move;
 *   - a first decision is dated with the moment it is made, which is later
 *     than every decision already stored, so a newly decided answer always
 *     joins the unfinished block, however long ago he wrote it. Ordering by
 *     when he wrote it would let one reader's late decision on an older
 *     answer cut the blocks afresh and show her tags beside a "read" notice.
 * A tag on an answer she has not decided on yet is held until she does, and
 * then shows only together with the tags of enough other readers, even when
 * she was already among those shown. Looking before and after a "read"
 * notice therefore never shows what that one reader said.
 */
export function wholeTagBlocks(tagged: readonly TaggedAnswer[]): TaggedAnswer[][] {
  const inDecisionOrder = [...tagged].sort(
    (a, b) =>
      a.decidedAt.getTime() - b.decidedAt.getTime() ||
      (a.answerId < b.answerId ? -1 : a.answerId > b.answerId ? 1 : 0),
  );
  const blocks: TaggedAnswer[][] = [];
  let filling: TaggedAnswer[] = [];
  let readers = new Set<string>();
  for (const answer of inDecisionOrder) {
    filling.push(answer);
    readers.add(answer.askerId);
    if (readers.size >= TAG_SUPPRESSION_MIN) {
      blocks.push(filling);
      filling = [];
      readers = new Set();
    }
  }
  return blocks;
}

/**
 * How readers described his answers, in total, from the whole blocks whose
 * answers were all decided in the last `TAG_LOOKBACK_DAYS` (an old block
 * drops out whole, for the same reason). Null until there is such a block:
 * with fewer readers, a man read by one or two people could work out who
 * said what.
 */
async function tagCounts(db: Db, answererId: string, now: Date): Promise<TagCount[] | null> {
  const since = addDays(now, -TAG_LOOKBACK_DAYS);

  const decided = await db
    .select({
      answerId: answers.id,
      askerId: questions.askerId,
      readAt: answers.readAt,
      decidedAt: answers.decidedAt,
      tags: answers.tags,
    })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .where(and(eq(answers.answererId, answererId), isNotNull(answers.decision)));

  const tagged: TaggedAnswer[] = [];
  for (const answer of decided) {
    const decidedAt = firstDecisionAt(answer);
    if (decidedAt === null || decidedAt > now || answer.tags.length === 0) continue;
    tagged.push({ answerId: answer.answerId, askerId: answer.askerId, decidedAt, tags: answer.tags });
  }

  const blocks = wholeTagBlocks(tagged);
  const shown = blocks.filter((block) => block.every((answer) => answer.decidedAt > since)).flat();
  if (shown.length === 0) return null;

  const counts: TagCount[] = ANSWER_TAGS.map((tag) => ({
    tag,
    count: shown.filter((answer) => answer.tags.includes(tag)).length,
  }));
  // Most used first. Sorting keeps the list's own order for ties, so the result is the same every time.
  return counts.filter((entry) => entry.count > 0).sort((a, b) => b.count - a.count);
}

/**
 * A member's own Readout. Always pass the signed-in member's id: there is no
 * way to ask for someone else's.
 *
 * Null for anyone who is not an active answerer. A man still waiting for a
 * place does get one: it tells him where he stands and what the city did.
 */
export async function getReadout(db: Db, answererId: string, now: Date): Promise<Readout | null> {
  const member = await findMember(db, answererId);
  if (!isActive(member) || !member.canAnswer) return null;

  const numbers = await cityNumbers(db, member.city, now);
  const mine = {
    week: await myPeriod(db, answererId, WEEK, now),
    month: await myPeriod(db, answererId, MONTH, now),
  };
  const city = {
    week: await periodStats(db, member.city, WEEK, now),
    month: await periodStats(db, member.city, MONTH, now),
  };

  // Luck from signal: if one answer in nine leads to an introduction across
  // the city, most people with four answers have had none, and he should know
  // that before concluding anything about himself.
  const cityRate = city.month.introductionsPerAnswer;
  let luck: Luck | null = null;
  if (cityRate !== null && mine.month.written > 0) {
    const share = shareWithNone(cityRate, mine.month.written);
    luck = { answers: mine.month.written, cityRate, shareWithNone: share, inTen: inTen(share) };
  }

  return {
    place: { admitted: member.admittedAt !== null, position: await waitingPosition(db, answererId) },
    allowance: { perWeek: numbers.allowance, usedThisWeek: await answersUsedThisWeek(db, answererId, now) },
    mine,
    city,
    luck,
    tags: await tagCounts(db, answererId, now),
  };
}
