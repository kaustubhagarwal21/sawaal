/**
 * Every number that shapes how the product behaves, in one place.
 *
 * The interface reads these values instead of repeating them, so the rules a
 * member is shown are always the rules the server enforces. Each value is a
 * starting hypothesis, not a proven optimum; the comment says why it was chosen.
 */

// ---------------------------------------------------------------- questions

/** A question stops taking answers at this many. Eight is a short read (a few minutes) and enough to choose from. */
export const ANSWERS_PER_QUESTION = 8;

/** A question stops taking answers after this many days even if it is not full. */
export const QUESTION_OPEN_DAYS = 7;

/** Custom questions: long enough to be a real question, short enough to read at a glance. */
export const QUESTION_MIN_CHARS = 20;
export const QUESTION_MAX_CHARS = 200;

/**
 * For its first hours a question is offered only to this many eligible
 * answerers, chosen as those whose answers have been read least recently.
 * This is how "equal turns" is enforced: the fastest typists cannot take
 * every place.
 */
export const FAIR_DRAW_SIZE = 16;
export const FAIR_DRAW_HOURS = 24;

/** How far back "read least" looks when making the fair draw. */
export const FAIR_DRAW_LOOKBACK_DAYS = 28;

// ------------------------------------------------------------------ answers

/** Long enough to say something, short enough that eight can be read in one sitting. */
export const ANSWER_MIN_CHARS = 40;
export const ANSWER_MAX_CHARS = 400;

/**
 * An answer not decided on within this many days was "not read in time": its
 * writer gets the slot back, and that is all either of them is told about it.
 */
export const UNREAD_RETURN_DAYS = 7;

/** A kept answer can still lead to an introduction for this long. */
export const KEEP_DAYS = 14;

/** She may ask one follow-up on a kept answer, while still unseen. */
export const FOLLOWUP_MAX_CHARS = 140;
/** A follow-up shorter than this cannot be a question. */
export const FOLLOWUP_MIN_CHARS = 5;
export const FOLLOWUP_REPLY_HOURS = 72;

// ---------------------------------------------------------- weekly allowance

/**
 * Every answerer in a city gets the same number of answers a week. The number
 * comes from how many questions were asked in the last seven days, so it can
 * never promise more reading than actually exists.
 */
export const ALLOWANCE_MIN = 1;
export const ALLOWANCE_MAX = 3;
/** Used only while a city has no history to compute from. */
export const ALLOWANCE_DEFAULT = 2;

/** The rolling window used for "this week". */
export const WEEK_DAYS = 7;

// ------------------------------------------------------------ introductions

/** One question can lead to at most this many introductions, so no one collects people. */
export const MAX_INTRODUCTIONS_PER_QUESTION = 2;

export const OPENING_LINE_MAX_CHARS = 200;

/** The longest note either person may leave when ending an introduction: a sentence, not a letter. */
export const END_REASON_MAX_CHARS = 200;

/**
 * The only clock in the product runs on the answerer: once someone has
 * introduced herself he must say yes or step back within this time.
 * The asker is never timed.
 */
export const RESPONSE_WINDOW_HOURS = 72;

/** Letting an introduction lapse without a word costs a week of answering. */
export const NO_RESPONSE_LOCKOUT_DAYS = 7;

export const MESSAGE_MAX_CHARS = 1000;

/** The "meeting safely" card appears once a conversation has this many messages. */
export const SAFETY_CARD_AFTER_MESSAGES = 6;

// -------------------------------------------------------------------- money

/**
 * The one charge in the product: paid by an answerer when he says yes to an
 * introduction from someone whose profile he has already seen. Less than a
 * cappuccino in Bengaluru. A pilot would test 99, 149 and 249.
 */
export const INTRODUCTION_FEE_INR = 149;

/** Nobody pays before the product has worked for them once. */
export const FIRST_INTRODUCTION_FREE = true;

/** One no-questions-asked free introduction a year. */
export const WAIVERS_PER_YEAR = 1;
/** "A year" for the purpose of the yearly waiver: a rolling 365 days, not the calendar year. */
export const WAIVER_YEAR_DAYS = 365;

/**
 * He paid to be answered: if she writes nothing for this many days after his
 * yes, the fee goes back to where it came from. This is one of several cases;
 * the terms (src/content/docs/terms.ts, "Refunds") list them all.
 */
