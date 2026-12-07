import "server-only";

import { and, count, desc, eq, gt, inArray } from "drizzle-orm";

import {
  CITIES,
  INTENTS,
  type AnswerTag,
  type Decision,
  type Intent,
  type IntroductionStatus,
} from "@/config/options";
import {
  FAIR_DRAW_LOOKBACK_DAYS,
  FAIR_DRAW_SIZE,
  MAX_INTRODUCTIONS_PER_QUESTION,
  MIN_AGE,
  OLDEST_AGE_IN_FILTER,
} from "@/config/rules";
import { findCard } from "@/content/question-cards";
import type { Db } from "@/db";
import { answers, introductions, members, questionOffers, questions, users } from "@/db/schema";
import { ageFrom } from "@/lib/age";
import { wasTakenBack } from "@/lib/answer-return";
import type { WhoMayAnswer } from "@/lib/eligibility";
import { fairDraw, readingOrder } from "@/lib/fair-draw";
import { checkQuestionText } from "@/lib/text-checks";
import { addDays } from "@/lib/time";

import { blockedWith, eligibleAnswerers, filtersOf, findQuestion, isAcceptingAnswers, stubAsPosted } from "./eligibility";
import { findMember, isActive, type MemberRow } from "./facts";
import { recordEvent } from "./notices";
import { admitWaiting } from "./places";
import { firstNameOf } from "./profiles";
import { fail, type Result } from "./result";
import { outOfHerHands, profileAccess, wentBackUnread } from "./visibility";

/**
 * Asking: the scarce side's half of the product.
 *
 * An asker has one question at a time. She is never listed and never timed;
 * the only thing asked of her is that she decides on the answers she was
 * given before she asks again, because each answer cost its writer one of
 * the few he gets in a week.
 */

// ----------------------------------------------------------- may she ask now

export type CannotPost =
  | "not_an_asker"
  | "not_verified"
  | "city_not_open"
  | "answers_waiting"
  | "question_still_open";

type QuestionRow = typeof questions.$inferSelect;

/** One of her questions with the counts every screen needs. */
type Counted = { question: QuestionRow; answersCount: number; undecidedCount: number; acceptingAnswers: boolean };

/**
 * Her questions, newest first, with their answers counted. An answer is
 * "undecided" while she has not decided on it and it is still in her hands:
 * it has not timed out and gone back to its writer, and he has not taken it
 * back.
 */
async function countedQuestions(db: Db, askerId: string, now: Date): Promise<Counted[]> {
  const mine = await db
    .select()
    .from(questions)
    .where(eq(questions.askerId, askerId))
    .orderBy(desc(questions.openedAt));
  if (mine.length === 0) return [];

  const theirAnswers = await db
    .select({
      questionId: answers.questionId,
      decision: answers.decision,
      slotReturnedAt: answers.slotReturnedAt,
      createdAt: answers.createdAt,
    })
    .from(answers)
    .where(
      inArray(
        answers.questionId,
        mine.map((question) => question.id),
      ),
    );

  return mine.map((question) => {
    const forThis = theirAnswers.filter((answer) => answer.questionId === question.id);
    return {
      question,
      answersCount: forThis.length,
      undecidedCount: forThis.filter((answer) => answer.decision === null && !outOfHerHands(answer, now)).length,
      acceptingAnswers: isAcceptingAnswers(question, forThis.length, now),
    };
  });
}

/**
 * The checks that come before her words are even looked at. On success it
 * hands back her row, now known to belong to an active asker.
 */
async function checkMayPost(
  db: Db,
  asker: MemberRow | null,
  now: Date,
): Promise<Result<{ asker: MemberRow }, CannotPost>> {
  if (!isActive(asker) || !asker.canAsk) {
    return fail("not_an_asker", "Asking a question is not open to you at the moment.");
  }
  // Answerers open up to her on the strength of who is asking. That only
  // means something if every asker has had her identity checked.
  if (asker.verification === "none") {
    return fail("not_verified", "Please finish verifying who you are before you ask a question.");
  }
  if (!CITIES.some((city) => city.id === asker.city && city.open)) {
    return fail("city_not_open", "Your city has not opened yet. We will tell you the moment it does.");
  }

  const mine = await countedQuestions(db, asker.userId, now);
  const undecided = mine.reduce((sum, item) => sum + item.undecidedCount, 0);
  if (undecided > 0) {
    return fail(
      "answers_waiting",
      undecided === 1
        ? "One answer is still waiting for your decision. You can pass it in one tap and then ask again."
        : `${undecided} answers are still waiting for your decision. You can pass the rest in one tap and then ask again.`,
    );
  }
  if (mine.some((item) => item.acceptingAnswers)) {
    return fail(
      "question_still_open",
      "Your last question is still taking answers. You can close it first and then ask a new one.",
    );
  }
  return { ok: true, asker };
}

