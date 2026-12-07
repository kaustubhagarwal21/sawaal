import { QUESTION_OPEN_DAYS, REPORT_PERIODS_DAYS, UNREAD_RETURN_DAYS, WEEK_DAYS } from "@/config/rules";
import { addDays, hoursBetween } from "@/lib/time";
import type { MyAnswer } from "@/server/answers";
import type { IntroductionSummary } from "@/server/introductions";

/**
 * The small decisions behind the answering screens, kept out of the pages so
 * that each can be tested on its own. Nothing here reads the database or the
 * clock: the server's results and the current time are passed in.
 */

// ------------------------------------------------------------- words

/** "answer" or "answers", to sit after a number. */
export function noun(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

// ------------------------------------------------- the state of one answer

/**
 * The one state an answer is shown in. A writer is told exactly one thing
 * about each answer, so the states never overlap.
 *
 * waiting           not read yet; `notReadInTimeAt` is when it will be marked
 *                   not read in time, or null if that moment has already come
 * read              read, and that is all he is told (never what was decided)
 * not_read_in_time  nobody read it within UNREAD_RETURN_DAYS
 * followup_waiting  the person who asked sent one follow-up and his reply is due
 * introduced        the person who asked introduced themselves
 * taken_back        he took it back ("Stop showing my profile to this person")
 */
export type AnswerStatus =
  | { kind: "waiting"; notReadInTimeAt: Date | null }
  | { kind: "read" }
  | { kind: "not_read_in_time" }
  | { kind: "followup_waiting"; dueAt: Date }
  | { kind: "introduced" }
  | { kind: "taken_back" };

export function answerStatus(
  answer: Pick<MyAnswer, "state" | "createdAt" | "followup">,
  now: Date,
): AnswerStatus {
  // He took it back: that is the last word on it, and a follow-up on it no
  // longer waits for his reply (the server refuses one).
  if (answer.state === "taken_back") return { kind: "taken_back" };
  // An introduction is the biggest news an answer can have, so it outranks a
  // follow-up still waiting: the two can now talk to each other directly.
  if (answer.state === "introduced") return { kind: "introduced" };

  const followup = answer.followup;
  if (followup !== null && followupOutcome(followup, now) === "open") {
    return { kind: "followup_waiting", dueAt: followup.replyDueAt };
  }

  if (answer.state === "not_read_in_time") return { kind: "not_read_in_time" };
  if (answer.state === "read") return { kind: "read" };

  const markedAt = addDays(answer.createdAt, UNREAD_RETURN_DAYS);
  return { kind: "waiting", notReadInTimeAt: markedAt > now ? markedAt : null };
}

/**
 * What became of a follow-up: he replied, the time to reply ran out, or it
 * is still open. The server accepts a reply up to and including the moment
 * it is due, so that moment still counts as open.
 */
export function followupOutcome(
  followup: Pick<NonNullable<MyAnswer["followup"]>, "reply" | "replyDueAt">,
  now: Date,
): "replied" | "ran_out" | "open" {
  if (followup.reply !== null) return "replied";
  return followup.replyDueAt < now ? "ran_out" : "open";
}

/** Whole hours left before `dueAt`, never below zero. */
export function hoursLeft(dueAt: Date, now: Date): number {
  return Math.max(0, Math.floor(hoursBetween(now, dueAt)));
}

// ------------------------------------------------------- the open questions

/** A question stops taking answers this long after it was asked, even if it never fills. */
export function closesOn(openedAt: Date): Date {
  return addDays(openedAt, QUESTION_OPEN_DAYS);
}

/**
 * Why the list of questions he may answer is empty, in the order the server
 * itself checks: what stops him writing anything at all comes before his
 * allowance, and only then is it simply that no question fits him now.
 */
export type NoQuestionsReason =
  | { kind: "locked_out"; until: Date }
  | { kind: "owes_response" }
  | { kind: "no_allowance" }
  | { kind: "none_open" };

export function whyNoQuestions(
  input: { lockedOutUntil: Date | null; owesResponse: boolean; answersLeft: number },
  now: Date,
): NoQuestionsReason {
  if (input.lockedOutUntil !== null && input.lockedOutUntil > now) {
    return { kind: "locked_out", until: input.lockedOutUntil };
  }
  if (input.owesResponse) return { kind: "owes_response" };
  if (input.answersLeft <= 0) return { kind: "no_allowance" };
  return { kind: "none_open" };
}

/**
 * When the oldest answer that still counts against this week's allowance
 * stops counting, or null if none counts.
 *
 * An answer counts from the moment it is written for WEEK_DAYS, unless it was
 * not read in time, in which case it has stopped counting already. One he
 * took back still counts, as the server counts it. This is a fact about his
 * past answers, not a promise of a new one: the allowance itself can change
 * as the city's numbers change.
 */
export function oldestCountedAnswerStopsCounting(
  answers: readonly Pick<MyAnswer, "createdAt" | "state">[],
  now: Date,
): Date | null {
  const weekAgo = addDays(now, -WEEK_DAYS);
  let oldest: Date | null = null;
  for (const answer of answers) {
    if (answer.state === "not_read_in_time") continue;
    if (!(answer.createdAt > weekAgo)) continue;
    if (oldest === null || answer.createdAt < oldest) oldest = answer.createdAt;
  }
  return oldest === null ? null : addDays(oldest, WEEK_DAYS);
}

// ---------------------------------------------------------- his answers

/** The longest period the Readout reports on. Home lists the answers written in it. */
export const RECENT_DAYS = Math.max(...REPORT_PERIODS_DAYS);

/**
 * His answers split into those written in the last RECENT_DAYS days, newest
 * first as given, and a count of older ones. Home shows only the recent ones,
 * so the screen stays about what is happening now.
 */
export function splitRecent<T extends Pick<MyAnswer, "createdAt">>(
  answers: readonly T[],
  now: Date,
): { recent: T[]; olderCount: number } {
  const since = addDays(now, -RECENT_DAYS);
  const recent = answers.filter((answer) => answer.createdAt > since);
  return { recent, olderCount: answers.length - recent.length };
}

// ---------------------------------------------------- introductions to him

type IntroductionFacts = Pick<IntroductionSummary, "myRole" | "status" | "needsMyResponse" | "respondBy">;

/**
 * The introduction waiting for his yes or his step back, if there is one.
 * While one waits he cannot write another answer, so home says so first.
 * If there are several, the one due soonest.
 */
export function introductionAwaitingMe<T extends IntroductionFacts>(introductions: readonly T[]): T | null {
  const waiting = introductions.filter(
    (introduction) =>
      introduction.myRole === "answerer" && introduction.status === "offered" && introduction.needsMyResponse,
  );
  const dueTime = (introduction: T) => introduction.respondBy?.getTime() ?? Number.POSITIVE_INFINITY;
  return [...waiting].sort((a, b) => dueTime(a) - dueTime(b))[0] ?? null;
}
