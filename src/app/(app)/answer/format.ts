/**
 * Dates as members read them.
 *
 * Members are in India, but the server that draws a page may run anywhere (a
 * hosted server usually keeps universal time). Every date is therefore written
 * in Indian time on purpose; otherwise "open until Tuesday" could be a day out
 * for anyone reading late in the evening.
 */

const INDIAN_TIME = "Asia/Kolkata";

const DAY = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: INDIAN_TIME,
});

const TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: INDIAN_TIME,
});

/** "Wednesday 9 December" */
export function formatDay(date: Date): string {
  return DAY.format(date);
}

/** "Wednesday 9 December, 1:30 am" */
export function formatDayAndTime(date: Date): string {
  return `${DAY.format(date)}, ${TIME.format(date)}`;
}
