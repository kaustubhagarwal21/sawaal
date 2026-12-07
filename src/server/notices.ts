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
 * Keys an event's details may never use. The member who acted is the event's
 * own `userId`, which is cleared if they delete their account; the details
 * stay for good, so they must never name, address or point at a person.
 */
type PersonalKey =
  | "userId"
  | "memberId"
  | "askerId"
  | "answererId"
  | "subjectId"
  | "reporterId"
  | "viewerId"
  | "blockerId"
  | "blockedId"
  | "name"
  | "displayName"
  | "firstName"
  | "email";

/** What an event may carry: ids of things (a question, an answer), counts, flags and choices. Never a person. */
export type EventMeta = Record<string, unknown> & { [key in PersonalKey]?: never };

/** A key that names a person, or holds a person's name or email, in any spelling of the shapes above. */
const PERSONAL_KEY = /(^|[a-z])(name|email)$|^(user|member|asker|answerer|subject|reporter|viewer|blocker|blocked|person|owner)id$/i;

/** Anything shaped like an email address. */
const EMAIL_SHAPED = /[^\s@]+@[^\s@]+/;

/**
 * Refuses details that would hold a name, an email or a person's id. The type
 * above catches the usual keys while the code is written; this catches the
 * rest when it runs. Either way it is a bug in the caller, so it throws.
 */
function assertNothingPersonal(type: string, meta: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(meta)) {
    if (PERSONAL_KEY.test(key)) throw new Error(`Event "${type}" must not carry "${key}": events hold no names, emails or people's ids.`);
    const texts = Array.isArray(value) ? value : [value];
    if (texts.some((text) => typeof text === "string" && EMAIL_SHAPED.test(text))) {
      throw new Error(`Event "${type}" must not carry an email address in "${key}".`);
    }
  }
}

/**
 * Writes a line in the event log: what happened and when. Some kinds of line
 * are read back and decide what the service does; the events table in
 * src/db/schema.ts lists them with their readers, so look there before you
 * stop writing a kind of line or delete old ones. No published figure is
 * counted from them. Events are never shown to other members, and their
 * details hold no name, email or person's id (see `EventMeta`).
 */
export async function recordEvent(
  db: Db,
  event: { type: string; userId?: string | null; meta?: EventMeta; now: Date },
): Promise<void> {
  if (event.meta) assertNothingPersonal(event.type, event.meta);
  await db.insert(events).values({
    type: event.type,
    userId: event.userId ?? null,
    meta: event.meta ?? null,
    at: event.now,
  });
}
