import { ANSWERS_PER_QUESTION } from "@/config/rules";

import { weeklyAllowance } from "./allowance";

/**
 * A month-by-month model of one city.
 *
 * A dating market is a flow, not a stock. People who pair off leave, and
 * they leave from both sides in equal numbers, so the scarcer side shrinks
 * faster in proportion. Unless new askers keep arriving, a city that opens
 * at four answerers per asker drifts to five, then six. This model exists to
 * show that drift, and what it does to waits and to money, before any is spent.
 *
 * It is deliberately simple arithmetic. Every input is an assumption that
 * the founder's page lets you change.
 */

export type MarketInputs = {
  months: number;
  startAskers: number;
  startAnswerers: number;
  /** New members finishing joining each month. */
  newAskersPerMonth: number;
  newAnswerersPerMonth: number;
  /** Share of askers who post a question in a given week. */
  weeklyAskShare: number;
  /** Introductions made per question asked. */
  introductionsPerQuestion: number;
  /** Share of introductions the answerer says yes to. */
  yesShare: number;
  /** Share of yeses after which the two stop using the product within the month, because it worked. */
  pairedOffShare: number;
  /** Share of members who simply drift away each month. */
  driftAwayShare: number;
  /** Share of yeses that are paid for (not someone's free first, not a waiver). */
  paidShare: number;
  /** Share of payments that are kept (not refunded). */
  keptShare: number;
  feeInr: number;
};

export type MarketMonth = {
  month: number;
  askers: number;
  answerers: number;
  /** Null when there are no askers. */
  answerersPerAsker: number | null;
  questionsPerWeek: number;
  /** Answers the city has room for each week. */
  capacityPerWeek: number;
  /** Answerers with a place, and those waiting for one. */
  admitted: number;
  waiting: number;
  /** Answers each admitted answerer may write a week. */
  allowance: number;
  introductions: number;
  yeses: number;
  pairedOff: number;
  revenueInr: number;
};

const WEEKS_PER_MONTH = 52 / 12;

export function simulateMarket(inputs: MarketInputs): MarketMonth[] {
  const months: MarketMonth[] = [];
  let askers = inputs.startAskers;
  let answerers = inputs.startAnswerers;

  for (let month = 1; month <= inputs.months; month += 1) {
    const questionsPerWeek = askers * inputs.weeklyAskShare;
    const capacityPerWeek = questionsPerWeek * ANSWERS_PER_QUESTION;
    // A place exists only while everyone already in can still write one answer a week.
    const admitted = Math.min(answerers, capacityPerWeek);
    const waiting = answerers - admitted;

    const introductions = questionsPerWeek * WEEKS_PER_MONTH * inputs.introductionsPerQuestion;
    const yeses = introductions * inputs.yesShare;
    // Nobody can pair off with more people than are there.
    const pairedOff = Math.min(yeses * inputs.pairedOffShare, askers, answerers);
    const revenueInr = yeses * inputs.paidShare * inputs.keptShare * inputs.feeInr;

    months.push({
      month,
      askers: Math.round(askers),
      answerers: Math.round(answerers),
      answerersPerAsker: askers >= 0.5 ? Math.round((answerers / askers) * 10) / 10 : null,
      questionsPerWeek: Math.round(questionsPerWeek),
      capacityPerWeek: Math.round(capacityPerWeek),
      admitted: Math.round(admitted),
      waiting: Math.round(waiting),
      allowance: weeklyAllowance(Math.round(capacityPerWeek), Math.round(admitted)),
      introductions: Math.round(introductions),
      yeses: Math.round(yeses),
      pairedOff: Math.round(pairedOff),
      revenueInr: Math.round(revenueInr),
    });

    // Each pairing removes one person from each side; drift removes a share of whoever is left.
    askers = Math.max(0, (askers - pairedOff) * (1 - inputs.driftAwayShare) + inputs.newAskersPerMonth);
    answerers = Math.max(0, (answerers - pairedOff) * (1 - inputs.driftAwayShare) + inputs.newAnswerersPerMonth);
  }
  return months;
}

export function totalRevenue(months: readonly MarketMonth[]): number {
  return months.reduce((sum, month) => sum + month.revenueInr, 0);
}
