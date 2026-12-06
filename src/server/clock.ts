import "server-only";

import { eq } from "drizzle-orm";
import { io } from "next/cache";

import type { Db } from "@/db";
import { appMeta } from "@/db/schema";

/**
 * The app's clock.
 *
 * Several rules depend on time passing (an answer must be read within seven
 * days, an introduction answered within three). Nobody reviewing a demo can
 * wait that long, so the demo has a "Let an evening pass" button that moves
 * this clock forward. The clock is the real time plus a stored offset.
 *
 * Two consequences for all other server code:
 *   1. Never call `new Date()` to mean "now". Ask a route for `appNow()` once
 *      and pass that value down.
 *   2. Never rely on a database default for a timestamp. Always write the
 *      `now` you were given, or new rows would be dated in the real present
 *      while everything around them is dated in the app's present.
 */
const CLOCK_KEY = "clock_offset_minutes";

export async function clockOffsetMinutes(db: Db): Promise<number> {
  const rows = await db.select({ value: appMeta.value }).from(appMeta).where(eq(appMeta.key, CLOCK_KEY)).limit(1);
  const minutes = Number(rows[0]?.value ?? 0);
  return Number.isFinite(minutes) ? minutes : 0;
}

/**
 * The current time as the app sees it. It belongs to the request being
 * answered, so `io()` keeps it out of any page Next.js prerenders.
 */
export async function appNow(db: Db): Promise<Date> {
  await io();
  const offset = await clockOffsetMinutes(db);
  return new Date(Date.now() + offset * 60_000);
}

async function saveOffset(db: Db, minutes: number): Promise<void> {
  const value = String(minutes);
  await db
    .insert(appMeta)
    .values({ key: CLOCK_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appMeta.key, set: { value, updatedAt: new Date() } });
}

/** Moves the app's clock forward and returns the new time. Demo only. */
export async function advanceClock(db: Db, hours: number): Promise<Date> {
  const minutes = (await clockOffsetMinutes(db)) + Math.round(hours * 60);
  await saveOffset(db, minutes);
  return new Date(Date.now() + minutes * 60_000);
}

/** Puts the app's clock back to the real time. */
export async function resetClock(db: Db): Promise<void> {
  await saveOffset(db, 0);
}
