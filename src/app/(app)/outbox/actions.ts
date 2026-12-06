"use server";

import { listNotices, markNoticesRead } from "@/server/inbox";

import { accountContext } from "../account/context";

/**
 * Marks the member's notices read once the notices page is showing them.
 *
 * The page passes the newest notice it is showing. If a newer one has
 * arrived since the page was drawn, nothing is marked: the member has not
 * seen that one yet, and the next look at the page will mark them all.
 * Nothing is drawn again either, so the notices keep saying "New" while
 * the member reads them.
 */
export async function markNoticesReadAction(newestShownId: number): Promise<void> {
  const { db, user, now } = await accountContext();
  if (!Number.isSafeInteger(newestShownId)) return;

  const [newest] = await listNotices(db, user.id);
  if (newest?.id !== newestShownId) return;
  await markNoticesRead(db, user.id, now);
}
