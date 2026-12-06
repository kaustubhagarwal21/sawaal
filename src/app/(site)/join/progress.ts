import "server-only";

import { and, eq } from "drizzle-orm";

import type { Db } from "@/db";
import { events } from "@/db/schema";

/**
 * Whether a member has sent the privacy step of joining.
 *
 * Leaving every box unticked is a real answer, so the ticks stored on the
 * member cannot tell "sent with nothing ticked" from "not sent yet". Each time
 * the choices are set, the server notes it as the event "privacy_choices_set"
 * (see setPrivacyChoices in src/server/members.ts), and that note is what
 * this looks for. It reads one row and changes nothing.
 */
export async function privacyChoicesSent(db: Db, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.userId, userId), eq(events.type, "privacy_choices_set")))
    .limit(1);
  return rows.length > 0;
}
