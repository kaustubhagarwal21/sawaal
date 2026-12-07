import "server-only";

import { and, eq, gt, isNull, lte } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { FeeBasis, OrderStatus } from "@/config/options";
import { ANSWERS_PER_QUESTION, QUESTION_OPEN_DAYS, REPORT_PERIODS_DAYS, WEEK_DAYS } from "@/config/rules";
import { PILOT_MEASURES, type MeasureDefinition, type PilotMeasureId } from "@/content/books";
import type { Db } from "@/db";
import { answers, blocks, introductions, members, messages, orders, questions } from "@/db/schema";
import { addDays } from "@/lib/time";

import { respondByFor } from "./introductions";
import { fail, type Result } from "./result";
import { isFounder } from "./safety";

/**
 * The Books: the founder's own account of the pilot.
 *
 * Three things, all counted from rows and all bounded by the moment passed
 * in, so that the demo's clock (and a test) can ask what the Books said at
 * any time. Nothing is read from a stored total.
 *
 *   ledger    money taken and given back, and what each yes cost
 *   funnel    how far members got, step by step
 *   measures  the numbers the pilot is judged on, each against its threshold
 *
 * The thresholds and the words around them live in src/content/books.ts.
 */

/** The ledger's recent period: the Board's four weeks. */
const RECENT_DAYS = REPORT_PERIODS_DAYS[1];

export type Money = { count: number; inr: number };

export type LedgerPeriod = {
  /** How many days back the period reaches; null for all time. */
  days: number | null;
  /** Fees charged in the period, whether or not they were given back later. */
  paid: Money;
  /** Fees given back in the period, whenever they were charged. */
  refunded: Money;
  /** Charged less given back, in the period. */
  keptInr: number;
  /** Introductions said yes to in the period, by what the yes cost. */
  yeses: { firstFree: number; waived: number; paid: number };
  /**
   * Fees paid by accounts that have since been deleted. The order is kept, as
   * any record of money taken must be, but it no longer says whose it was or
   * which city it came from, so it is reported beside the city's figures
   * rather than inside them.
   */
  fromDeletedAccounts: { paid: Money; refunded: Money };
};

export type FunnelStepId =
  | "joined"
  | "askers"
  | "askedOnce"
  | "questions"
  | "answered"
  | "filled"
  | "introduced"
  | "introductions"
  | "saidYes"
  | "askerWrote"
  | "met";

export type FunnelStep = {
  id: FunnelStepId;
  label: string;
  count: number;
  /**
   * The step this one is a part of, which its share is taken of. Null for a
   * step that starts counting something new (questions, introductions), where
   * a share would mean nothing.
   */
  of: FunnelStepId | null;
  /** Between 0 and 1. Null when there is nothing to divide by. */
  share: number | null;
};

export type PilotMeasure = MeasureDefinition & {
  /** A count, or a share between 0 and 1. Null for a share with nothing to divide by. */
  value: number | null;
  /** Null when there is no value to judge. */
  onRightSide: boolean | null;
};

export type Books = {
  city: string;
  ledger: { recent: LedgerPeriod; allTime: LedgerPeriod };
  funnel: FunnelStep[];
  measures: PilotMeasure[];
};

/** Null, never zero, when there is nothing to divide by: "no data" is not "none of them". */
function shareOf(part: number, whole: number): number | null {
  return whole === 0 ? null : part / whole;
}

/** Did this happen, by `now`? */
function by(at: Date | null, now: Date): boolean {
  return at !== null && at <= now;
}

// ------------------------------------------------------------- the reading

type OrderRow = { amountInr: number; status: OrderStatus; createdAt: Date; refundedAt: Date | null };

/**
 * Everything the Books count for one city, read once. Each read stops at
 * `now`; what has a second date (a yes, a refund, a "we met") is checked
 * against `now` again where it is counted.
 */
