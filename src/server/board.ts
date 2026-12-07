import "server-only";

import { and, count, eq, gt, isNotNull, lte } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { cityName } from "@/config/options";
import { REPORT_PERIODS_DAYS } from "@/config/rules";
import type { Db } from "@/db";
import { answers, introductions, members, orders, questions } from "@/db/schema";
import { roughValue } from "@/lib/rough";
import { addDays, hoursBetween, startOfDayInIndia } from "@/lib/time";

import { cityNumbers, type CityNumbers } from "./places";

/**
 * The Board: the public page of a city's real numbers.
 *
 * A person deciding whether to join should see how lopsided the city is, how
 * many answers are actually read and how long that takes, before giving an
 * email address. So every figure here is counted from rows, for a stated past
 * period. Nothing is a forecast and nothing is a constant: an empty city shows
 * zeros and blanks, never an invented number.
 *
 * Anyone can look at the Board as often as they like, so no figure may move
 * the moment one person acts. Questions are counted up to now: a question is
 * put in front of answerers as soon as it is asked, so its count says nothing
 * private. Everything else describes what particular people did (read,
 * introduced, said yes, paid, met), and is counted up to the end of the last
 * whole day in India. A day's acts then arrive together the next morning, and
 * nobody can watch the page to see that a batch of answers was passed in one
 * tap, or whether a particular yes was paid for. The page also rounds the
 * counts it shows (src/lib/rough.ts).
 */

/** The two periods every report covers: the last week and the last four weeks. */
export const [WEEK, MONTH] = REPORT_PERIODS_DAYS;

/** The moment up to which what people did is counted: the end of the last whole day in India. */
export function countedUpTo(now: Date): Date {
  return startOfDayInIndia(now);
}

/**
 * The middle value of a list (the mean of the middle two when the list has
 * an even length). Null for an empty list, because "nothing happened" must
 * never be shown as zero.
 *
 * The median is used instead of the average because a few very lucky or very
 * slow cases would otherwise paint a picture nobody actually lives.
 */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** "Happened after `since`, and not after `now`": the period every figure is counted for. */
export function inPeriod(column: AnyPgColumn, since: Date, now: Date) {
  return and(gt(column, since), lte(column, now));
}

export type PeriodStats = {
  /** How many days back the figures look. */
  days: number;
  questions: number;
  answers: number;
  answersRead: number;
  /** Between 0 and 1. Null when no answers were written, so there is nothing to take a share of. */
  shareRead: number | null;
  /** From an answer being written to it being read. Null when none was read. */
  medianHoursToRead: number | null;
  introductions: number;
  /** Introductions the answerer said yes to. */
  saidYes: number;
  /** Introductions where at least one of the two said they met, whatever block came after (see `periodStats`). */
  firstMeetings: number;
  /** Null when no answers were written. */
  introductionsPerAnswer: number | null;
};

/** True when a moment is known and falls at or before `upTo`. */
function byThen(at: Date | null, upTo: Date): boolean {
  return at !== null && at <= upTo;
}

/**
 * What happened in a city over the last `days` days.
 *
 * Each count is of things that began in the period: questions opened,
 * answers written (and how many of those have been read since), and
 * introductions made. Questions are counted up to `now`; everything else
 * covers the `days` days up to the end of the last whole day, and counts only
 * what had happened by then (see the top of this file).
 */
