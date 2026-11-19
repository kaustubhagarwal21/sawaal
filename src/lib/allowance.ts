import { ALLOWANCE_DEFAULT, ALLOWANCE_MAX, ALLOWANCE_MIN, ANSWERS_PER_QUESTION } from "@/config/rules";

/**
 * The arithmetic that turns a lopsided city into equal turns.
 *
 * Reading is the scarce thing. Each question asked creates room for eight
 * answers to be read, and that room is shared equally among the answerers.
 * Nothing is promised that the city's askers did not actually create.
 */

/** How many answers the city has room for this week. */
export function cityCapacity(questionsOpenedThisWeek: number): number {
  return questionsOpenedThisWeek * ANSWERS_PER_QUESTION;
}

/**
 * Answers each admitted answerer may write this week. The same for everyone:
 * it cannot be bought, earned or lost.
 *
 * Rounded up, so that the questions can fill even when not everyone uses
 * their turn; the fair draw then gives first call to whoever was read least.
 */
export function weeklyAllowance(capacity: number, admittedAnswerers: number): number {
  if (admittedAnswerers === 0) return ALLOWANCE_DEFAULT;
  const share = Math.ceil(capacity / admittedAnswerers);
  return Math.min(ALLOWANCE_MAX, Math.max(ALLOWANCE_MIN, share));
}

/**
 * How many more answerers the city can admit. A person is admitted only
 * while there is at least one answer a week for everyone already in; the
 * rest wait for a place and are told where they stand.
 */
export function placesFree(capacity: number, admittedAnswerers: number): number {
  return Math.max(0, capacity - admittedAnswerers);
}
