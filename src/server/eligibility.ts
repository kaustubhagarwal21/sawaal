import "server-only";

import { and, eq, gt, inArray, isNotNull, or } from "drizzle-orm";

import { cityName } from "@/config/options";
import { ANSWERS_PER_QUESTION, FAIR_DRAW_HOURS, QUESTION_OPEN_DAYS } from "@/config/rules";
import { findCard } from "@/content/question-cards";
import type { Db } from "@/db";
import { answers, blocks, introductions, members, questionOffers, questions, users } from "@/db/schema";
import { ageFrom } from "@/lib/age";
import { isEligible, type WhoMayAnswer } from "@/lib/eligibility";
import { describeAsker } from "@/lib/stub";
import { addDays, addHours } from "@/lib/time";

import { excludedByAvoidLists } from "./avoid";
import { factsFromRow, findMember, isActive, type MemberRow } from "./facts";
import { answersLeftThisWeek } from "./places";

/**
 * Who may answer which question: the half of the rule that needs the database.
 *
 * The pure half (compatibility, city, age, intent, language, home state and
 * the small-world rule) is in src/lib/eligibility.ts. This file adds what can
 * only be known by looking at rows: whether he has a place, blocks, avoid
 * lists, whether the question still has room, the fair draw and his allowance.
 *
 * There is no list of people anywhere in the product. A question reaches an
 * answerer only through the functions below, so these checks are also what
 * keeps an asker's question away from anyone she must never meet.
 */

type QuestionRow = typeof questions.$inferSelect;

/** A member together with the address they signed up with, which avoid lists are matched against. */
type Person = { member: MemberRow; email: string };

// ----------------------------------------------------- facts about a question

const ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ids of questions and answers arrive from addresses that anyone can edit in
 * a browser. Something that is not even shaped like an id matches nothing,
 * and is turned away here so that it never reaches the database as an error.
 */
export function isId(value: string): boolean {
  return ID_SHAPE.test(value);
}

export async function findQuestion(db: Db, questionId: string): Promise<QuestionRow | null> {
  if (!isId(questionId)) return null;
  const rows = await db.select().from(questions).where(eq(questions.id, questionId)).limit(1);
  return rows[0] ?? null;
}

/** A question takes answers for a limited number of days, so nobody writes to one that is no longer being read. */
function isPastOpenDays(openedAt: Date, now: Date): boolean {
  return addDays(openedAt, QUESTION_OPEN_DAYS) <= now;
}

/**
 * A question is "accepting answers" while it is open, has room, and is young
 * enough. Every screen and every check uses this one definition.
 */
export function isAcceptingAnswers(
  question: { status: "open" | "closed"; openedAt: Date },
  answersSoFar: number,
  now: Date,
): boolean {
  return question.status === "open" && answersSoFar < ANSWERS_PER_QUESTION && !isPastOpenDays(question.openedAt, now);
}

/**
 * For its first hours a question belongs to the people the fair draw offered
 * it to. After that anyone eligible may answer, so that it can still fill.
 */
function isInFairDraw(openedAt: Date, now: Date): boolean {
  return addHours(openedAt, FAIR_DRAW_HOURS) > now;
}

/** The asker's "who may answer" choices, as stored on her question. */
export function filtersOf(question: QuestionRow): WhoMayAnswer {
  return {
    minAge: question.minAge,
    maxAge: question.maxAge,
    intents: question.intents,
    requireSharedLanguage: question.requireSharedLanguage,
    requireSameHomeState: question.requireSameHomeState,
  };
}

/**
 * The stub: the one sentence an answerer is told about whoever asked.
 * Built in one place so that her preview and his screen cannot differ.
 *
 * `at` is the moment the stub describes her: when the question was posted,
 * for a question already asked. Her age band must not change while the
 * question is open, or the day it changed (a new year, with ages counted
 * from the year of birth) would tell her answerers something more about her.
 */
export function stubFor(asker: MemberRow, showLanguages: boolean, at: Date): string {
  return describeAsker({
    gender: asker.gender,
    age: ageFrom(asker.birthYear, at),
    cityName: cityName(asker.city),
    languages: showLanguages ? asker.languages : undefined,
  });
}

// ------------------------------------------------------- the eligibility rule

/** An answerer takes part only while he is active, has a place, and is not hidden pending a review. */
function hasAPlace(member: MemberRow): boolean {
  return member.status === "active" && member.canAnswer && member.admittedAt !== null && !member.hiddenPendingReview;
}

/**
 * Nobody should spend one of his few answers on a question that will not be
 * read: an asker who is paused, suspended or hidden for review is offered to no one.
 */
function canBeAnswered(asker: MemberRow): boolean {
  return asker.status === "active" && !asker.hiddenPendingReview;
}

/** The part of the rule that needs no database: both people's standing, and the pure checks. */
function passesRules(answerer: MemberRow, asker: MemberRow, filters: WhoMayAnswer, now: Date): boolean {
  return (
    hasAPlace(answerer) &&
    canBeAnswered(asker) &&
    isEligible(factsFromRow(answerer, now), factsFromRow(asker, now), filters)
  );
}

