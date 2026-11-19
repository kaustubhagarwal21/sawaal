import "server-only";

import { createHash } from "node:crypto";

import { count, eq } from "drizzle-orm";

import type { Db } from "@/db";
import { avoidList } from "@/db/schema";

/**
 * The avoid list: people a member never wants to meet here.
 *
 * Hiding from a college, an employer or a home state does not cover an ex, a
 * cousin or a former manager. So a member can list email addresses, and
 * anyone who joins with one of them is never shown that member's questions
 * and can never be introduced to them.
 *
 * Only a hash of each address is stored. Reading the table tells you nothing
 * about who is on anyone's list, and the member is told that the list cannot
 * be shown back to them for the same reason.
 */

/**
 * A fixed secret mixed into every hash, so that a copy of the table cannot be
 * checked against a list of known email addresses. Set AVOID_LIST_PEPPER in
 * production; the fallback exists only so local development needs no setup.
 */
const PEPPER = process.env.AVOID_LIST_PEPPER ?? "local-development-only";

export function hashEmail(email: string): string {
  return createHash("sha256").update(`${PEPPER}:${email.trim().toLowerCase()}`).digest("hex");
}

/** Adds addresses to a member's list. Adding the same address twice is harmless. Returns the list's new size. */
export async function addToAvoidList(db: Db, ownerId: string, emails: readonly string[], now: Date): Promise<number> {
  const hashes = [...new Set(emails.map((email) => email.trim()).filter((email) => email.includes("@")).map(hashEmail))];
  if (hashes.length > 0) {
    await db
      .insert(avoidList)
      .values(hashes.map((emailHash) => ({ ownerId, emailHash, createdAt: now })))
      .onConflictDoNothing();
  }
  return avoidListSize(db, ownerId);
}

export async function avoidListSize(db: Db, ownerId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(avoidList).where(eq(avoidList.ownerId, ownerId));
  return row.n;
}

/** The list cannot be shown back (only hashes are kept), so the only edit offered is to clear it. */
export async function clearAvoidList(db: Db, ownerId: string): Promise<void> {
  await db.delete(avoidList).where(eq(avoidList.ownerId, ownerId));
}

type Addressed = { id: string; email: string };

/**
 * Of `others`, the ids that must never meet `me`: anyone who has listed my
 * address, and anyone whose address I have listed. It works in both
 * directions because the person who made the list should not be shown to the
 * person on it either.
 */
export async function excludedByAvoidLists(db: Db, me: Addressed, others: readonly Addressed[]): Promise<Set<string>> {
  const excluded = new Set<string>();

  const listedMe = await db
    .select({ ownerId: avoidList.ownerId })
    .from(avoidList)
    .where(eq(avoidList.emailHash, hashEmail(me.email)));
  for (const row of listedMe) excluded.add(row.ownerId);

  const mine = await db.select({ emailHash: avoidList.emailHash }).from(avoidList).where(eq(avoidList.ownerId, me.id));
  if (mine.length > 0) {
    const myHashes = new Set(mine.map((row) => row.emailHash));
    for (const other of others) {
      if (myHashes.has(hashEmail(other.email))) excluded.add(other.id);
    }
  }
  return excluded;
}

export async function avoidEachOther(db: Db, a: Addressed, b: Addressed): Promise<boolean> {
  return (await excludedByAvoidLists(db, a, [b])).has(b.id);
}