export const REFUND_IF_SILENT_DAYS = 7;

/**
 * It also goes back if she ends the introduction in any way (withdrawing,
 * closing or blocking) within this many hours of his yes, whatever was said:
 * one line and a goodbye is not the conversation he paid for. If she has
 * written nothing since his yes, any ending by her returns it, however late
 * (refundWhenAskerEnds in src/server/refunds.ts).
 */
export const REFUND_IF_WITHDRAWN_HOURS = 24;

// ------------------------------------------------------- roles and the city

/**
 * In a pool where one side outnumbers the other by more than this, the
 * scarcer side asks and the other side answers. Inside the band everyone may
 * do both. Roles therefore follow the numbers, never gender itself.
 */
export const ROLE_RATIO_THRESHOLD = 1.5;

/** A pool smaller than this is too small to call either side scarce, so everyone in it may both ask and answer. */
export const SMALLEST_POOL_WITH_SIDES = 10;

/** A city opens when this many askers have verified. Below that the allowance would be too thin to be worth anyone's time. */
export const CITY_OPENS_AT_ASKERS = 60;

/** If a city has not reached the number above by this day of a pilot, close it and say so. */
export const CITY_STOP_DAY = 45;

// ------------------------------------------------------------ people and text

export const MIN_AGE = 18;

/** An answerer sees an age band, never an exact age, before an introduction. */
export const AGE_BAND_YEARS = 4;

/** Default "who may answer" range, relative to the asker's own age. */
export const DEFAULT_AGE_RANGE_BELOW = 1;
export const DEFAULT_AGE_RANGE_ABOVE = 6;

/** The oldest age the "who may answer" range can reach. It only keeps a typing slip from being stored as a filter; it is not a view on who should date whom. */
export const OLDEST_AGE_IN_FILTER = 70;

export const ABOUT_MAX_CHARS = 160;

/** What you do and where you work: one line each, as long as one of the three lines about you. */
export const ROLE_TITLE_MAX_CHARS = ABOUT_MAX_CHARS;
export const EMPLOYER_MAX_CHARS = ABOUT_MAX_CHARS;

// ------------------------------------------------------------------ readout

/** A tag reaches its subject only once this many different readers have used tags on his answers, so no single reader can be identified. */
export const TAG_SUPPRESSION_MIN = 5;

/** How far back tags look: long enough for five readers to tag a man who writes two answers a week, short enough to describe how he writes now. */
export const TAG_LOOKBACK_DAYS = 90;

/** Periods the Readout and the Board report on, in days. */
export const REPORT_PERIODS_DAYS = [7, 28] as const;

/**
 * The Board gives counts of people and of what they did to the nearest this
 * many, and anything from one up to it as "fewer than" it, so that nobody can
 * watch the page change to see one person join, leave, read or pay.
 */
export const PUBLIC_COUNT_STEP = 5;

/** Money on the Board is given to the nearest this many rupees, for the same reason: one fee must not show. */
export const PUBLIC_MONEY_STEP_INR = 500;

// --------------------------------------------------------------------- demo

/** "Let an evening pass" moves the demo clock forward by this much. */
export const DEMO_STEP_HOURS = 12;

// ------------------------------------------------------------------- safety

/** How much a member may write when describing what happened: room for dates and what was said. */
export const REPORT_DETAILS_MAX_CHARS = 1000;

// --------------------------------------------------- statutory response times

/** Hours allowed to act on a complaint about an intimate image or impersonation. */
export const TAKEDOWN_HOURS = 2;

/** Days allowed to close any grievance. */
export const GRIEVANCE_DAYS = 7;

// The four below are set by Indian law and quoted by the policy pages. The
// product cannot change them; they live here so that every number a page
// states comes from this one file.

/** Intermediary Rules as amended in February 2026: act on a court or government takedown order within this many hours. */
export const TAKEDOWN_ORDER_HOURS = 3;

/** What the intimate-image deadline was before that amendment. Quoted only to say it is out of date. */
export const FORMER_TAKEDOWN_HOURS = 24;

/** CERT-In directions of 28 April 2022: report listed cyber incidents within this many hours of noticing them. */
export const INCIDENT_REPORT_HOURS = 6;

/** The same directions: keep system logs for this many rolling days, inside India. */
export const LOG_RETENTION_DAYS = 180;
