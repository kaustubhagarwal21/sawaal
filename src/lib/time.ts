/**
 * Small date helpers. Rules never read the clock themselves: the current time
 * is always passed in, so every rule can be tested at any moment we choose.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * HOUR_MS);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** How many hours from `earlier` to `later` (negative if they are the other way round). */
export function hoursBetween(earlier: Date, later: Date): number {
  return (later.getTime() - earlier.getTime()) / HOUR_MS;
}

export function daysBetween(earlier: Date, later: Date): number {
  return (later.getTime() - earlier.getTime()) / DAY_MS;
}

/** India keeps one time all year, five and a half hours ahead of UTC, so its days need no calendar. */
const INDIA_OFFSET_MS = 5.5 * HOUR_MS;

/** Midnight in India at the start of the day that `at` falls in. */
export function startOfDayInIndia(at: Date): Date {
  const local = at.getTime() + INDIA_OFFSET_MS;
  const intoTheDay = ((local % DAY_MS) + DAY_MS) % DAY_MS;
  return new Date(local - intoTheDay - INDIA_OFFSET_MS);
}
