import { ANSWER_TAG_LABELS, type CityId } from "@/config/options";
import {
  ANSWERS_PER_QUESTION,
  CITY_OPENS_AT_ASKERS,
  CITY_STOP_DAY,
  FIRST_INTRODUCTION_FREE,
  INTRODUCTION_FEE_INR,
  MAX_INTRODUCTIONS_PER_QUESTION,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  RESPONSE_WINDOW_HOURS,
  WAIVERS_PER_YEAR,
  WEEK_DAYS,
} from "@/config/rules";
import type { MarketInputs } from "@/lib/market";
import { REACH_DEFAULTS, reachFunnel } from "@/lib/reach";

import { DECISIONS, type Decision } from "./decisions";
import { countOf } from "./docs/types";

/**
 * What the founder's Books say that the database cannot: what the pilot is,
 * what it costs, what it can earn, what each measure is testing and the line
 * at which it fails.
 *
 * The figures counted from rows are worked out in src/server/books.ts; this
 * file holds the targets they are judged against and the words around them.
 * Two rules for anyone editing it:
 *  - A number that is a product rule is read from src/config/rules.ts and
 *    never typed here. The pilot's own targets are declared once, below.
 *  - A kill line is the one written on the decisions page, read from there,
 *    so the two pages cannot disagree.
 */

// ================================================================ the pilot

/** The pilot runs for this many days, in one city. */
export const PILOT_DAYS = 90;

/** The one city the pilot runs in. */
export const PILOT_CITY: CityId = "bengaluru";

/**
 * The single go or no-go number: this many different askers asking each week
 * by the last day of the pilot. It is a target for the pilot, not a rule of
 * the product, so it lives here and not in the rules.
 */
export const GO_NO_GO_ASKERS_PER_WEEK = 90;

/** What a verified page a family can read might cost: the next paid test, described and not built. */
export const FAMILY_PAGE_PRICE_INR = 999;

// =============================================================== formatting

const INDIAN_DIGITS = new Intl.NumberFormat("en-IN");

/** "1,063" or "10,00,000": numbers grouped the Indian way. */
export function grouped(amount: number): string {
  return INDIAN_DIGITS.format(Math.round(amount));
}

/** "Rs 9,655". */
export function inr(amount: number): string {
  return `Rs ${grouped(amount)}`;
}

/** "Rs 5.9 lakh". */
export function lakh(amount: number): string {
  return `Rs ${(amount / 100_000).toFixed(1)} lakh`;
}

/** "23%". */
export function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** A share as the decisions page writes it in a kill line: "20%", or "half". */
export function shareInWords(share: number): string {
  return share === 0.5 ? "half" : percent(share);
}

// ======================================================== the pilot measures

export const PILOT_MEASURE_IDS = [
  "verified_askers",
  "askers_this_week",
  "asked_soon_after_joining",
  "questions_introduced",
  "questions_filled",
  "answers_generic",
  "introductions_yes",
  "fees_refunded",
] as const;

export type PilotMeasureId = (typeof PILOT_MEASURE_IDS)[number];

export type MeasureDefinition = {
  id: PilotMeasureId;
  /** What the measure is called wherever it appears. */
  name: string;
  /** What exactly is counted, and out of what. */
  counts: string;
  /** A count of people or a share between 0 and 1. */
  kind: "count" | "share";
  threshold: number;
  /** The right side of the threshold. */
  side: "at_least" | "at_most";
  /** The day of the pilot by which a count must be reached; null for a share, which is judged at any time. */
  byDay: number | null;
};

/**
 * The first-year arithmetic below assumes that nine paid fees in ten are
 * kept. Refunds above the rest would make that arithmetic too generous, so
 * that is where the refund measure draws its line.
 */
const KEPT_SHARE = 0.9;
const REFUND_LIMIT = Math.round((1 - KEPT_SHARE) * 100) / 100;

