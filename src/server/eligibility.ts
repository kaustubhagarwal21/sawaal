import "server-only";

import { and, eq, gt, inArray, isNotNull, or } from "drizzle-orm";

import { cityName } from "@/config/options";
import { ANSWERS_PER_QUESTION, FAIR_DRAW_HOURS, QUESTION_OPEN_DAYS } from "@/config/rules";
import { findCard } from "@/content/question-cards";
import type { Db } from "@/db";
import { answers, blocks, members, questionOffers, questions, users } from "@/db/schema";
import { ageFrom } from "@/lib/age";
import { whyOutsideFilters, type WhoMayAnswer } from "@/lib/eligibility";
import { isId } from "@/lib/ids";
import { describeAsker } from "@/lib/stub";
import { addDays, addHours } from "@/lib/time";

import { loadKeptApart, type FilterFacts, type Party } from "./apart";
import { factsFromRow, findMember, isActive, type MemberRow } from "./facts";
import { standingFromOffers } from "./lapses";
import { answersLeftThisWeek } from "./places";

/**
 * Who may answer which question: the half of the rule that needs the database.
 *
 * The pure half (compatibility, city, age, intent, language, home state and
 * the small-world rule) is in src/lib/eligibility.ts. This file adds what can
 * only be known by looking at rows: whether he has a place, blocks, avoid
 * lists, whether the question still has room, the fair draw and his allowance.
 *
 * The avoid list and the small-world rule are applied as each person's
 * choices stood when the question reached them (src/server/apart.ts), so that
 * changing a choice can never make an open question appear or disappear. Her
 * filters are applied the same way: to his languages and intent as they were
 * when the question reached him, to her languages as they were when she
 * posted it (which her stub also gives), and to his age in the year she
 * posted it.
 *
 * There is no list of people anywhere in the product. A question reaches an
 * answerer only through the functions below, so these checks are also what
 * keeps an asker's question away from anyone she must never meet.
 */

type QuestionRow = typeof questions.$inferSelect;

// ----------------------------------------------------- facts about a question

/** The id check lives in src/lib/ids.ts; it is offered here too for the callers that have always found it here. */
export { isId };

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
 * Her languages are read as they were then as well: `openQuestionsFor`
 * passes her row as she was when she posted, and `stubAsPosted` does the
 * same for her own page.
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

/**
 * The part of the rule that needs no database: both people's standing, the two
 * being right for each other, and her filters. The small-world rule is left
 * to the judge in apart.ts, which knows when each choice was made.
 *
 * Ages are worked out at `postedAt`, the moment the question was (or is being)
 * posted. Ages come from the year of birth, so worked out at each check his
 * would move on at the new year and carry him into or out of her age range
 * while her question is open.
 */
function fitsHerFilters(answerer: MemberRow, asker: MemberRow, filters: WhoMayAnswer, postedAt: Date): boolean {
  return (
    hasAPlace(answerer) &&
    canBeAnswered(asker) &&
    whyOutsideFilters(factsFromRow(answerer, postedAt), factsFromRow(asker, postedAt), filters) === null
  );
}

/**
 * A member's row with the languages and intent they had when an open question
 * reached them (apart.ts). For him, her filters are applied to those, so that
 * editing them cannot show him which questions filter on them. For her, they
 * are what she had when she posted it: her shared-language filter and her
 * stub read them, so that a change to her profile can neither add her
 * question to his list nor take it away, nor change its stub, which would
 * tell anyone who knows her and sees her profile change that it was hers.
 */
function asTheQuestionFoundHim(member: MemberRow, then: FilterFacts | null): MemberRow {
  return then === null ? member : { ...member, languages: then.languages, intent: then.intent };
}

/**
 * The stub of her question posted at `postedAt`, exactly as its answerers are
 * shown it (`openQuestionsFor`), for her own page: with her languages as they
 * were when she posted it, so that a later change to her profile cannot make
 * her page say they were told something they were not. For a question not yet
 * posted, pass the present moment: it describes her as she is now. Null if
 * she has no profile.
 */
