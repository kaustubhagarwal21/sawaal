import type { Decision } from "@/config/options";
import { UNREAD_RETURN_DAYS } from "@/config/rules";

import { addDays } from "./time";

/**
 * How an answer left the asker's hands, when it has.
 *
 * Two things write the one column that marks it, `slotReturnedAt`:
 *
 *   not_read_in_time  she did not decide on it within UNREAD_RETURN_DAYS, and
 *                     the job that settles this (returnUnreadSlots) gave its
 *                     writer his slot back
 *   taken_back        its writer took it back ("Stop showing my profile to
 *                     this person", for someone whose question he answered
 *                     and who has not introduced herself): from then on it
 *                     shows her nothing of him and nothing more can be done
 *                     with it, but the slot it used stays used
 *
 * The two must be told apart, because only the first gives a slot back. If
 * taking an answer back returned its slot too, a writer could answer, wait to
 * be read, take the answer back and answer again: more of her attention than
 * the weekly allowance gives anyone.
 *
 * No column is needed to tell them apart. The job marks only an answer that
 * is undecided, and never sooner than UNREAD_RETURN_DAYS after it was written.
 * Anything else that carries the mark was taken back: a decided answer, or an
 * undecided one marked before its days were up. (Taking back an undecided
 * answer whose days are already up writes nothing: it had timed out anyway,
 * and the job then marks it as not read in time and tells its writer. See
 * `takeBackUnlessNamed` in src/server/safety.ts.)
 *
 * This is the one place the test is made. Every reader that must tell the two
 * apart (his answers, her question page, the allowance, the visibility rule)
 * asks it.
 */
export type AnswerReturn = "not_read_in_time" | "taken_back";

/** What is needed of an answer to tell how it left her hands. */
export type ReturnFacts = { decision: Decision | null; slotReturnedAt: Date | null; createdAt: Date };

/** How this answer left her hands, or null if nothing has marked it. */
export function howAnswerReturned(answer: ReturnFacts): AnswerReturn | null {
  if (answer.slotReturnedAt === null) return null;
  const timedOut = answer.decision === null && answer.slotReturnedAt >= addDays(answer.createdAt, UNREAD_RETURN_DAYS);
  return timedOut ? "not_read_in_time" : "taken_back";
}

/** Its writer took it back: nothing more can be done with it, and it still counts against his week. */
export function wasTakenBack(answer: ReturnFacts): boolean {
  return howAnswerReturned(answer) === "taken_back";
}

/** It was not read in time and the job gave its writer the slot back: it no longer counts against his week. */
export function slotCameBack(answer: ReturnFacts): boolean {
  return howAnswerReturned(answer) === "not_read_in_time";
}