export const PILOT_MEASURES: readonly MeasureDefinition[] = [
  {
    id: "verified_askers",
    name: "Verified askers in the city",
    counts: "Active members who may ask and whose identity has been checked.",
    kind: "count",
    threshold: CITY_OPENS_AT_ASKERS,
    side: "at_least",
    byDay: CITY_STOP_DAY,
  },
  {
    id: "askers_this_week",
    name: `Askers who asked in the last ${WEEK_DAYS} days`,
    counts: "Different people, however many questions each of them posted.",
    kind: "count",
    threshold: GO_NO_GO_ASKERS_PER_WEEK,
    side: "at_least",
    byDay: PILOT_DAYS,
  },
  {
    id: "asked_soon_after_joining",
    name: `Askers who asked within ${WEEK_DAYS} days of joining`,
    counts: `Of verified askers who joined at least ${WEEK_DAYS} days ago, so that each has had the whole time.`,
    kind: "share",
    threshold: 0.2,
    side: "at_least",
    byDay: null,
  },
  {
    id: "questions_introduced",
    name: "Questions that led to an introduction",
    counts: "Of questions that no longer take answers: closed, full, or out of days.",
    kind: "share",
    threshold: 0.25,
    side: "at_least",
    byDay: null,
  },
  {
    id: "questions_filled",
    name: `Questions that reached ${ANSWERS_PER_QUESTION} answers`,
    counts: `Of questions that no longer take answers, counting the answers written within ${QUESTION_OPEN_DAYS} days of posting.`,
    kind: "share",
    threshold: 0.5,
    side: "at_least",
    byDay: null,
  },
  {
    id: "answers_generic",
    name: `Tagged answers marked "${ANSWER_TAG_LABELS.generic.toLowerCase()}"`,
    counts: "Of the answers a reader tagged at all.",
    kind: "share",
    threshold: 0.5,
    side: "at_most",
    byDay: null,
  },
  {
    id: "introductions_yes",
    name: "Introductions answered yes",
    counts: `Of introductions answered either way, or left without an answer for ${RESPONSE_WINDOW_HOURS} hours.`,
    kind: "share",
    threshold: 0.6,
    side: "at_least",
    byDay: null,
  },
  {
    id: "fees_refunded",
    name: "Paid fees refunded",
    counts: "Of every fee charged.",
    kind: "share",
    threshold: REFUND_LIMIT,
    side: "at_most",
    byDay: null,
  },
];

export function measureDefinition(id: PilotMeasureId): MeasureDefinition {
  const found = PILOT_MEASURES.find((measure) => measure.id === id);
  if (!found) throw new Error(`No pilot measure is called "${id}".`);
  return found;
}

/** The threshold as a reader would say it: "at most half", or a count and the day it is due by. */
export function thresholdInWords(measure: MeasureDefinition): string {
  const amount = measure.kind === "count" ? grouped(measure.threshold) : shareInWords(measure.threshold);
  const by = measure.byDay === null ? "" : ` by day ${measure.byDay}`;
  return `${measure.side === "at_least" ? "at least" : "at most"} ${amount}${by}`;
}

/** The measure shown largest, at the top of the Books. */
export const GO_NO_GO_MEASURE: PilotMeasureId = "askers_this_week";

/** The measure behind the stop rule for the city. */
export const STOP_RULE_MEASURE: PilotMeasureId = "verified_askers";

// ============================================================== hypotheses

function decisionById(id: string): Decision {
  const found = DECISIONS.find((decision) => decision.id === id);
  if (!found) throw new Error(`The decisions page has no entry called "${id}".`);
  return found;
}

function killLineOf(decisionId: string): string {
  const line = decisionById(decisionId).killLine;
  if (line === undefined) throw new Error(`The decision "${decisionId}" has no kill line.`);
  return line;
}

export type Hypothesis = {
  /** The pilot measure that tests it, by the id the Books use. */
  measure: PilotMeasureId;
  believed: string;
  /** The decision whose kill line this is; null where the decisions page has none. */
  decisionId: string | null;
  /** The result that would prove the belief wrong. */
  killLine: string;
};

function fromDecision(measure: PilotMeasureId, decisionId: string, believed: string): Hypothesis {
  return { measure, believed, decisionId, killLine: killLineOf(decisionId) };
}