/**
 * Whether she could post a question now, and if not, what is in the way.
 * The home screen uses the message to explain it before she starts writing.
 */
export async function canPostQuestion(db: Db, askerId: string, now: Date): Promise<Result<object, CannotPost>> {
  const checked = await checkMayPost(db, await findMember(db, askerId), now);
  return checked.ok ? { ok: true } : checked;
}

// ------------------------------------------------------------ posting a question

export type QuestionInput = {
  /** A card from the library. When given, the card's wording is used and `text` is ignored. */
  cardId?: string | null;
  /** A question in her own words. */
  text?: string | null;
  minAge: number;
  maxAge: number;
  /** Allowed intents; empty means any. */
  intents: readonly string[];
  requireSharedLanguage: boolean;
  requireSameHomeState: boolean;
  showLanguagesInStub: boolean;
};

export type PostFailure = CannotPost | "unknown_card" | "bad_text" | "bad_filters";

function chooseText(input: QuestionInput): Result<{ text: string; cardId: string | null }, "unknown_card" | "bad_text"> {
  if (input.cardId) {
    const card = findCard(input.cardId);
    if (!card) return fail("unknown_card", "That question is no longer in the library. Please pick another.");
    return { ok: true, text: card.text, cardId: card.id };
  }
  const checked = checkQuestionText(input.text ?? "");
  if (!checked.ok) return fail("bad_text", checked.error);
  return { ok: true, text: checked.text, cardId: null };
}

/**
 * The filters she may set. Note what cannot be expressed here at all: caste,
 * religion and salary are not fields, so they can never become filters.
 */
function checkFilters(input: QuestionInput): Result<{ filters: WhoMayAnswer & { intents: Intent[] } }, "bad_filters"> {
  if (!Number.isInteger(input.minAge) || !Number.isInteger(input.maxAge)) {
    return fail("bad_filters", "Please give the ages as whole numbers.");
  }
  if (input.minAge < MIN_AGE) {
    return fail("bad_filters", `The youngest age you can choose is ${MIN_AGE}.`);
  }
  if (input.maxAge < input.minAge) {
    return fail("bad_filters", "The oldest age cannot be below the youngest.");
  }
  if (input.maxAge > OLDEST_AGE_IN_FILTER) {
    return fail("bad_filters", `The oldest age you can choose is ${OLDEST_AGE_IN_FILTER}.`);
  }
  const intents = INTENTS.filter((intent) => input.intents.includes(intent));
  if (input.intents.some((intent) => !(INTENTS as readonly string[]).includes(intent))) {
    return fail("bad_filters", "One of the choices under what they are looking for is not one we know.");
  }
  return {
    ok: true,
    filters: {
      minAge: input.minAge,
      maxAge: input.maxAge,
      intents,
      requireSharedLanguage: input.requireSharedLanguage === true,
      requireSameHomeState: input.requireSameHomeState === true,
    },
  };
}

/** For each member, how many of their answers were read in the fair draw's lookback period. */
async function recentReadsByMember(db: Db, now: Date): Promise<Map<string, number>> {
  const rows = await db
    .select({ answererId: answers.answererId, n: count() })
    .from(answers)
    .where(gt(answers.readAt, addDays(now, -FAIR_DRAW_LOOKBACK_DAYS)))
    .groupBy(answers.answererId);
  return new Map(rows.map((row) => [row.answererId, row.n]));
}

/**
 * Posts a question.
 *
 * Everything happens in one transaction with her own row locked, so that two
 * posts sent at the same moment cannot leave her with two open questions.
 */
