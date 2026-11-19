/**
 * Helps a member tell bad luck from a bad sign.
 *
 * If, across the city, one answer in nine leads to an introduction, then a
 * person who has written four answers and had none is in the majority. Saying
 * so plainly is more useful, and kinder, than silence.
 */

/**
 * The share of people who would have had no introduction at all after
 * `answers` answers, if each answer leads to one at the city's rate.
 *
 * shareWithNone(1 / 9, 4) is about 0.62: roughly six people in ten.
 */
export function shareWithNone(introductionsPerAnswer: number, answers: number): number {
  const rate = Math.min(1, Math.max(0, introductionsPerAnswer));
  return Math.pow(1 - rate, Math.max(0, answers));
}

/** "about 6 in 10" for 0.62. Whole numbers are easier to feel than percentages. */
export function inTen(share: number): string {
  const tenths = Math.round(Math.min(1, Math.max(0, share)) * 10);
  if (tenths === 0) return "fewer than 1 in 10";
  if (tenths === 10) return "nearly everyone";
  return `about ${tenths} in 10`;
}

/** "1 in 9" for a rate of 0.11. Returns null when there is nothing to base it on. */
export function oneIn(rate: number): string | null {
  if (!(rate > 0)) return null;
  return `1 in ${Math.max(1, Math.round(1 / rate))}`;
}
