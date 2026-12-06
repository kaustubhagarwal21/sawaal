import { CITY_OPENS_AT_ASKERS, REPORT_PERIODS_DAYS, WEEK_DAYS } from "@/config/rules";

import { cityCapacity, weeklyAllowance } from "./allowance";
import { inTen, shareWithNone } from "./odds";

/**
 * The arithmetic behind the two what-if sliders on the Board.
 *
 * A visitor chooses how lopsided a city is and how often its askers ask, and
 * the Board says what the product's own rules would then give the people who
 * answer: the weekly allowance, the chance of being read at all, and how long
 * introductions would take. The allowance comes from the same two functions
 * the server uses (src/lib/allowance.ts), so the sliders can never describe
 * rules the product does not enforce.
 *
 * It is arithmetic, not a forecast. People are not averages, and the rate at
 * which answers lead to introductions is held at the city's present figure,
 * because nobody knows how it would move.
 */

/** The ratio slider runs from a balanced city to a very lopsided one. */
export const RATIO_RANGE = { min: 1, max: 8, step: 0.5 } as const;

/** The questions slider, and where it starts: two questions a month is the pace the demo city is built around. */
export const QUESTIONS_RANGE = { min: 1, max: 8, step: 1, start: 2 } as const;

/** How far ahead "still no introduction" looks: about two months, long enough for luck to start evening out. */
export const HORIZON_WEEKS = 8;

/** A month here is the Board's longer period, four weeks, so the sliders speak the Board's language. */
const WEEKS_PER_MONTH = REPORT_PERIODS_DAYS[REPORT_PERIODS_DAYS.length - 1] / WEEK_DAYS;

export type WhatIfInputs = {
  /** How many askers the city has. The sums are done for a city of real size so that people stay whole. */
  askers: number;
  answerersPerAsker: number;
  questionsPerAskerPerMonth: number;
  /** The city's present rate: introductions made for every answer written. Null when there is nothing to base it on. */
  introductionsPerAnswer: number | null;
};

export type WhatIfResult = {
  askers: number;
  /** Everyone who answers, with a place or waiting for one. */
  answerers: number;
  /** Questions asked in a week, on average. Not always a whole number: 30 askers asking once a month ask 7.5 a week. */
  questionsPerWeek: number;
  /** Answers those questions have room for in a week. */
  capacity: number;
  /** A place exists only while there is room for everyone already in to write one answer a week. */
  withAPlace: number;
  waiting: number;
  /** Answers each answerer with a place may write in a week. */
  allowance: number;
  /** Between 0 and 1: the most answerers who could have an answer read in a week, as a share of all of them. */
  shareReadable: number;
  /** Answers an answerer with a place writes in a week, on average, if everyone uses every turn. */
  answersPerWeek: number;
  /** For an answerer with a place, at the city's present rate. Null when there is no rate to use. */
  weeksBetweenIntroductions: number | null;
  /** Between 0 and 1: answerers, the waiting included, with no introduction after HORIZON_WEEKS. Null without a rate. */
  shareWithNoIntroduction: number | null;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * What the rules would give a city with these numbers.
 *
 * Values outside the sliders' ranges are brought inside them, and the
 * questions are counted whole, so every result is defined: there is always
 * at least one asker, one answerer and room for some answers.
 */
export function whatIf(inputs: WhatIfInputs): WhatIfResult {
  const askers = Math.max(1, Math.round(inputs.askers));
  const ratio = clamp(inputs.answerersPerAsker, RATIO_RANGE.min, RATIO_RANGE.max);
  const questionsPerMonth = Math.round(clamp(inputs.questionsPerAskerPerMonth, QUESTIONS_RANGE.min, QUESTIONS_RANGE.max));

  const answerers = Math.round(askers * ratio);
  const questionsPerWeek = (askers * questionsPerMonth) / WEEKS_PER_MONTH;
  const capacity = cityCapacity(questionsPerWeek);
  // The server admits answerers while there are fewer of them than the room
  // for answers. In a steady week that leaves this many with a place.
  const withAPlace = Math.min(answerers, capacity);
  const waiting = answerers - withAPlace;
  const allowance = weeklyAllowance(capacity, withAPlace);

  // The allowance is rounded up, so when everyone uses every turn the
  // questions fill first; the fair draw then shares the room out, and each
  // person writes the room divided among them. With few answerers the
  // allowance is the limit instead, and some questions never fill.
  const answersPerWeek = Math.min(allowance, capacity / withAPlace);

  const rate =
    inputs.introductionsPerAnswer !== null && inputs.introductionsPerAnswer > 0
      ? Math.min(1, inputs.introductionsPerAnswer)
      : null;

  return {
    askers,
    answerers,
    questionsPerWeek,
    capacity,
    withAPlace,
    waiting,
    allowance,
    shareReadable: withAPlace / answerers,
    answersPerWeek,
    weeksBetweenIntroductions: rate === null ? null : 1 / (answersPerWeek * rate),
    // Those still waiting for a place have written nothing, so none of them
    // has had an introduction. Leaving them out would flatter the figure.
    shareWithNoIntroduction:
      rate === null
        ? null
        : (waiting + withAPlace * shareWithNone(rate, answersPerWeek * HORIZON_WEEKS)) / answerers,
  };
}

/**
 * Where the ratio slider starts: the city's real figure, moved to the
 * nearest point the slider can show. A city with no askers has no ratio, so
 * the slider starts at its lowest point, a balanced city.
 */
export function startingRatio(cityRatio: number | null): number {
  if (cityRatio === null) return RATIO_RANGE.min;
  const onAStep = Math.round(cityRatio / RATIO_RANGE.step) * RATIO_RANGE.step;
  return clamp(onAStep, RATIO_RANGE.min, RATIO_RANGE.max);
}

/** The size of city to do the sums for: the city's own askers, or the number a city needs before it opens. */
export function askersForWhatIf(cityAskers: number): number {
  return cityAskers > 0 ? cityAskers : CITY_OPENS_AT_ASKERS;
}

// ------------------------------------------------------------------ words

/** "1 answer a week", "about 1.7 answers a week". */
export function answersAWeek(answers: number): string {
  if (Number.isInteger(answers)) return `${answers} ${answers === 1 ? "answer" : "answers"} a week`;
  const tenths = Math.round(answers * 10) / 10;
  return `about ${tenths} ${tenths === 1 ? "answer" : "answers"} a week`;
}

/** "about one introduction every 12 weeks", for the number of weeks between two introductions. */
export function introductionEvery(weeks: number): string {
  if (weeks < 0.5) return "more than one introduction a week";
  const whole = Math.round(weeks);
  if (whole === 1) return "about one introduction a week";
  return `about one introduction every ${whole} weeks`;
}

/** "about 6 in 10 answerers", "nearly every answerer", "every answerer": a share of all answerers, in words. */
export function answerersInTen(share: number): string {
  if (share >= 1) return "every answerer";
  const words = inTen(share);
  if (words === "nearly everyone") return "nearly every answerer";
  return `${words} answerers`;
}