export async function postQuestion(
  db: Db,
  askerId: string,
  input: QuestionInput,
  now: Date,
): Promise<Result<{ questionId: string; eligible: number; offered: number }, PostFailure>> {
  return db.transaction(async (tx) => {
    const locked = await tx.select().from(members).where(eq(members.userId, askerId)).for("update");
    const allowed = await checkMayPost(tx, locked[0] ?? null, now);
    if (!allowed.ok) return allowed;
    const { asker } = allowed;

    const chosen = chooseText(input);
    if (!chosen.ok) return chosen;
    const checked = checkFilters(input);
    if (!checked.ok) return checked;
    const { filters } = checked;

    // An earlier question that filled up, or ran out of days, is still marked
    // open. Closing it here keeps the promise of one open question at a time.
    await tx
      .update(questions)
      .set({ status: "closed", closedAt: now })
      .where(and(eq(questions.askerId, askerId), eq(questions.status, "open")));

    const [question] = await tx
      .insert(questions)
      .values({
        askerId,
        city: asker.city,
        cardId: chosen.cardId,
        text: chosen.text,
        ...filters,
        showLanguagesInStub: input.showLanguagesInStub === true,
        status: "open",
        openedAt: now,
      })
      .returning({ id: questions.id });

    // The fair draw: for its first hours the question goes only to the people
    // whose answers have been read least lately, so that the quickest typists
    // cannot take every place.
    const candidates = await eligibleAnswerers(tx, asker, filters, now);
    const reads = await recentReadsByMember(tx, now);
    const offeredIds = fairDraw(
      candidates.map((candidate) => ({ id: candidate.userId, recentReads: reads.get(candidate.userId) ?? 0 })),
      question.id,
      FAIR_DRAW_SIZE,
    );
    if (offeredIds.length > 0) {
      await tx.insert(questionOffers).values(offeredIds.map((memberId) => ({ questionId: question.id, memberId })));
    }

    // Each question makes room for more answers to be read, so someone who
    // was waiting for a place may now be let in.
    await admitWaiting(tx, asker.city, now);

    await recordEvent(tx, {
      type: "question_posted",
      userId: askerId,
      meta: {
        questionId: question.id,
        fromCard: chosen.cardId !== null,
        eligible: candidates.length,
        offered: offeredIds.length,
      },
      now,
    });

    return { ok: true, questionId: question.id, eligible: candidates.length, offered: offeredIds.length };
  });
}

/**
 * Closes her open question early. Answers already written stay where they
 * are and still need a decision from her: their writers spent a turn on them.
 */
export async function closeQuestion(
  db: Db,
  askerId: string,
  questionId: string,
  now: Date,
): Promise<Result<object, "not_yours" | "already_closed">> {
  const question = await findQuestion(db, questionId);
  if (!question || question.askerId !== askerId) return fail("not_yours", "That is not one of your questions.");
  if (question.status === "closed") return fail("already_closed", "This question is already closed.");

  await db.update(questions).set({ status: "closed", closedAt: now }).where(eq(questions.id, questionId));
  return { ok: true };
}

// --------------------------------------------------------- reading her question

export type AnswerForAsker = {
  answerId: string;
  answererId: string;
  /**
   * First name, age and the verified tick are part of his profile, so they
   * follow the visibility rule: all three are null once she may no longer see
   * him (after a pass, a timed-out answer, an answer he took back, an ended
   * introduction or a block).
   */
  firstName: string | null;
  age: number | null;
  verified: boolean | null;
  /** True while "Open profile" will work for her. */
  profileOpen: boolean;
  text: string;
  /** True if any of it was pasted in. Shown as a small note, never blocked. */
  pasted: boolean;
  readAt: Date | null;
  decision: Decision | null;
  /** When she first decided on it. A keep can still become a pass for `KEEP_DAYS` after this, and not later. */
  decidedAt: Date | null;
  /** True when she did not decide in time and the slot went back to its writer. Nothing more can be decided on it. */
  timedOut: boolean;
  /**
   * True when its writer took it back ("Stop showing my profile to this
   * person"): she can still read it, and nothing more can be done with it.
   * Never true together with `timedOut`.
   */
  takenBack: boolean;
  tags: AnswerTag[];
  followup: { text: string; askedAt: Date; reply: string | null; repliedAt: Date | null } | null;
  introduction: { id: string; status: IntroductionStatus } | null;
};

export type QuestionForAsker = {
  questionId: string;
  text: string;
  cardId: string | null;
  filters: WhoMayAnswer & { showLanguagesInStub: boolean };
  status: "open" | "closed";
  openedAt: Date;
  acceptingAnswers: boolean;
  answersCount: number;
  introductionsUsed: number;
  introductionsAllowed: number;
  answers: AnswerForAsker[];
};

/**
 * Her question and its answers, for the screen on which she reads and
 * decides. Null unless the question is hers, and null while she is
 * suspended: what people wrote to her is not shown to someone suspended.
 *
 * The answers come in a shuffled order that is the same every time she looks
 * but has nothing to do with who wrote first: people are less likely to pick
 * each later option they read, so being quick must not buy the top place.
 */
