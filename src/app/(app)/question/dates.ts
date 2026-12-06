/**
 * Dates as a member reads them. Every city the product serves is in India,
 * and the server may run in any time zone, so the zone is fixed here instead
 * of being taken from the machine.
 */
const TIME_ZONE = "Asia/Kolkata";

const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: TIME_ZONE });

const DAY_AND_TIME = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});

/** For example "6 Dec". */
export function formatDay(date: Date): string {
  return DAY.format(date);
}

/** For example "6 Dec, 7:30 pm". */
export function formatDayAndTime(date: Date): string {
  return DAY_AND_TIME.format(date);
}
