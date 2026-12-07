import { INTENT_LABELS, INTENTS, type AnswerTag, type IntroductionStatus } from "@/config/options";
import {
  ANSWERS_PER_QUESTION,
  FIRST_INTRODUCTION_FREE,
  FOLLOWUP_REPLY_HOURS,
  INTRODUCTION_FEE_INR,
  KEEP_DAYS,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
} from "@/config/rules";
import type { WhoMayAnswer } from "@/lib/eligibility";
import { addDays, addHours, hoursBetween } from "@/lib/time";
import type { AnswerForAsker, QuestionForAsker } from "@/server/questions";

import { OWN_CHOICE, orList } from "../ask/writing";

import { formatDay, formatDayAndTime } from "./dates";

/**
 * What the question screen says about each answer and about the question as
 * a whole, worked out from what the server returns. Kept apart from the page
 * so that every rule here can be tested without a browser.
 */

// ------------------------------------------------------------- one answer

export type AnswerState = "undecided" | "kept" | "passed" | "introduced" | "timed_out" | "taken_back";

/**
 * Where an answer stands for her. Her introduction comes first. Then whether
 * its writer took it back, which ends whatever her keep or pass still allowed
 * (and is never shown as "not read in time"). Then her decision: an answer
 * that timed out was never decided on.
 */
export function answerState(answer: Pick<AnswerForAsker, "decision" | "timedOut" | "takenBack">): AnswerState {
  if (answer.decision === "introduce") return "introduced";
  if (answer.takenBack) return "taken_back";
  if (answer.decision === "keep") return "kept";
  if (answer.decision === "pass") return "passed";
  return answer.timedOut ? "timed_out" : "undecided";
}

/** She has read an answer from the moment she first decides anything about it. That is when the tick goes in. */
export function isRead(answer: Pick<AnswerForAsker, "readAt" | "decision">): boolean {
  return answer.readAt !== null || answer.decision !== null;
}

/**
 * The word in the margin beside an answer she has decided on, in her red pen.
 * The margin is narrow, so a long word carries a soft hyphen to break at.
 */
export function marginWord(state: AnswerState): string | null {
  if (state === "kept") return "kept";
  if (state === "passed") return "passed";
  if (state === "introduced") return "intro­duced";
  return null;
}

/** Her tags as she would scribble them in the margin. */
export const TAG_MARGIN_WORDS: Record<AnswerTag, string> = {
  specific: "specific",
  funny: "funny",
  thoughtful: "thought­ful",
  generic: "generic",
  too_long: "too long",
};

/** How recently a mark must have been made for its tick to be drawn on screen rather than simply shown. */
const JUST_MARKED_MS = 60_000;

/** True for an answer she read a moment ago, so that its tick is drawn once and never again. */
export function justMarked(readAt: Date | null, now: Date): boolean {
  if (readAt === null) return false;
  const age = now.getTime() - readAt.getTime();
  return age >= 0 && age < JUST_MARKED_MS;
}

/** Answers still waiting for her decision. One that timed out, or that its writer took back, is not waiting for anything. */
export function undecidedCount(answers: readonly Pick<AnswerForAsker, "decision" | "timedOut" | "takenBack">[]): number {
  return answers.filter((answer) => answerState(answer) === "undecided").length;
}

export function introductionsLeft(question: Pick<QuestionForAsker, "introductionsUsed" | "introductionsAllowed">): number {
  return Math.max(0, question.introductionsAllowed - question.introductionsUsed);
}

type Decidable = Pick<AnswerForAsker, "decision" | "timedOut" | "takenBack" | "profileOpen">;

/**
 * Whether to offer "Introduce myself" on an answer: one she has not decided
 * on or is keeping, while she may still see its writer (which ends when a
 * keep runs out or either of them blocks the other), and while the question
 * has introductions left. The server checks all of this again.
 */
export function canIntroduce(answer: Decidable, left: number): boolean {
  const state = answerState(answer);
  return (state === "undecided" || state === "kept") && answer.profileOpen && left > 0;
}

/** One follow-up, on a kept answer, while the keep lasts. */
export function canAskFollowup(answer: Decidable & Pick<AnswerForAsker, "followup">): boolean {
  return answerState(answer) === "kept" && answer.profileOpen && answer.followup === null;
}

type Followup = NonNullable<AnswerForAsker["followup"]>;

export type FollowupStatus = { kind: "replied" } | { kind: "waiting"; until: Date } | { kind: "expired" };