export async function periodStats(db: Db, city: string, days: number, now: Date): Promise<PeriodStats> {
  const upTo = countedUpTo(now);
  const from = addDays(upTo, -days);

  const [asked] = await db
    .select({ n: count() })
    .from(questions)
    .where(and(eq(questions.city, city), inPeriod(questions.openedAt, addDays(now, -days), now)));

  const written = await db
    .select({ createdAt: answers.createdAt, readAt: answers.readAt })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .where(and(eq(questions.city, city), inPeriod(answers.createdAt, from, upTo)));

  const made = await db
    .select({
      respondedAt: introductions.respondedAt,
      feeBasis: introductions.feeBasis,
      metAskerAt: introductions.metAskerAt,
      metAnswererAt: introductions.metAnswererAt,
    })
    .from(introductions)
    .innerJoin(questions, eq(introductions.questionId, questions.id))
    .where(and(eq(questions.city, city), inPeriod(introductions.createdAt, from, upTo)));

  const hoursToRead: number[] = [];
  for (const answer of written) {
    if (answer.readAt !== null && answer.readAt <= upTo) hoursToRead.push(hoursBetween(answer.createdAt, answer.readAt));
  }

  return {
    days,
    questions: asked.n,
    answers: written.length,
    answersRead: hoursToRead.length,
    shareRead: written.length === 0 ? null : hoursToRead.length / written.length,
    medianHoursToRead: median(hoursToRead),
    introductions: made.length,
    // Stepping back also sets `respondedAt`. The fee basis is written only at
    // his yes, so the two together mean the conversation did open, even if it
    // has ended since.
    saidYes: made.filter((row) => byThen(row.respondedAt, upTo) && row.feeBasis !== null).length,
    // Either word counts, whatever block came after it. Someone blocked after
    // an ordinary goodbye keeps the We met button, so as not to be told of the
    // block (`mayMarkMetOn`, introductions.ts). Anyone can read this figure,
    // and his Readout gives it exactly, so leaving his word out would
    // tell him of the block all the same. If she blocked him from her question
    // page, beside an answer he wrote without being told who asked, it would
    // also tell him that the question was hers. The Books, which only the
    // founder reads, do leave his word out (books.ts).
    firstMeetings: made.filter((row) => byThen(row.metAskerAt, upTo) || byThen(row.metAnswererAt, upTo)).length,
    introductionsPerAnswer: written.length === 0 ? null : made.length / written.length,
  };
}

export type BoardMoney = {
  /** Everything charged in the period, whether or not it was later given back. */
  paidInr: number;
  /** How much of that has been refunded so far. */
  refundedInr: number;
  keptInr: number;
  /** Introductions said yes to in the period that cost the answerer nothing (his first, or a waiver). */
  introductionsFree: number;
  introductionsPaid: number;
};

/**
 * The money in a city over the last `days` days up to the end of the last
 * whole day: a payment, or a refund, shows the next morning among that day's.
 *
 * An order belongs to the city of the member who paid it. An order left
 * behind by a deleted account no longer says whose it was, so it is left out
 * of the city's Board (it stays in the founder's accounts).
 */
async function moneyFor(db: Db, city: string, days: number, now: Date): Promise<BoardMoney> {
  const upTo = countedUpTo(now);
  const from = addDays(upTo, -days);

  const charged = await db
    .select({ amountInr: orders.amountInr, status: orders.status, refundedAt: orders.refundedAt })
    .from(orders)
    .innerJoin(members, eq(orders.userId, members.userId))
    .where(and(eq(members.city, city), inPeriod(orders.createdAt, from, upTo)));

  let paidInr = 0;
  let refundedInr = 0;
  for (const order of charged) {
    paidInr += order.amountInr;
    if (order.status === "refunded" && byThen(order.refundedAt, upTo)) refundedInr += order.amountInr;
  }

  // Free and paid are read from the introduction itself, which records why it
  // cost nothing, so the count does not depend on a zero-rupee order existing.
  const accepted = await db
    .select({ feeBasis: introductions.feeBasis })
    .from(introductions)
    .innerJoin(questions, eq(introductions.questionId, questions.id))
    .where(
      and(eq(questions.city, city), isNotNull(introductions.feeBasis), inPeriod(introductions.respondedAt, from, upTo)),
    );
  const introductionsPaid = accepted.filter((row) => row.feeBasis === "paid").length;

  return {
    paidInr,
    refundedInr,
    keptInr: paidInr - refundedInr,
    introductionsFree: accepted.length - introductionsPaid,
    introductionsPaid,
  };
}

export type TypicalAnswerer = {
  /** Medians across every answerer with a place, including those who wrote nothing. Null when nobody has a place. */
  answersWritten: number | null;
  answersRead: number | null;
  introductions: number | null;
  /** The share of answerers with a place who received at least one introduction. Between 0 and 1, or null. */
  shareWithAnIntroduction: number | null;
};

