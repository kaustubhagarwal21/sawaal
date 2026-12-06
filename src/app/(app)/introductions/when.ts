/**
 * Dates and times as the introduction screens write them.
 *
 * Every member is in an Indian city, so times are given in India's time zone
 * whatever the server's own zone is. The words are assembled from parts
 * rather than taken whole from the formatter, because formatters in
 * different places (the server, a phone's browser) disagree about commas and
 * spaces, and a time written one way on the server and another in the
 * browser makes the page redraw itself.
 *
 * None of this reads the clock. "Now" is always passed in, because the demo
 * moves the app's clock ahead of the real one.
 */

const ZONE = "Asia/Kolkata";

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, weekday: "short", day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "numeric", minute: "2-digit", hourCycle: "h12" });

function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((item) => item.type === type)?.value ?? "";
}

/** "Tue 8 Dec" */
export function dayLabel(date: Date): string {
  const parts = DAY.formatToParts(date);
  return `${part(parts, "weekday")} ${part(parts, "day")} ${part(parts, "month")}`;
}

/** "2:30 pm" */
export function timeLabel(date: Date): string {
  const parts = TIME.formatToParts(date);
  return `${part(parts, "hour")}:${part(parts, "minute")} ${part(parts, "dayPeriod").toLowerCase()}`;
}

/** "Tue 8 Dec, 2:30 pm" */
export function momentLabel(date: Date): string {
  return `${dayLabel(date)}, ${timeLabel(date)}`;
}

/** "1 day", "3 hours": a count and its word, in the plural when it needs one. */
export function counted(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const MINUTE_MS = 60_000;

/**
 * How long is left until `until`, in words: "2 days and 5 hours", "5 hours",
 * "40 minutes". Rounded down, so a member is never told he has longer than he
 * has. Null once the moment has passed.
 */
export function timeLeftWords(until: Date, now: Date): string | null {
  const left = until.getTime() - now.getTime();
  if (left <= 0) return null;

  const minutes = Math.floor(left / MINUTE_MS);
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);

  if (days > 0) return hours > 0 ? `${counted(days, "day")} and ${counted(hours, "hour")}` : counted(days, "day");
  if (hours > 0) return counted(hours, "hour");
  if (minutes > 0) return counted(minutes, "minute");
  return "less than a minute";
}
