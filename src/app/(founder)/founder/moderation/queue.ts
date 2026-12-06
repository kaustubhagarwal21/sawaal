import type { ReportAction } from "@/config/options";
import type { ReportLine } from "@/server/safety";

/**
 * How the moderation page orders and words the reports. Plain functions, so
 * that they can be tested without a page.
 */

/**
 * Reports still waiting come first, the one due soonest at the top, because
 * the law sets the clock and the clock is what the founder must beat. Decided
 * reports follow, newest first, as the server lists them.
 */
export function splitQueue(reports: readonly ReportLine[]): { waiting: ReportLine[]; decided: ReportLine[] } {
  const waiting = reports
    .filter((report) => report.status !== "resolved")
    .sort((a, b) => a.dueBy.getTime() - b.dueBy.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
  const decided = reports.filter((report) => report.status === "resolved");
  return { waiting, decided };
}

/** What was done, as the queue writes it. */
export const DONE_WORDS: Record<ReportAction, string> = {
  dismissed: "Dismissed",
  warned: "Warned",
  suspended: "Suspended",
};

/** A person in a report, or what is left once their account has gone. */
export function personOrGone(name: string | null): string {
  return name ?? "a member who has since deleted their account";
}

const ZONE = "Asia/Kolkata";
const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, weekday: "short", day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "numeric", minute: "2-digit", hourCycle: "h12" });

function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((item) => item.type === type)?.value ?? "";
}

/**
 * "Mon 7 Dec, 2:40 pm", in India's time whatever the server's own zone, since
 * the statutory clocks run on Indian time. Times are written as everywhere
 * else in the app.
 */
export function momentLabel(date: Date): string {
  const day = DAY.formatToParts(date);
  const time = TIME.formatToParts(date);
  return `${part(day, "weekday")} ${part(day, "day")} ${part(day, "month")}, ${part(time, "hour")}:${part(time, "minute")} ${part(time, "dayPeriod").toLowerCase()}`;
}
