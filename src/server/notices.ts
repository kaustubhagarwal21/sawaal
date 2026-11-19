import "server-only";

import type { Db } from "@/db";
import { events, outbox } from "@/db/schema";

/**
 * Tells a member something happened ("your answer was read").
 *
 * A real service would send an email. This prototype sends nothing: the
 * notice is stored and shown to the member inside the app, on a page that
 * says plainly that it stands in for email.
 */
export async function notify(
  db: Db,
  notice: { toUserId: string; subject: string; body: string; link?: string; now: Date },
): Promise<void> {
  await db.insert(outbox).values({
    toUserId: notice.toUserId,
    subject: notice.subject,
    body: notice.body,
    link: notice.link ?? null,
    createdAt: notice.now,
  });
}

/**
 * Records that something happened, for the funnel on the founder's page.
 * Events are never shown to other members.
 */
export async function recordEvent(
  db: Db,
  event: { type: string; userId?: string | null; meta?: Record<string, unknown>; now: Date },
): Promise<void> {
  await db.insert(events).values({
    type: event.type,
    userId: event.userId ?? null,
    meta: event.meta ?? null,
    at: event.now,
  });
}