/** Where her follow-up stands: answered, still within the writer's time to reply, or past it. */
export function followupStatus(followup: Followup, now: Date): FollowupStatus {
  if (followup.reply !== null) return { kind: "replied" };
  const until = addHours(followup.askedAt, FOLLOWUP_REPLY_HOURS);
  return until > now ? { kind: "waiting", until } : { kind: "expired" };
}

export function followupStatusSentence(status: FollowupStatus): string | null {
  if (status.kind === "waiting") {
    return `No reply yet. The writer has until ${formatDayAndTime(status.until)} to reply, and still does not know who asked.`;
  }
  if (status.kind === "expired") return `No reply came within ${FOLLOWUP_REPLY_HOURS} hours.`;
  return null;
}

/**
 * The line under her follow-up while it has no reply. Once its writer took
 * the answer back the follow-up no longer waits for him (the server refuses a
 * reply), so she is not told that one may still come.
 */
export function followupLine(followup: Followup, takenBack: boolean, now: Date): string | null {
  if (followup.reply === null && takenBack) return "No reply will come: its writer took the answer back.";
  return followupStatusSentence(followupStatus(followup, now));
}

/**
 * Reads the follow-up form: one of the presets (sent as its position in the
 * list) or her own words. Her own words are checked by the server.
 */
export function followupTextFrom(
  choice: string,
  ownWords: string,
  presets: readonly string[],
): { ok: true; text: string } | { ok: false; message: string } {
  if (choice === OWN_CHOICE) return { ok: true, text: ownWords };
  const preset = /^\d+$/.test(choice) ? presets[Number(choice)] : undefined;
  if (preset === undefined) return { ok: false, message: "Choose one of the follow-ups, or write your own." };
  return { ok: true, text: preset };
}

/** The tags after one more tap on `tag`: on if it was off, off if it was on. */
export function toggledTags(current: readonly string[], tag: string): string[] {
  return current.includes(tag) ? current.filter((each) => each !== tag) : [...current, tag];
}

/**
 * What she is told about an introduction she made through an answer. When it
 * did not go ahead she is told plainly, without a reason, and that her
 * profile is closed to him again.
 */
export function introductionSentence(status: IntroductionStatus, firstName: string | null): string {
  const who = firstName ?? "The person who wrote this answer";
  switch (status) {
    case "offered":
      return "You introduced yourself. It is waiting for a reply.";
    case "open":
      return `${who} said yes. Your conversation is open.`;
    case "declined":
      return `${who} did not take up the introduction and can no longer see your profile.`;
    case "lapsed":
      return `No reply came in time, so the introduction ended. ${who} can no longer see your profile.`;
    case "withdrawn":
      return `You withdrew the introduction. ${who} can no longer see your profile.`;
    case "closed":
      return "The conversation has been closed.";
  }
}

export function introductionLinkLabel(status: IntroductionStatus): string {
  return status === "open" ? "Open the conversation" : "See the introduction";
}

/**
 * The pencilled line under an answer, saying where it stands. Null when the
 * buttons say enough. `firstName` is the writer's, or null once she may no
 * longer see who he is.
 */
export function answerNote(answer: Decidable & Pick<AnswerForAsker, "introduction">, firstName: string | null): string | null {
  const state = answerState(answer);
  if (state === "timed_out") return "Not read in time, so it went back to its writer. Nothing more can be done with it.";
  if (state === "taken_back") return "Its writer took this answer back. You can still read it, but nothing more can be done with it.";
  if (state === "passed") return "Passed. Its writer is told only that it was read.";
  if (state === "introduced" && answer.introduction !== null) {
    return introductionSentence(answer.introduction.status, firstName);
  }
  if (!answer.profileOpen) return "This answer can no longer lead to an introduction.";
  if (state === "kept") {
    return `Kept. For ${KEEP_DAYS} days after keeping it you can ask one follow-up or introduce yourself.`;
  }
  return null;
}

// -------------------------------------------------------- the whole question

/** The line under the question: when it was asked, how full it is, and whether it is still taking answers. */
export function questionStatusLine(
  question: Pick<QuestionForAsker, "openedAt" | "answersCount" | "acceptingAnswers" | "status">,
  now: Date,
): string {
  const asked = `Asked on ${formatDay(question.openedAt)}. ${question.answersCount} of ${ANSWERS_PER_QUESTION} answers.`;
  const lastDay = addDays(question.openedAt, QUESTION_OPEN_DAYS);
  if (question.acceptingAnswers) return `${asked} Taking answers until ${formatDay(lastDay)}.`;
  if (question.answersCount >= ANSWERS_PER_QUESTION) return `${asked} It has all the answers it can take.`;
  if (question.status === "closed" || lastDay > now) return `${asked} Closed to new answers.`;
  // Still marked open, but its days have run out.
  return `${asked} It stopped taking answers on ${formatDay(lastDay)}.`;
}