async function readCity(db: Db, city: string, now: Date) {
  const people = await db
    .select({
      userId: members.userId,
      status: members.status,
      canAsk: members.canAsk,
      verifiedAt: members.verifiedAt,
      createdAt: members.createdAt,
    })
    .from(members)
    .where(and(eq(members.city, city), lte(members.createdAt, now)));

  const asked = await db
    .select({ id: questions.id, askerId: questions.askerId, openedAt: questions.openedAt, closedAt: questions.closedAt })
    .from(questions)
    .where(and(eq(questions.city, city), lte(questions.openedAt, now)));

  const written = await db
    .select({ questionId: answers.questionId, createdAt: answers.createdAt, tags: answers.tags })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .where(and(eq(questions.city, city), lte(questions.openedAt, now), lte(answers.createdAt, now)));

  // With the block each of the two made, if any, for `countsAsMeeting`. There
  // is at most one block each way between two people, so each introduction
  // is still one row.
  const herBlock = alias(blocks, "her_block");
  const hisBlock = alias(blocks, "his_block");
  const made = await db
    .select({
      id: introductions.id,
      questionId: introductions.questionId,
      createdAt: introductions.createdAt,
      respondedAt: introductions.respondedAt,
      feeBasis: introductions.feeBasis,
      endedAt: introductions.endedAt,
      metAskerAt: introductions.metAskerAt,
      metAnswererAt: introductions.metAnswererAt,
      blockedByAskerAt: herBlock.at,
      blockedByAnswererAt: hisBlock.at,
    })
    .from(introductions)
    .innerJoin(questions, eq(questions.id, introductions.questionId))
    .leftJoin(herBlock, and(eq(herBlock.blockerId, introductions.askerId), eq(herBlock.blockedId, introductions.answererId)))
    .leftJoin(hisBlock, and(eq(hisBlock.blockerId, introductions.answererId), eq(hisBlock.blockedId, introductions.askerId)))
    .where(and(eq(questions.city, city), lte(introductions.createdAt, now)));

  // Her opening line is written before his yes, so only a message she sent
  // after it counts as taking up the conversation.
  const takenUp = await db
    .selectDistinct({ introductionId: messages.introductionId })
    .from(messages)
    .innerJoin(introductions, eq(introductions.id, messages.introductionId))
    .innerJoin(questions, eq(questions.id, introductions.questionId))
    .where(
      and(
        eq(questions.city, city),
        eq(messages.senderId, introductions.askerId),
        gt(messages.createdAt, introductions.respondedAt),
        lte(messages.createdAt, now),
      ),
    );

  const orderColumns = {
    amountInr: orders.amountInr,
    status: orders.status,
    createdAt: orders.createdAt,
    refundedAt: orders.refundedAt,
  };
  // An order belongs to the city of the member who paid it, as on the Board.
  const cityOrders: OrderRow[] = await db
    .select(orderColumns)
    .from(orders)
    .innerJoin(members, eq(members.userId, orders.userId))
    .where(and(eq(members.city, city), lte(orders.createdAt, now)));
  const orphanOrders: OrderRow[] = await db
    .select(orderColumns)
    .from(orders)
    .where(and(isNull(orders.userId), lte(orders.createdAt, now)));

  return {
    people,
    asked,
    written,
    made,
    takenUp: new Set(takenUp.map((row) => row.introductionId)),
    cityOrders,
    orphanOrders,
  };
}

type City = Awaited<ReturnType<typeof readCity>>;
type Person = City["people"][number];
type Question = City["asked"][number];
type Introduction = City["made"][number];

// ------------------------------------------------------- shared definitions

/** Finished joining: past the joining steps, which cannot be done without verifying. */
function finishedJoining(person: Person, now: Date): boolean {
  return person.status !== "onboarding" && by(person.verifiedAt, now);
}

/** He said yes by `now`. Stepping back also records a response; only a yes records what it cost. */
function saidYes(introduction: Introduction, now: Date): boolean {
  return introduction.feeBasis !== null && by(introduction.respondedAt, now);
}

/**
 * The Books count a first meeting by `now` when either of the two said they
 * met before any block between them, whoever made it.
 *
 * After an ordinary goodbye, the one who was blocked keeps the We met button,
 * because taking it away would tell them of the block (`mayMarkMetOn`,
 * introductions.ts). Their word is kept, but it never reaches the screen of
 * the one who blocked, who would not stand behind it, so the founder's count
 * leaves it out. A word given before the block counts, and goes on counting.
 *
 * The Board counts that word all the same (`periodStats`, board.ts): anyone
 * can read the Board, the one who was blocked included, and a public figure
 * that left the word out would tell them of the block. Only the founder
 * reads the Books.
 */
function countsAsMeeting(introduction: Introduction, now: Date): boolean {
  const blockedAt = [introduction.blockedByAskerAt, introduction.blockedByAnswererAt].filter(
    (at): at is Date => at !== null,
  );
  const saidBeforeAnyBlock = (at: Date | null): boolean => {
    if (at === null || at > now) return false;
    return blockedAt.every((block) => at < block);
  };
  return saidBeforeAnyBlock(introduction.metAskerAt) || saidBeforeAnyBlock(introduction.metAnswererAt);
}

/**
 * Introductions whose outcome is known: answered either way, or left
 * unanswered until the time to respond ran out (whether or not the job that
 * marks a lapse has run yet). One that was withdrawn or ended before the
 * time ran out never had an answer, so it is left out rather than counted
 * against him.
 */