/** Everyone this member has blocked, and everyone who has blocked them. A block works in both directions. */
export async function blockedWith(db: Db, memberId: string): Promise<Set<string>> {
  const rows = await db
    .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
    .from(blocks)
    .where(or(eq(blocks.blockerId, memberId), eq(blocks.blockedId, memberId)));
  return new Set(rows.map((row) => (row.blockerId === memberId ? row.blockedId : row.blockerId)));
}

async function emailOf(db: Db, userId: string): Promise<string | null> {
  const rows = await db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
  return rows[0]?.email ?? null;
}

/** Of `candidates`, the ones who may answer this asker's question. The single definition of "eligible". */
async function thoseWhoMayAnswer(
  db: Db,
  asker: MemberRow,
  filters: WhoMayAnswer,
  candidates: readonly Person[],
  now: Date,
): Promise<MemberRow[]> {
  const passing = candidates.filter((candidate) => passesRules(candidate.member, asker, filters, now));
  if (passing.length === 0) return [];

  const askerEmail = await emailOf(db, asker.userId);
  if (askerEmail === null) return [];

  const blocked = await blockedWith(db, asker.userId);
  const avoided = await excludedByAvoidLists(
    db,
    { id: asker.userId, email: askerEmail },
    passing.map((candidate) => ({ id: candidate.member.userId, email: candidate.email })),
  );

  return passing
    .filter((candidate) => !blocked.has(candidate.member.userId) && !avoided.has(candidate.member.userId))
    .map((candidate) => candidate.member);
}

/**
 * Everyone who may answer a question from this asker with these filters:
 * active answerers with a place in her city who pass the pure rules, are not
 * blocked in either direction, and are on neither side of an avoid list.
 */
export async function eligibleAnswerers(
  db: Db,
  asker: MemberRow,
  filters: WhoMayAnswer,
  now: Date,
): Promise<MemberRow[]> {
  const inHerCity = await db
    .select({ member: members, email: users.email })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(
      and(
        eq(members.city, asker.city),
        eq(members.status, "active"),
        eq(members.canAnswer, true),
        isNotNull(members.admittedAt),
        eq(members.hiddenPendingReview, false),
      ),
    );
  return thoseWhoMayAnswer(db, asker, filters, inHerCity, now);
}

/**
 * The live count on the ask screen: how many people could answer with the
 * filters as they stand. It gives a number and never a name: there is no
 * screen on which an asker can look through the people who might answer.
 */
export async function countEligible(db: Db, askerId: string, filters: WhoMayAnswer, now: Date): Promise<number> {
  const asker = await findMember(db, askerId);
  if (!isActive(asker) || !asker.canAsk) return 0;
  return (await eligibleAnswerers(db, asker, filters, now)).length;
}

// ------------------------------------------------- may he answer this question

/** Every reason an answer can be refused, in the order they are checked. */
export const CANNOT_ANSWER_CODES = [
  "not_an_answerer",
  "waiting_for_place",
  "locked_out",
  "owes_response",
  "question_closed",
  "question_full",
  "already_answered",
  "not_eligible",
  "no_allowance",
] as const;
export type CannotAnswer = (typeof CANNOT_ANSWER_CODES)[number];

/**
 * What stops an answerer writing anything at all, whichever question it is:
 * no place yet, a lockout after letting an introduction lapse, or someone
 * waiting for his yes or no. That last one is the only clock in the product,
 * and it runs on him: he may not collect new chances while she waits.
 */
async function whyHeMayNotWriteAtAll(
  db: Db,
  answerer: MemberRow,
  now: Date,
): Promise<"waiting_for_place" | "locked_out" | "owes_response" | null> {
  if (answerer.admittedAt === null) return "waiting_for_place";
  if (answerer.lockedOutUntil !== null && answerer.lockedOutUntil > now) return "locked_out";

  const waitingForHim = await db
    .select({ id: introductions.id })
    .from(introductions)
    .where(and(eq(introductions.answererId, answerer.userId), eq(introductions.status, "offered")))
    .limit(1);
  if (waitingForHim.length > 0) return "owes_response";

  return null;
}

/**
 * Null if this member may answer this question right now. Otherwise the first
 * reason he may not, checked in the order of CANNOT_ANSWER_CODES: first what
 * is true of him, then of the question, then of the two together, and last
 * his allowance.
 */
