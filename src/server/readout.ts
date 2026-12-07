import "server-only";

import { and, eq, lte } from "drizzle-orm";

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

/** One of his answers that a reader tagged, with who read it, which is used only to count readers. */
export type TaggedAnswer = { answerId: string; askerId: string; createdAt: Date; tags: readonly AnswerTag[] };

/**
 * His tagged answers, oldest first, cut into blocks that each hold the tags
 * of at least `TAG_SUPPRESSION_MIN` different readers. The last block, still
 * filling, is left out.
 *
 * Only whole blocks are ever shown. A new tagged answer joins the unfinished
 * block, so it shows only together with answers read by enough other people,
 * even when its reader was already among those shown; and the totals move a
 * whole block at a time. Looking before and after a "read" notice therefore
 * never shows what that one reader said.
 */
export function wholeTagBlocks(tagged: readonly TaggedAnswer[]): TaggedAnswer[][] {
  const oldestFirst = [...tagged].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.answerId.localeCompare(b.answerId),
  );
  const blocks: TaggedAnswer[][] = [];
  let filling: TaggedAnswer[] = [];
  let readers = new Set<string>();
  for (const answer of oldestFirst) {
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
 * answers all fall in the last `TAG_LOOKBACK_DAYS` (an old block drops out
 * whole, for the same reason). Null until there is such a block: with fewer
 * readers, a man read by one or two people could work out who said what.
 */
async function tagCounts(db: Db, answererId: string, now: Date): Promise<TagCount[] | null> {
  const since = addDays(now, -TAG_LOOKBACK_DAYS);

  const written = await db
    .select({ answerId: answers.id, askerId: questions.askerId, createdAt: answers.createdAt, tags: answers.tags })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .where(and(eq(answers.answererId, answererId), lte(answers.createdAt, now)));

  const blocks = wholeTagBlocks(written.filter((answer) => answer.tags.length > 0));
  const shown = blocks.filter((block) => block.every((answer) => answer.createdAt > since)).flat();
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