function hadItsAnswer(introduction: Introduction, now: Date): boolean {
  if (by(introduction.respondedAt, now)) return true;
  const respondBy = respondByFor(introduction.createdAt);
  if (respondBy >= now) return false;
  return introduction.endedAt === null || introduction.endedAt >= respondBy;
}

/**
 * Answers per question: those written by `now` (the reading stops there) and
 * while the question still took answers.
 */
function answersInTime(city: City): Map<string, number> {
  const openedAt = new Map(city.asked.map((question) => [question.id, question.openedAt]));
  const counts = new Map<string, number>();
  for (const answer of city.written) {
    const opened = openedAt.get(answer.questionId);
    if (opened === undefined || answer.createdAt > addDays(opened, QUESTION_OPEN_DAYS)) continue;
    counts.set(answer.questionId, (counts.get(answer.questionId) ?? 0) + 1);
  }
  return counts;
}

/**
 * A question is finished with when it takes no more answers: she closed it,
 * it filled, or its days ran out. Shares of questions are taken of these
 * only, because a question posted an hour ago has not yet had its chance.
 */
function noLongerTakingAnswers(question: Question, filled: boolean, now: Date): boolean {
  return filled || by(question.closedAt, now) || addDays(question.openedAt, QUESTION_OPEN_DAYS) <= now;
}

// ------------------------------------------------------------------ ledger

function ledgerFor(city: City, days: number | null, now: Date): LedgerPeriod {
  const since = days === null ? null : addDays(now, -days);
  const inPeriod = (at: Date | null) => by(at, now) && (since === null || (at as Date) > since);
  const money = (rows: OrderRow[]): Money => ({
    count: rows.length,
    inr: rows.reduce((total, row) => total + row.amountInr, 0),
  });
  // Each order is counted when it happened: a charge in the period it was
  // paid, a refund in the period it was given back.
  const charged = (rows: OrderRow[]) => money(rows.filter((row) => inPeriod(row.createdAt)));
  const givenBack = (rows: OrderRow[]) => money(rows.filter((row) => row.status === "refunded" && inPeriod(row.refundedAt)));

  const paid = charged(city.cityOrders);
  const refunded = givenBack(city.cityOrders);

  const yeses = city.made.filter((introduction) => saidYes(introduction, now) && inPeriod(introduction.respondedAt));
  const costing = (basis: FeeBasis) => yeses.filter((introduction) => introduction.feeBasis === basis).length;

  return {
    days,
    paid,
    refunded,
    keptInr: paid.inr - refunded.inr,
    yeses: { firstFree: costing("first_free"), waived: costing("waiver"), paid: costing("paid") },
    fromDeletedAccounts: { paid: charged(city.orphanOrders), refunded: givenBack(city.orphanOrders) },
  };
}

// ------------------------------------------------------------------ funnel

const FUNNEL_LABELS: Record<FunnelStepId, string> = {
  joined: "Members who finished joining",
  askers: "Askers who finished joining",
  askedOnce: "Askers who have posted a question",
  questions: "Questions posted",
  answered: "Questions that got at least one answer",
  filled: `Questions that filled, with ${ANSWERS_PER_QUESTION} answers`,
  introduced: "Questions that led to an introduction",
  introductions: "Introductions made",
  saidYes: "Introductions answered yes",
  askerWrote: "Conversations in which the asker wrote after the yes",
  met: 'Introductions where either of them said "we met" before any block between them',
};

function funnelFor(city: City, inTime: Map<string, number>, now: Date): FunnelStep[] {
  const joined = city.people.filter((person) => finishedJoining(person, now));
  const askers = joined.filter((person) => person.canAsk);
  const askedBy = new Set(city.asked.map((question) => question.askerId));
  const introducedQuestions = new Set(city.made.map((introduction) => introduction.questionId));

  const answered = city.asked.filter((question) => (inTime.get(question.id) ?? 0) > 0);
  const yeses = city.made.filter((introduction) => saidYes(introduction, now));
  // Unlike the Board, a word that they met given at or after a block between the two is not counted.
  const metBy = (introduction: Introduction) => countsAsMeeting(introduction, now);

  // Apart from the steps that start counting something new, each step is a
  // part of the step named beside it, so no share can pass 100%. A question
  // can lead to an introduction without filling, so that step is a part of
  // "answered", not of "filled"; and two people can say they met only once a
  // yes has opened the conversation, so that step is a part of "saidYes".
  const counts: [FunnelStepId, number, FunnelStepId | null][] = [
    ["joined", joined.length, null],
    ["askers", askers.length, "joined"],
    ["askedOnce", askers.filter((person) => askedBy.has(person.userId)).length, "askers"],
    ["questions", city.asked.length, null],
    ["answered", answered.length, "questions"],
    ["filled", answered.filter((question) => (inTime.get(question.id) ?? 0) >= ANSWERS_PER_QUESTION).length, "answered"],
    ["introduced", answered.filter((question) => introducedQuestions.has(question.id)).length, "answered"],
    ["introductions", city.made.length, null],
    ["saidYes", yeses.length, "introductions"],
    ["askerWrote", yeses.filter((introduction) => city.takenUp.has(introduction.id)).length, "saidYes"],
    ["met", yeses.filter(metBy).length, "saidYes"],
  ];

  const countOf = new Map(counts.map(([id, count]) => [id, count]));
  return counts.map(([id, count, of]) => ({
    id,
    label: FUNNEL_LABELS[id],
    count,
    of,
    share: of === null ? null : shareOf(count, countOf.get(of) ?? 0),
  }));
}