export async function stubAsPosted(
  db: Db,
  askerId: string,
  showLanguages: boolean,
  postedAt: Date,
): Promise<string | null> {
  const asker = await findMember(db, askerId);
  const email = asker === null ? null : await emailOf(db, askerId);
  if (asker === null || email === null) return null;
  const keptApart = await loadKeptApart(db, [{ member: asker, email }], postedAt);
  const asSheWas = asTheQuestionFoundHim(asker, keptApart.filterFactsAt(askerId, postedAt));
  return stubFor(asSheWas, showLanguages, postedAt);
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

/** Every active answerer with a place in a city, with the address avoid lists are matched against. */
async function answerersWithAPlace(db: Db, city: string): Promise<Party[]> {
  return db
    .select({ member: members, email: users.email })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(
      and(
        eq(members.city, city),
        eq(members.status, "active"),
        eq(members.canAnswer, true),
        isNotNull(members.admittedAt),
        eq(members.hiddenPendingReview, false),
      ),
    );
}

/**
 * Everyone who may answer a question from this asker with these filters,
 * posted at `now`: active answerers with a place in her city who fit her
 * filters, are not blocked in either direction, and whom neither person's
 * avoid list or ticks keep apart from her. The single definition of
 * "eligible" for a question being posted.
 */
export async function eligibleAnswerers(
  db: Db,
  asker: MemberRow,
  filters: WhoMayAnswer,
  now: Date,
): Promise<MemberRow[]> {
  const passing = (await answerersWithAPlace(db, asker.city)).filter((candidate) =>
    fitsHerFilters(candidate.member, asker, filters, now),
  );
  if (passing.length === 0) return [];

  const askerEmail = await emailOf(db, asker.userId);
  if (askerEmail === null) return [];

  const blocked = await blockedWith(db, asker.userId);
  const apart = await loadKeptApart(db, [{ member: asker, email: askerEmail }, ...passing], now);
  return passing
    .filter(({ member }) => !blocked.has(member.userId) && !apart.apart(asker.userId, member.userId, now))
    .map(({ member }) => member);
}

/**
 * The live count on the ask screen: how many people fit the filters she is
 * choosing. It gives a number and never a name: there is no screen on which
 * an asker can look through the people who might answer.
 *
 * It counts her filters only. Blocks, avoid lists and the ticks are left out
 * on purpose: they are about particular people, and a count that moved when
 * she added an address or typed an employer would tell her whether that
 * person is here, or where he works. They still apply to the real question.
 */
export async function countEligible(db: Db, askerId: string, filters: WhoMayAnswer, now: Date): Promise<number> {
  const asker = await findMember(db, askerId);
  if (!isActive(asker) || !asker.canAsk) return 0;
  return (await answerersWithAPlace(db, asker.city)).filter((candidate) =>
    fitsHerFilters(candidate.member, asker, filters, now),
  ).length;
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

  // An offer still inside its time, or one he let lapse that the clock job
  // has not yet written down (see lapses.ts).
  return standingFromOffers(db, answerer.userId, now);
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
  const askerEmail = asker === null ? null : await emailOf(db, asker.userId);
  if (asker === null || email === null || askerEmail === null) return "not_eligible";
  // Judged with what both had when the question reached him, exactly as
  // openQuestionsFor judges it, so that he can be refused here only for a
  // question he was never shown.
  const keptApart = await loadKeptApart(
    db,
    [
      { member: asker, email: askerEmail },
      { member: answerer, email },
    ],
    question.openedAt,
  );
  const asHeWas = asTheQuestionFoundHim(answerer, keptApart.filterFactsAt(answererId, question.openedAt));
  const asSheWas = asTheQuestionFoundHim(asker, keptApart.filterFactsAt(asker.userId, question.openedAt));
  if (!fitsHerFilters(asHeWas, asSheWas, filtersOf(question), question.openedAt)) return "not_eligible";
  if ((await blockedWith(db, answererId)).has(asker.userId)) return "not_eligible";
  if (keptApart.apart(asker.userId, answererId, question.openedAt)) return "not_eligible";
  if (keptApart.clearedSince(answererId, question.openedAt)) return "not_eligible";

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
  // Every question here opened after this moment, so the judge has all it needs for each.
  const keptApart = await loadKeptApart(
    db,
    [{ member: answerer, email }, ...open.map((row) => ({ member: row.asker, email: row.askerEmail }))],
    addDays(now, -QUESTION_OPEN_DAYS),
  );

  const result: OpenQuestion[] = [];
  for (const { question, asker } of open) {
    const soFar = answersSoFar.get(question.id) ?? 0;
    if (!isAcceptingAnswers(question, soFar, now)) continue;
    if (answeredByHim.has(question.id)) continue;
    const asHeWas = asTheQuestionFoundHim(answerer, keptApart.filterFactsAt(answererId, question.openedAt));
    const asSheWas = asTheQuestionFoundHim(asker, keptApart.filterFactsAt(asker.userId, question.openedAt));
    if (!fitsHerFilters(asHeWas, asSheWas, filtersOf(question), question.openedAt)) continue;
    if (blocked.has(asker.userId)) continue;
    if (keptApart.apart(asker.userId, answererId, question.openedAt)) continue;
    if (keptApart.clearedSince(answererId, question.openedAt)) continue;
    if (isInFairDraw(question.openedAt, now) && !offeredToHim.has(question.id)) continue;

    result.push({
      questionId: question.id,
      text: question.text,
      hint: findCard(question.cardId)?.hint ?? null,
      stub: stubFor(asSheWas, question.showLanguagesInStub, question.openedAt),
      answersSoFar: soFar,
      placesLeft: ANSWERS_PER_QUESTION - soFar,
      openedAt: question.openedAt,
    });
  }

  return result.sort(
    (a, b) => a.answersSoFar - b.answersSoFar || a.openedAt.getTime() - b.openedAt.getTime(),
  );
}
