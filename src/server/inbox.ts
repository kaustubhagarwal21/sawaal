import "server-only";

import { and, count, desc, eq, isNull } from "drizzle-orm";

import type { Db } from "@/db";
import { outbox } from "@/db/schema";

/**
 * A member's notices.
 *
 * The product sends no email in this prototype: everything it would have
 * sent is stored and shown here instead (see src/server/notices.ts). Every
 * function takes the signed-in member's id and touches only their own rows.
 */

export type Notice = {
  id: number;
  subject: string;
  body: string;
  /** Where in the app the notice should take the reader, if anywhere. */
  link: string | null;
  createdAt: Date;
  readAt: Date | null;
};

/** The member's notices, newest first. */
export async function listNotices(db: Db, userId: string): Promise<Notice[]> {
  return db
    .select({
      id: outbox.id,
      subject: outbox.subject,
      body: outbox.body,
      link: outbox.link,
      createdAt: outbox.createdAt,
      readAt: outbox.readAt,
    })
    .from(outbox)
    .where(eq(outbox.toUserId, userId))
    .orderBy(desc(outbox.createdAt), desc(outbox.id));
}

/** How many notices the member has not yet seen, for the mark beside the menu. */
export async function unreadNoticeCount(db: Db, userId: string): Promise<number> {
  const [unread] = await db
    .select({ n: count() })
    .from(outbox)
    .where(and(eq(outbox.toUserId, userId), isNull(outbox.readAt)));
  return unread.n;
}

/** Marks every unread notice of the member's as read. Notices already read keep the time they were first read. */
export async function markNoticesRead(db: Db, userId: string, now: Date): Promise<void> {
  await db
    .update(outbox)
    .set({ readAt: now })
    .where(and(eq(outbox.toUserId, userId), isNull(outbox.readAt)));
}