export async function getQuestionForAsker(
  db: Db,
  askerId: string,
  questionId: string,
  now: Date,
): Promise<QuestionForAsker | null> {
  const question = await findQuestion(db, questionId);
  if (!question || question.askerId !== askerId) return null;
  const asker = await findMember(db, askerId);
  if (asker === null || asker.status === "suspended") return null;

  const rows = await db
    .select({
      id: answers.id,
      answererId: answers.answererId,
      displayName: users.displayName,
      birthYear: members.birthYear,
      verification: members.verification,
      text: answers.text,
      pasted: answers.pasted,
      createdAt: answers.createdAt,
      readAt: answers.readAt,
      decision: answers.decision,
      decidedAt: answers.decidedAt,
      slotReturnedAt: answers.slotReturnedAt,
      tags: answers.tags,
      followupText: answers.followupText,
      followupAskedAt: answers.followupAskedAt,
      followupReply: answers.followupReply,
      followupRepliedAt: answers.followupRepliedAt,
      introductionId: introductions.id,
      introductionStatus: introductions.status,
    })
    .from(answers)
    .innerJoin(users, eq(users.id, answers.answererId))
    .innerJoin(members, eq(members.userId, answers.answererId))
    .leftJoin(introductions, eq(introductions.answerId, answers.id))
    .where(eq(answers.questionId, questionId));

  // A writer may reply to her follow-up after either of them has blocked the
  // other: his reply is accepted so that he cannot detect the block, and it
  // is never shown to her.
  const blocked = await blockedWith(db, askerId);

  const forHer: AnswerForAsker[] = [];
  for (const row of readingOrder(rows, questionId)) {
    // The one visibility rule decides whether his name may still be shown.
    const profileOpen = (await profileAccess(db, askerId, row.answererId, now)) !== "none";
    const replyShown = !blocked.has(row.answererId);
    forHer.push({
      answerId: row.id,
      answererId: row.answererId,
      // A first name only, as on his profile, whatever the account holds.
      firstName: profileOpen ? firstNameOf(row.displayName) : null,
      age: profileOpen ? ageFrom(row.birthYear, now) : null,
      verified: profileOpen ? row.verification !== "none" : null,
      profileOpen,
      text: row.text,
      pasted: row.pasted,
      readAt: row.readAt,
      decision: row.decision,
      decidedAt: row.decidedAt,
      // As soon as its days are up, not only once the job has written it down.
      timedOut: wentBackUnread(row, now),
      takenBack: wasTakenBack(row),
      tags: row.tags,
      followup:
        row.followupText !== null && row.followupAskedAt !== null
          ? {
              text: row.followupText,
              askedAt: row.followupAskedAt,
              reply: replyShown ? row.followupReply : null,
              repliedAt: replyShown ? row.followupRepliedAt : null,
            }
          : null,
      introduction:
        row.introductionId !== null && row.introductionStatus !== null
          ? { id: row.introductionId, status: row.introductionStatus }
          : null,
    });
  }

  return {
    questionId: question.id,
    text: question.text,
    cardId: question.cardId,
    filters: { ...filtersOf(question), showLanguagesInStub: question.showLanguagesInStub },
    status: question.status,
    openedAt: question.openedAt,
    acceptingAnswers: isAcceptingAnswers(question, rows.length, now),
    answersCount: rows.length,
    // Every introduction counts, including one that was declined or withdrawn:
    // the limit exists so that no one collects people.
    introductionsUsed: rows.filter((row) => row.introductionId !== null).length,
    introductionsAllowed: MAX_INTRODUCTIONS_PER_QUESTION,
    answers: forHer,
  };
}

export type MyQuestion = {
  questionId: string;
  text: string;
  status: "open" | "closed";
  openedAt: Date;
  acceptingAnswers: boolean;
  answersCount: number;
  /** Answers still waiting for her decision. */
  undecidedCount: number;
};

/** Her questions, newest first. */
export async function myQuestions(db: Db, askerId: string, now: Date): Promise<MyQuestion[]> {
  const mine = await countedQuestions(db, askerId, now);
  return mine.map(({ question, answersCount, undecidedCount, acceptingAnswers }) => ({
    questionId: question.id,
    text: question.text,
    status: question.status,
    openedAt: question.openedAt,
    acceptingAnswers,
    answersCount,
    undecidedCount,
  }));
}

/**
 * Exactly the sentence answerers would be shown about her, so she can see it
 * before she posts. Null if she has no profile yet.
 *
 * `at` is the moment the stub describes: now, for a question not yet posted;
 * the moment it was posted, for one already asked, which is what its
 * answerers were shown (see `stubAsPosted`): her age band and her languages
 * as they were then, so a later edit of her profile cannot make her page
 * say they were told something they were not.
 */
export async function stubPreview(db: Db, askerId: string, showLanguages: boolean, at: Date): Promise<string | null> {
  return stubAsPosted(db, askerId, showLanguages, at);
}
