/**
 * Dates as the account, profile and notices screens write them.
 *
 * Every member is in an Indian city, but the server that draws a page may
 * keep any time zone, so the zone is fixed here. The words are put together
 * from the formatter's parts rather than taken whole, because formatters in
 * different places disagree about commas and spaces.
 *
 * Nothing here reads the clock. The demo moves the app's clock ahead of the
 * real one, so "now" is always passed in.
 */

const ZONE = "Asia/Kolkata";

const DATE = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, day: "numeric", month: "short", year: "numeric" });
const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, weekday: "short", day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "numeric", minute: "2-digit", hourCycle: "h12" });
const NUMERIC = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((item) => item.type === type)?.value ?? "";
}

/** "3 Dec 2026": for records that may be months old, such as a consent or a payment. */
export function dateLabel(date: Date): string {
  const parts = DATE.formatToParts(date);
  return `${part(parts, "day")} ${part(parts, "month")} ${part(parts, "year")}`;
}

/** "Fri 4 Dec, 5:30 pm": for notices, which are read within days of being sent. */
export function momentLabel(date: Date): string {
  const day = DAY.formatToParts(date);
  const time = TIME.formatToParts(date);
  return `${part(day, "weekday")} ${part(day, "day")} ${part(day, "month")}, ${part(time, "hour")}:${part(time, "minute")} ${part(time, "dayPeriod").toLowerCase()}`;
}

/** "2026-12-04": the day in India, in the order that sorts, for a file name. */
export function isoDay(date: Date): string {
  const parts = NUMERIC.formatToParts(date);
  return `${part(parts, "year")}-${part(parts, "month")}-${part(parts, "day")}`;
}