export async function whyCannotAnswer(
  db: Db,
  answererId: string,
  questionId: string,
  now: Date,
): Promise<CannotAnswer | null> {
  const answerer = await findMember(db, answererId);
  if (!isActive(answerer) || !answerer.canAnswer) return "not_an_answerer";

  const standing = await whyHeMayNotWriteAtAll(db, answerer, now);
  if (standing !== null) return standing;

  const question = await findQuestion(db, questionId);
  if (!question || question.status !== "open" || isPastOpenDays(question.openedAt, now)) return "question_closed";

  const written = await db
    .select({ answererId: answers.answererId })
    .from(answers)
    .where(eq(answers.questionId, questionId));
  if (written.length >= ANSWERS_PER_QUESTION) return "question_full";
  if (written.some((row) => row.answererId === answererId)) return "already_answered";

  const asker = await findMember(db, question.askerId);
  const email = await emailOf(db, answererId);
  if (asker === null || email === null) return "not_eligible";
  const eligible = await thoseWhoMayAnswer(db, asker, filtersOf(question), [{ member: answerer, email }], now);
  if (eligible.length === 0) return "not_eligible";

  if (isInFairDraw(question.openedAt, now)) {
    const offer = await db
      .select({ memberId: questionOffers.memberId })
      .from(questionOffers)
      .where(and(eq(questionOffers.questionId, questionId), eq(questionOffers.memberId, answererId)))
      .limit(1);
    if (offer.length === 0) return "not_eligible";
  }

  if ((await answersLeftThisWeek(db, answererId, answerer.city, now)) === 0) return "no_allowance";
  return null;
}

// ------------------------------------------------ the questions he may answer

/**
 * One question as an answerer sees it before writing. The stub is everything
 * he is told about whoever asked: there is deliberately no id, name or exact
 * age of the asker in this shape, and nothing may be added to it.
 */
export type OpenQuestion = {
  questionId: string;
  text: string;
  /** The nudge that comes with a card from the library; null for a question in her own words. */
  hint: string | null;
  stub: string;
  answersSoFar: number;
  placesLeft: number;
  openedAt: Date;
};

/**
 * The questions this member may answer right now: the ones with the fewest
 * answers first (so every question fills), then the oldest (so nobody's
 * question is left waiting). Empty when he may not write at all.
 *
 * It applies the same rule as `whyCannotAnswer`, looked at from his side and
 * for all of the city's open questions at once.
 */
export async function openQuestionsFor(db: Db, answererId: string, now: Date): Promise<OpenQuestion[]> {
  const answerer = await findMember(db, answererId);
  if (!isActive(answerer) || !answerer.canAnswer) return [];
  if ((await whyHeMayNotWriteAtAll(db, answerer, now)) !== null) return [];
  if ((await answersLeftThisWeek(db, answererId, answerer.city, now)) === 0) return [];

  const email = await emailOf(db, answererId);
  if (email === null) return [];

  const open = await db
    .select({ question: questions, asker: members, askerEmail: users.email })
    .from(questions)
    .innerJoin(members, eq(members.userId, questions.askerId))
    .innerJoin(users, eq(users.id, questions.askerId))
    .where(
      and(
        eq(questions.city, answerer.city),
        eq(questions.status, "open"),
        gt(questions.openedAt, addDays(now, -QUESTION_OPEN_DAYS)),
      ),
    );
  if (open.length === 0) return [];
  const questionIds = open.map((row) => row.question.id);

  const written = await db
    .select({ questionId: answers.questionId, answererId: answers.answererId })
    .from(answers)
    .where(inArray(answers.questionId, questionIds));
  const answersSoFar = new Map<string, number>();
  const answeredByHim = new Set<string>();
  for (const row of written) {
    answersSoFar.set(row.questionId, (answersSoFar.get(row.questionId) ?? 0) + 1);
    if (row.answererId === answererId) answeredByHim.add(row.questionId);
  }

  const offers = await db
    .select({ questionId: questionOffers.questionId })
    .from(questionOffers)
    .where(and(eq(questionOffers.memberId, answererId), inArray(questionOffers.questionId, questionIds)));
  const offeredToHim = new Set(offers.map((row) => row.questionId));

  const blocked = await blockedWith(db, answererId);
  const avoided = await excludedByAvoidLists(
    db,
    { id: answererId, email },
    open.map((row) => ({ id: row.asker.userId, email: row.askerEmail })),
  );

  const result: OpenQuestion[] = [];
  for (const { question, asker } of open) {
    const soFar = answersSoFar.get(question.id) ?? 0;
    if (!isAcceptingAnswers(question, soFar, now)) continue;
    if (answeredByHim.has(question.id)) continue;
    if (!passesRules(answerer, asker, filtersOf(question), now)) continue;
    if (blocked.has(asker.userId) || avoided.has(asker.userId)) continue;
    if (isInFairDraw(question.openedAt, now) && !offeredToHim.has(question.id)) continue;

    result.push({
      questionId: question.id,
      text: question.text,
      hint: findCard(question.cardId)?.hint ?? null,
      stub: stubFor(asker, question.showLanguagesInStub, question.openedAt),
      answersSoFar: soFar,
      placesLeft: ANSWERS_PER_QUESTION - soFar,
      openedAt: question.openedAt,
    });
  }

  return result.sort(
    (a, b) => a.answersSoFar - b.answersSoFar || a.openedAt.getTime() - b.openedAt.getTime(),
  );
}
