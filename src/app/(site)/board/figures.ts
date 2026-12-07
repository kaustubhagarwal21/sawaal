import type { CityId } from "@/config/options";
import { oneIn } from "@/lib/odds";
import { roughCount, roughRupees } from "@/lib/rough";
import type { PeriodStats } from "@/server/board";

/**
 * The Board's figures in words, worked out apart from the page so that each
 * rule can be tested.
 *
 * The rule they all follow: a figure that does not exist is said to be
 * missing ("nothing yet"), never shown as zero, as a share of nothing, or as
 * a number that is not a number.
 */

/** The city the Board describes. Bengaluru is the only city open in this prototype. */
export const BOARD_CITY: CityId = "bengaluru";

export const NOTHING_YET = "nothing yet";

const WHOLE = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const ONE_PLACE = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

/** "answer" or "answers", for a count. */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return count === 1 ? singular : pluralForm;
}

/** A count in Indian grouping: 1,20,000. */
export function count(value: number): string {
  return WHOLE.format(value);
}

/** "4.3", or "nothing yet" for a city with no askers. */
export function ratioInWords(ratio: number | null): string {
  return ratio === null ? NOTHING_YET : ONE_PLACE.format(ratio);
}

/**
 * "71%". A share of nothing is "nothing yet"; a share of something that is
 * zero is "none"; a share that rounds to 0 or 100 without being either says
 * so, so that a little is never shown as nothing, nor most as all.
 */
export function percentInWords(share: number | null): string {
  if (share === null) return NOTHING_YET;
  if (share <= 0) return "none";
  if (share >= 1) return "all";
  const percent = Math.round(share * 100);
  if (percent === 0) return "under 1%";
  if (percent === 100) return "over 99%";
  return `${percent}%`;
}

/** The typical wait for an answer to be read: "under an hour", "9 hours", "3 days". */
export function hoursInWords(hours: number | null): string {
  if (hours === null) return NOTHING_YET;
  if (hours < 1) return "under an hour";
  const wholeHours = Math.round(hours);
  if (wholeHours < 48) return `${wholeHours} ${plural(wholeHours, "hour")}`;
  const days = Math.round(hours / 24);
  return `${days} days`;
}

/** "1 in 9": how many answers it took, across the city, for one introduction. */
export function perAnswerInWords(rate: number | null): string {
  if (rate === null) return NOTHING_YET;
  return oneIn(rate) ?? "none";
}

/**
 * A median count in words. The median of an even number of people can fall
 * halfway between two counts, and "1.5 answers" describes nobody, so it is
 * said as "1 or 2 answers".
 */
export function medianCount(value: number, singular: string, pluralForm = `${singular}s`): string {
  if (value === 0) return `no ${pluralForm}`;
  if (Number.isInteger(value)) return `${count(value)} ${plural(value, singular, pluralForm)}`;
  return `${count(Math.floor(value))} or ${count(Math.ceil(value))} ${pluralForm}`;
}

/** "Rs 1,49,000": the form the rest of the app uses for money, with Indian grouping. */
export function rupeesInWords(amount: number): string {
  return `Rs ${count(amount)}`;
}

/**
 * A count of people, or of things people did, as the Board shows it: "about
 * 25", "fewer than 5", or `none` for nothing at all. Rough on purpose, so
 * that nobody can watch it move by one (see src/lib/rough.ts).
 */
export function roughInWords(value: number, none = "none"): string {
  const rough = roughCount(value);
  if (rough.kind === "none") return none;
  if (rough.kind === "few") return `fewer than ${count(rough.below)}`;
  return `about ${count(rough.value)}`;
}

/** Money as the Board shows it: "about Rs 4,500", "under Rs 500", or "nothing". */
export function roughRupeesInWords(amount: number): string {
  const rough = roughRupees(amount);
  if (rough.kind === "none") return "nothing";
  if (rough.kind === "few") return `under ${rupeesInWords(rough.below)}`;
  return `about ${rupeesInWords(rough.value)}`;
}

/** A rough figure that begins a sentence: "About 25", "Fewer than 5", "Nothing". */
export function sentenceStart(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A period in which nothing at all began: no questions, no answers, no introductions. */
export function periodIsEmpty(period: Pick<PeriodStats, "questions" | "answers" | "introductions">): boolean {
  return period.questions === 0 && period.answers === 0 && period.introductions === 0;
}
