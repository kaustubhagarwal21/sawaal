import type { Notice } from "@/server/inbox";

import { momentLabel } from "../account/dates";

/**
 * The words of the notices page, worked out from what the server returns.
 * Kept apart from the page so that they can be tested.
 */

export type NoticeRow = {
  key: number;
  subject: string;
  body: string;
  /** "Fri 4 Dec, 5:30 pm", in India's time. */
  when: string;
  /** The same moment for the page's <time> element. */
  at: string;
  /** Not yet read when the page was drawn. */
  isNew: boolean;
  link: { href: string; label: string } | null;
};

/**
 * A notice's link, only if it is a path inside this app. The server writes
 * every link, but a notice must never be able to send a member elsewhere,
 * so anything else is dropped rather than trusted.
 */
export function insideLink(link: string | null): string | null {
  if (link === null) return null;
  return /^\/(?![/\\])[^\s\\]*$/.test(link) ? link : null;
}

/** What the link under a notice says, from where it goes. */
export function linkLabel(href: string): string {
  if (href.startsWith("/chat/")) return "Go to the conversation";
  if (href.startsWith("/introductions")) return "Go to your introductions";
  if (href.startsWith("/question/")) return "Go to your question";
  if (href.startsWith("/answer/")) return "Go to your answer";
  if (href === "/legal/rules") return "Read the community rules";
  if (href === "/legal/grievance") return "Complaints and the Grievance Officer";
  return "Go there";
}

export function noticeRow(notice: Notice): NoticeRow {
  const href = insideLink(notice.link);
  return {
    key: notice.id,
    subject: notice.subject,
    body: notice.body,
    when: momentLabel(notice.createdAt),
    at: notice.createdAt.toISOString(),
    isNew: notice.readAt === null,
    link: href === null ? null : { href, label: linkLabel(href) },
  };
}

/** The line over the list: how many there are, and how many are new. */
export function noticesSummary(rows: readonly Pick<NoticeRow, "isNew">[]): string {
  if (rows.length === 0) return "No notices yet.";
  const fresh = rows.filter((row) => row.isNew).length;
  const all = `${rows.length} ${rows.length === 1 ? "notice" : "notices"}`;
  return fresh === 0 ? `${all}, all read.` : `${all}, ${fresh} new.`;
}