/**
 * Nothing on the page waits for her: no answer is undecided, and either
 * answers came or the question has stopped taking them. A question still
 * open with no answers yet is not settled, it is waiting.
 */
export function questionSettled(question: {
  acceptingAnswers: boolean;
  answers: readonly Pick<AnswerForAsker, "decision" | "timedOut" | "takenBack">[];
}): boolean {
  return undecidedCount(question.answers) === 0 && (question.answers.length > 0 || !question.acceptingAnswers);
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Her "who may answer" choices in one line, so she can see what she asked for. */
export function filtersInWords(filters: WhoMayAnswer): string {
  const parts = [`aged ${filters.minAge} to ${filters.maxAge}`];
  const intents = INTENTS.filter((intent) => filters.intents.includes(intent));
  if (intents.length > 0) parts.push(`looking for ${orList(intents.map((intent) => lowerFirst(INTENT_LABELS[intent])))}`);
  if (filters.requireSharedLanguage) parts.push("speaks one of your languages");
  if (filters.requireSameHomeState) parts.push("from your home state");
  return `Who may answer: ${parts.join("; ")}.`;
}

/** The introduction rule in three pieces: `terms` is the words that name the terms, or null when it names none. */
export type IntroductionRuleParts = { before: string; terms: string | null; after: string };

/**
 * Said once on the page: how many introductions a question allows, and what
 * an introduction can cost the person who receives it. She should know that
 * his yes may cost him money before she sends one. The fee comes back in
 * several cases; one line cannot hold them all, so it gives the one her
 * silence decides and sends her to the terms for the rest.
 *
 * In pieces so that the page can make the words that name the terms a link
 * to /legal/terms, as the line he reads before answering does: nothing else
 * on her signed-in screens leads there. Once the limit is reached the line is
 * about the limit alone and names no terms.
 */
export function introductionRuleParts(used: number, allowed: number): IntroductionRuleParts {
  if (used >= allowed) {
    return {
      before: `One question can lead to at most ${allowed} introductions, and this one has led to ${used}.`,
      terms: null,
      after: "",
    };
  }
  const made = used > 0 ? ` You have made ${used}.` : "";
  const firstFree = FIRST_INTRODUCTION_FREE ? " (their first introduction is free)" : "";
  return {
    before:
      `One question can lead to at most ${allowed} introductions.${made} ` +
      `The person you introduce yourself to pays Rs ${INTRODUCTION_FEE_INR} only if they say yes${firstFree}, ` +
      "and gets it back in the cases listed in ",
    terms: "the terms",
    after: `, for example if you send nothing within ${REFUND_IF_SILENT_DAYS} days of their yes.`,
  };
}

/** The same line as one piece of text. */
export function introductionRuleSentence(used: number, allowed: number): string {
  const { before, terms, after } = introductionRuleParts(used, allowed);
  return `${before}${terms ?? ""}${after}`;
}

/** Rows of one question's answers, as the server's reading rows give them. */
export type AnswerTiming = { questionId: string; openedAt: Date; answeredAt: Date };

/** For each question that has answers, the hours from it being asked to its first answer. */
export function hoursToFirstAnswer(rows: readonly AnswerTiming[]): number[] {
  const first = new Map<string, AnswerTiming>();
  for (const row of rows) {
    const earliest = first.get(row.questionId);
    if (earliest === undefined || row.answeredAt < earliest.answeredAt) first.set(row.questionId, row);
  }
  return [...first.values()].map((row) => Math.max(0, hoursBetween(row.openedAt, row.answeredAt)));
}

/**
 * When answers usually start to come, as a past figure for her city. Null
 * when the city has no recent history to measure, because an invented
 * figure would be a promise.
 */
export function firstAnswerSentence(medianHours: number | null, cityName: string, days: number): string | null {
  if (medianHours === null) return null;
  let within: string;
  if (medianHours <= 1) within = "within an hour";
  else if (medianHours <= 36) within = `within ${Math.ceil(medianHours)} hours`;
  else within = `within ${Math.ceil(medianHours / 24)} days`;
  return `In ${cityName} over the last ${days} days, half of the questions that were answered had their first answer ${within}.`;
}