// ---------------------------------------------------------------- measures

function measureValues(city: City, inTime: Map<string, number>, now: Date): Record<PilotMeasureId, number | null> {
  const weekAgo = addDays(now, -WEEK_DAYS);
  const joinedAskers = city.people.filter((person) => finishedJoining(person, now) && person.canAsk);

  // The city gate counts who is there now: paused and suspended askers are not.
  const verifiedAskers = joinedAskers.filter((person) => person.status === "active").length;

  const askersThisWeek = new Set(
    city.asked.filter((question) => question.openedAt > weekAgo).map((question) => question.askerId),
  ).size;

  // "Joining" is dated by verification: nobody can ask before it, and it is
  // the last step of joining that records a time. Only askers who joined a
  // whole week ago or more are counted, so that each has had the full week.
  const firstQuestionAt = new Map<string, Date>();
  for (const question of city.asked) {
    const earlier = firstQuestionAt.get(question.askerId);
    if (earlier === undefined || question.openedAt < earlier) firstQuestionAt.set(question.askerId, question.openedAt);
  }
  const settledAskers = joinedAskers.filter((person) => (person.verifiedAt as Date) <= weekAgo);
  const askedSoon = settledAskers.filter((person) => {
    const first = firstQuestionAt.get(person.userId);
    return first !== undefined && first <= addDays(person.verifiedAt as Date, WEEK_DAYS);
  });

  const filled = (question: Question) => (inTime.get(question.id) ?? 0) >= ANSWERS_PER_QUESTION;
  const finishedWith = city.asked.filter((question) => noLongerTakingAnswers(question, filled(question), now));
  const introducedQuestions = new Set(city.made.map((introduction) => introduction.questionId));

  const tagged = city.written.filter((answer) => answer.tags.length > 0);

  const decided = city.made.filter((introduction) => hadItsAnswer(introduction, now));

  const charged = city.cityOrders.length;
  const refunded = city.cityOrders.filter((order) => order.status === "refunded" && by(order.refundedAt, now)).length;

  return {
    verified_askers: verifiedAskers,
    askers_this_week: askersThisWeek,
    asked_soon_after_joining: shareOf(askedSoon.length, settledAskers.length),
    questions_introduced: shareOf(
      finishedWith.filter((question) => introducedQuestions.has(question.id)).length,
      finishedWith.length,
    ),
    questions_filled: shareOf(finishedWith.filter(filled).length, finishedWith.length),
    answers_generic: shareOf(tagged.filter((answer) => answer.tags.includes("generic")).length, tagged.length),
    introductions_yes: shareOf(decided.filter((introduction) => saidYes(introduction, now)).length, decided.length),
    fees_refunded: shareOf(refunded, charged),
  };
}

function judged(definition: MeasureDefinition, value: number | null): boolean | null {
  if (value === null) return null;
  return definition.side === "at_least" ? value >= definition.threshold : value <= definition.threshold;
}

// ------------------------------------------------------------------- books

/** The Books for one city as they stood at `now`. For the founder only. */
export async function getBooks(
  db: Db,
  founderId: string,
  city: string,
  now: Date,
): Promise<Result<Books, "not_allowed">> {
  if (!(await isFounder(db, founderId))) return fail("not_allowed", "Only the founder can see the Books.");

  const rows = await readCity(db, city, now);
  const inTime = answersInTime(rows);
  const values = measureValues(rows, inTime, now);

  return {
    ok: true,
    city,
    ledger: { recent: ledgerFor(rows, RECENT_DAYS, now), allTime: ledgerFor(rows, null, now) },
    funnel: funnelFor(rows, inTime, now),
    measures: PILOT_MEASURES.map((definition) => ({
      ...definition,
      value: values[definition.id],
      onRightSide: judged(definition, values[definition.id]),
    })),
  };
}
