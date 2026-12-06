import { ANSWERS_PER_QUESTION } from "@/config/rules";
import type { IntroductionSummary } from "@/server/introductions";
import type { MyQuestion } from "@/server/questions";

import { plural } from "../ask/writing";
import { formatDay } from "../question/dates";

/**
 * What the home screen says to someone who asks, worked out from what the
 * server returns. Kept apart from the page so that it can be tested.
 */

// ------------------------------------------------------------------ Seen by

/** The least a "Seen by" line carries, in today's shape and in the one agreed for the Seen-by screen. */
type SeenByLine = { viewerId: string | null; viewerName: string | null };

/**
 * How many people can see her profile. Someone named is counted once however
 * many reasons they have. Someone unnamed (a person whose question she
 * answered and who has not introduced herself) is counted once per line:
 * merging two such lines would tell her that two questions came from the
 * same person, which is exactly what she must not learn.
 */
export function seenByCount(lines: readonly SeenByLine[]): number {
  const named = new Set<string>();
  let unnamed = 0;
  for (const line of lines) {
    if (line.viewerId !== null && line.viewerName !== null) named.add(line.viewerId);
    else unnamed += 1;
  }
  return named.size + unnamed;
}

export function seenByNoun(count: number): string {
  return count === 1 ? "person" : "people";
}

/** The sentence under "Seen by N people": why the number is what it is. */
export function seenBySentence(count: number): string {
  if (count === 0) {
    return "Nobody is listed here, so nobody can find you. Your profile opens only to someone you choose.";
  }
  return "Each of them can see your profile because of something you chose to do, and you can end it whenever you like.";
}

// -------------------------------------------------------------- her questions

/**
 * Her current question is the newest one that still needs something: it is
 * taking answers, or answers are waiting for her decision. Everything else is
 * an earlier question.
 */
export function splitQuestions(questions: readonly MyQuestion[]): { current: MyQuestion | null; earlier: MyQuestion[] } {
  const current = questions.find((question) => question.acceptingAnswers || question.undecidedCount > 0) ?? null;
  return { current, earlier: questions.filter((question) => question !== current) };
}

/** The lines and the button for her current question on the home screen. */
export function currentQuestionSummary(question: MyQuestion): { counts: string; status: string; action: string } {
  const status = question.acceptingAnswers ? "Still taking answers." : "Closed to new answers.";
  if (question.answersCount === 0) return { counts: "No answers yet.", status, action: "See your question" };

  const counts = `${question.answersCount} of ${ANSWERS_PER_QUESTION} answers so far.`;
  const waiting =
    question.undecidedCount === 0
      ? "You have decided on every one."
      : `${question.undecidedCount} waiting for your decision.`;
  return { counts: `${counts} ${waiting}`, status, action: "Read the answers" };
}

/** One earlier question in the list: when it was asked and how many answers it had. */
export function earlierQuestionLine(question: MyQuestion): string {
  return `Asked on ${formatDay(question.openedAt)}. ${plural(question.answersCount, "answer")}.`;
}

// ------------------------------------------------------------- introductions

export type IntroductionCounts = { waiting: number; open: number; yourTurn: number };

/** Her introductions as the one who asked: waiting for a response, open, and open with the next word hers. */
export function askerIntroductionCounts(
  summaries: readonly Pick<IntroductionSummary, "myRole" | "status" | "needsMyResponse">[],
): IntroductionCounts {
  const hers = summaries.filter((summary) => summary.myRole === "asker");
  const open = hers.filter((summary) => summary.status === "open");
  return {
    waiting: hers.filter((summary) => summary.status === "offered").length,
    open: open.length,
    yourTurn: open.filter((summary) => summary.needsMyResponse).length,
  };
}

/** Null when nothing is waiting or open. */
export function introductionsSentence(counts: IntroductionCounts): string | null {
  const parts: string[] = [];
  if (counts.waiting > 0) {
    parts.push(`${plural(counts.waiting, "introduction")} ${counts.waiting === 1 ? "is" : "are"} waiting for a response.`);
  }
  if (counts.open > 0) {
    const open = `${plural(counts.open, "conversation")} ${counts.open === 1 ? "is" : "are"} open`;
    parts.push(counts.yourTurn > 0 ? `${open}, and ${counts.yourTurn} ${counts.yourTurn === 1 ? "is" : "are"} waiting for your reply.` : `${open}.`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

// ------------------------------------------------------------------ notices

export function noticesSentence(count: number): string {
  return `You have ${plural(count, "new notice")}.`;
}