/**
 * The month of the answerer in the middle of the city.
 *
 * Published so that a man who was not chosen, or who is waiting for a place,
 * can compare himself with the ordinary case instead of the luckiest one. It
 * counts everyone who has a place, not only the active ones, because leaving
 * out the quiet members would flatter the figure.
 */
async function typicalAnswererFor(db: Db, city: string, days: number, now: Date): Promise<TypicalAnswerer> {
  // What they did, up to the end of the last whole day, like the rest of the Board.
  const upTo = countedUpTo(now);
  const since = addDays(upTo, -days);
  const withAPlace = and(
    eq(members.city, city),
    eq(members.status, "active"),
    eq(members.canAnswer, true),
    isNotNull(members.admittedAt),
  );

  const admitted = await db.select({ userId: members.userId }).from(members).where(withAPlace);
  const tally = new Map(admitted.map((row) => [row.userId, { written: 0, read: 0, introductions: 0 }]));

  const theirAnswers = await db
    .select({ answererId: answers.answererId, readAt: answers.readAt })
    .from(answers)
    .innerJoin(members, eq(members.userId, answers.answererId))
    .where(and(withAPlace, inPeriod(answers.createdAt, since, upTo)));
  for (const answer of theirAnswers) {
    const mine = tally.get(answer.answererId);
    if (!mine) continue;
    mine.written += 1;
    if (byThen(answer.readAt, upTo)) mine.read += 1;
  }

  const theirIntroductions = await db
    .select({ answererId: introductions.answererId })
    .from(introductions)
    .innerJoin(members, eq(members.userId, introductions.answererId))
    .where(and(withAPlace, inPeriod(introductions.createdAt, since, upTo)));
  for (const introduction of theirIntroductions) {
    const mine = tally.get(introduction.answererId);
    if (mine) mine.introductions += 1;
  }

  const everyone = [...tally.values()];
  return {
    answersWritten: median(everyone.map((one) => one.written)),
    answersRead: median(everyone.map((one) => one.read)),
    introductions: median(everyone.map((one) => one.introductions)),
    shareWithAnIntroduction:
      everyone.length === 0 ? null : everyone.filter((one) => one.introductions > 0).length / everyone.length,
  };
}

export type Board = {
  city: string;
  cityName: string;
  /** Exact, for the arithmetic of the week's turns; the page shows the counts of people only roughly. */
  numbers: CityNumbers;
  /**
   * Every active answerer, with a place or waiting, for each asker, worked
   * out from the rough counts the page shows, so that it moves no more than
   * they do. One decimal. Null when there are no askers.
   */
  answerersPerAsker: number | null;
  /** The end of the last whole day in India: what people did is counted up to here. */
  countedUpTo: Date;
  periods: { week: PeriodStats; month: PeriodStats };
  /** The last 28 days. */
  money: BoardMoney;
  /** The last 28 days. */
  typicalAnswerer: TypicalAnswerer;
};

/** Everything the Board shows for one city. Public: it contains counts only, never a person. */
export async function getBoard(db: Db, city: string, now: Date): Promise<Board> {
  const numbers = await cityNumbers(db, city, now);
  // The waiting are counted too: leaving them out would make the city look
  // more balanced than it is to the very people deciding whether to join it.
  const answerers = roughValue(numbers.admittedAnswerers) + roughValue(numbers.waitingAnswerers);
  const askers = roughValue(numbers.askers);

  return {
    city,
    cityName: cityName(city),
    numbers,
    answerersPerAsker: askers === 0 ? null : Math.round((answerers / askers) * 10) / 10,
    countedUpTo: countedUpTo(now),
    periods: {
      week: await periodStats(db, city, WEEK, now),
      month: await periodStats(db, city, MONTH, now),
    },
    money: await moneyFor(db, city, MONTH, now),
    typicalAnswerer: await typicalAnswererFor(db, city, MONTH, now),
  };
}