/** One belief for each pilot measure, in the order the measures are listed. */
export const HYPOTHESES: readonly Hypothesis[] = [
  fromDecision(
    "verified_askers",
    "city-gate",
    `That ${CITY_OPENS_AT_ASKERS} verified askers are enough to make a city worth answering in.`,
  ),
  fromDecision(
    "askers_this_week",
    "honest-money",
    "That askers in one city keep asking, week after week, in numbers worth opening a second city for.",
  ),
  fromDecision(
    "asked_soon_after_joining",
    "nobody-listed",
    "That being unlisted is reason enough to ask: a member who joins to ask posts a question soon.",
  ),
  fromDecision(
    "questions_introduced",
    "she-asks",
    "That a handful of short answers tells the asker enough to choose someone.",
  ),
  fromDecision(
    "questions_filled",
    "eight-no-timer",
    `That the equal weekly allowance fills a question with ${ANSWERS_PER_QUESTION} answers while it is open.`,
  ),
  fromDecision(
    "answers_generic",
    "follow-up-and-paste",
    "That a question asking for a detail from the answerer's own life draws answers worth reading.",
  ),
  fromDecision(
    "introductions_yes",
    "staged-reveal",
    "That a first name, a face and three lines are enough for a yes, even when the yes costs money.",
  ),
  {
    measure: "fees_refunded",
    believed: "That a person who pays is answered: the asker writes after the yes, so the fee is kept.",
    decisionId: null,
    killLine: `More than ${percent(REFUND_LIMIT)} of paid fees refunded: the revenue arithmetic here is too generous, and silence after a yes needs a remedy of its own.`,
  },
];

export function hypothesisFor(measure: PilotMeasureId): Hypothesis {
  const found = HYPOTHESES.find((hypothesis) => hypothesis.measure === measure);
  if (!found) throw new Error(`No hypothesis is tested by "${measure}".`);
  return found;
}

// =================================================================== costs

export type CostLine = {
  item: string;
  amountInr: number;
  /** One line: how the amount was arrived at. */
  basis: string;
  /** Where the figure was read; null when it is assumed, and then the basis says so. */
  source: string | null;
};

const DAYS_IN_A_YEAR = 365;

/** People on the pilot full time: the founder and one engineer. */
const PEOPLE = 2;

/** A year's pay for a software engineer with one to four years' experience. */
const ENGINEER_PAY_INR_A_YEAR = 772_000;

/** One selfie and liveness check, at the top of the range found. */
const IDENTITY_CHECK_INR = 35;

/** Members the reach calculator expects in the city from one mailing, on its default inputs. */
const MEMBERS_FROM_ONE_MAILING = reachFunnel(REACH_DEFAULTS.value).inCity;
const ASKERS_FROM_ONE_MAILING = reachFunnel(REACH_DEFAULTS.value).askers;

function nearestThousand(amount: number): number {
  return Math.round(amount / 1000) * 1000;
}

const COSTS_BEFORE_RESERVE: CostLine[] = [
  {
    item: "People's time",
    amountInr: nearestThousand((PEOPLE * ENGINEER_PAY_INR_A_YEAR * PILOT_DAYS) / DAYS_IN_A_YEAR),
    basis: `${countOf(PEOPLE, "person", "people")} for ${PILOT_DAYS} days, the founder and one engineer (the headcount is assumed), at about ${lakh(ENGINEER_PAY_INR_A_YEAR)} a year each.`,
    source: "PayScale India, updated October 2026: average self-reported pay of software engineers with one to four years' experience",
  },
  {
    item: "The invitation mailing and its tooling",
    amountInr: 25_000,
    basis:
      "Assumed: a bulk-email service and a separate sending domain for one mailing, so that eLitmus's own exam mail is not put at risk. No price was researched.",
    source: null,
  },
  {
    item: "Identity checks",
    amountInr: nearestThousand(MEMBERS_FROM_ONE_MAILING * IDENTITY_CHECK_INR),
    basis: `One selfie and liveness check at about ${inr(IDENTITY_CHECK_INR)} for each of the ${grouped(MEMBERS_FROM_ONE_MAILING)} members the reach calculator expects; negotiated rates are probably lower.`,
    source:
      "HyperVerge's list prices on AWS Marketplace, read November 2026: about 0.40 US dollars for a face match and a liveness check, the top of the range found",
  },
  {
    item: "Hosting",
    amountInr: 15_000,
    basis: `Assumed: the free plans the demo runs on do not allow commercial use, so the pilot pays for hosting and a database for its ${PILOT_DAYS} days. No price was researched.`,
    source: null,
  },
  {
    item: "Moderation cover",
    amountInr: 30_000,
    basis:
      "Assumed: someone reads the queue every day of the pilot, a few hours a week; on the most serious reports, software can already hide the profile at once, in the cases the grievance page lists.",
    source: null,
  },
  {
    item: "A legal review",
    amountInr: 50_000,
    basis:
      "Assumed: one lawyer's opinion on charging by role, the consent flow and the terms, before any fee is taken. No fee was researched.",
    source: null,
  },
];

function sumOf(lines: readonly CostLine[]): number {
  return lines.reduce((total, line) => total + line.amountInr, 0);
}

/** What a bootstrapped pilot of one city spends, line by line. */
export const PILOT_COSTS: readonly CostLine[] = [
  ...COSTS_BEFORE_RESERVE,
  {
    item: "A small reserve",
    amountInr: nearestThousand(sumOf(COSTS_BEFORE_RESERVE) / 10),
    basis: "Assumed: about a tenth of everything above, for what was not foreseen.",
    source: null,
  },
];

export const PILOT_COST_INR = sumOf(PILOT_COSTS);

// ================================================================= revenue

export type Scenario = "pilot" | "firstYear";

export const SCENARIO_NAMES: Record<Scenario, string> = {
  pilot: `The pilot, ${PILOT_DAYS} days`,
  firstYear: "A first year",
};

export type RevenueFactor = {
  id: "askers" | "questionsEach" | "introductionsPerQuestion" | "yesShare" | "paidShare" | "keptShare" | "price";
  name: string;
  /** How the value is written: a count, a rate per question, a share, or rupees. */
  kind: "count" | "rate" | "share" | "rupees";
  values: Record<Scenario, number>;
  basis: string;
};

/**
 * Revenue is a product of factors: askers, times the questions each one
 * posts, times introductions per question, times the share answered yes,
 * times the share that is paid for, times the share kept after refunds,
 * times the price. Every factor but the price is a guess, so each says so.
 */
export const REVENUE_FACTORS: readonly RevenueFactor[] = [
  {
    id: "askers",
    name: "Askers",
    kind: "count",
    values: { pilot: 150, firstYear: 500 },
    basis: `Assumed. One mailing brings about ${grouped(ASKERS_FROM_ONE_MAILING)} askers to the city (the reach calculator below); a year adds a new graduating batch.`,
  },
  {
    id: "questionsEach",
    name: "Questions each",
    kind: "count",
    values: { pilot: 4, firstYear: 8 },
    basis: "Assumed. In the pilot about one every three weeks; over a year, 6 to 10 before an asker leaves.",
  },
  {
    id: "introductionsPerQuestion",
    name: "Introductions per question",
    kind: "rate",
    values: { pilot: 0.6, firstYear: 0.6 },
    basis: `Assumed. A question can lead to at most ${MAX_INTRODUCTIONS_PER_QUESTION}, and many lead to none.`,
  },
  {
    id: "yesShare",
    name: "Share answered yes",
    kind: "share",
    values: { pilot: 0.8, firstYear: 0.8 },
    basis: `Assumed. Under ${shareInWords(measureDefinition("introductions_yes").threshold)}, the fee would move to the moment an answer is written.`,
  },
  {
    id: "paidShare",
    name: "Share of yeses paid for",
    kind: "share",
    values: { pilot: 0.25, firstYear: 0.5 },
    basis: `Assumed. ${FIRST_INTRODUCTION_FREE ? "Every answerer's first yes is free and each" : "Each answerer"} has ${countOf(WAIVERS_PER_YEAR, "waiver")} a year, so in a pilot most yeses cost nothing.`,
  },
  {
    id: "keptShare",
    name: "Share kept after refunds",
    kind: "share",
    values: { pilot: KEPT_SHARE, firstYear: KEPT_SHARE },
    basis: `Assumed. A fee goes back if the asker writes nothing for ${REFUND_IF_SILENT_DAYS} days after the yes, ends the introduction without writing or within ${REFUND_IF_WITHDRAWN_HOURS} hours of the yes, deletes their account or is removed while the two are talking, or if the answerer's report about the asker is upheld or is still waiting for review when the asker deletes their account.`,
  },
  {
    id: "price",
    name: "Price",
    kind: "rupees",
    values: { pilot: INTRODUCTION_FEE_INR, firstYear: INTRODUCTION_FEE_INR },
    basis: "The one charge in the product, from its rules.",
  },
];

export function revenueFactor(id: RevenueFactor["id"]): RevenueFactor {
  const found = REVENUE_FACTORS.find((factor) => factor.id === id);
  if (!found) throw new Error(`No revenue factor is called "${id}".`);
  return found;
}

/** The product of every factor for one scenario, in rupees. */
export function revenueFor(scenario: Scenario): number {
  return Math.round(REVENUE_FACTORS.reduce((product, factor) => product * factor.values[scenario], 1));
}

const PILOT_REVENUE_INR = revenueFor("pilot");
const FIRST_YEAR_REVENUE_INR = revenueFor("firstYear");

/** The arithmetic, said plainly. */
export const REVENUE_PLAINLY: readonly string[] = [
  `In the pilot most yeses are somebody's free first or a yearly waiver, so the sum for its ${PILOT_DAYS} days comes to ${inr(PILOT_REVENUE_INR)}: of the order of ten thousand rupees.`,
  `On the generous volumes above, a first year in one city comes to about ${lakh(FIRST_YEAR_REVENUE_INR)}: a ceiling and not a forecast.`,
  `The pilot costs about ${lakh(PILOT_COST_INR)}, so its fees pay back about ${percent(PILOT_REVENUE_INR / PILOT_COST_INR)} of what it spends. City one is an experiment sized to what a bootstrapped company can afford to lose, not a business.`,
];

export type RouteToMoney = { title: string; text: string };

/** What would have to be true for the money to matter. */
export const ROUTES_TO_MONEY: readonly RouteToMoney[] = [
  {
    title: "More cities",
    text: "The same arithmetic again in each new city, opened only after the one before has cleared its kill lines.",
  },
  {
    title: "A new graduating batch every year",
    text: "Askers leave as they pair off. Each new batch refills the asking side, which otherwise drains faster than the answering side (the city model below shows the drift).",
  },
  {
    title: "Older batches",
    text: "Answerers from older batches widen the choice for askers who look a few years up, and make each city's pool larger without another mailing.",
  },
  {
    title: `A verified family page, at about ${inr(FAMILY_PAGE_PRICE_INR)}`,
    text: "The next paid test, described here and not built: a page a family can read once a pair turns serious. Matrimony packs list at several times dating prices, so a charge at that moment may be paid where a subscription is not.",
  },
];

/** Why no employer pays for anything: the decisions page's own reasoning, quoted whole so the two cannot drift apart. */
const EMPLOYERS_DECISION = decisionById("employers-out");

export const EMPLOYERS_LEFT_OUT = {
  title: EMPLOYERS_DECISION.title,
  decision: EMPLOYERS_DECISION.decision,
  why: EMPLOYERS_DECISION.why,
} as const;

// ===================================================== the city model's inputs

/** Answerers to each asker in the single pool before anyone opts in: an order-of-magnitude estimate. */
const ANSWERERS_PER_ASKER_IN_POOL = 4;

const NEW_ASKERS_PER_MONTH = 20;

/** Where the city model starts, and why. The founder can change every input on the page. */
export const MARKET_DEFAULTS: { value: MarketInputs; basis: Record<keyof MarketInputs, string> } = {
  value: {
    months: 12,
    startAskers: CITY_OPENS_AT_ASKERS,
    startAnswerers: ANSWERERS_PER_ASKER_IN_POOL * CITY_OPENS_AT_ASKERS,
    newAskersPerMonth: NEW_ASKERS_PER_MONTH,
    newAnswerersPerMonth: ANSWERERS_PER_ASKER_IN_POOL * NEW_ASKERS_PER_MONTH,
    weeklyAskShare: 0.5,
    introductionsPerQuestion: revenueFactor("introductionsPerQuestion").values.firstYear,
    yesShare: revenueFactor("yesShare").values.firstYear,
    pairedOffShare: 0.25,
    driftAwayShare: 0.1,
    paidShare: revenueFactor("paidShare").values.firstYear,
    keptShare: revenueFactor("keptShare").values.firstYear,
    feeInr: INTRODUCTION_FEE_INR,
  },
  basis: {
    months: "A first year.",
    startAskers: "The city gate: a city opens with this many verified askers.",
    startAnswerers: `About ${ANSWERERS_PER_ASKER_IN_POOL} answerers to each asker, the estimated single pool before anyone opts in (an order of magnitude, no more).`,
    newAskersPerMonth: "Assumed: the rest of the first mailing arriving, then a new graduating batch.",
    newAnswerersPerMonth: "Assumed: in the same proportion as the pool.",
    weeklyAskShare: `Assumed. The go or no-go number asks for ${GO_NO_GO_ASKERS_PER_WEEK} askers asking each week.`,
    introductionsPerQuestion: "As in the revenue arithmetic above.",
    yesShare: "As in the revenue arithmetic above.",
    pairedOffShare: "Assumed: conversations after which both people stop using the product within the month, because it worked.",
    driftAwayShare: "Assumed: members who stop coming in a month without having paired off.",
    paidShare: "As in the revenue arithmetic above, for a first year.",
    keptShare: "As in the revenue arithmetic above.",
    feeInr: "The one charge in the product, from its rules.",
  },
};
