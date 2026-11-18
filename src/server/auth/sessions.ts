import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { and, eq, gt, lt } from "drizzle-orm";

import type { Db } from "@/db";
import { sessions, users } from "@/db/schema";

/** How long a sign-in lasts before the person must sign in again. */
export const SESSION_DAYS = 30;

/** The minimum a page needs to know about whoever is signed in. */
export type SessionUser = {
  id: string;
  email: string;
  displayName: string;
  role: "member" | "founder";
  isDemo: boolean;
};

/** 32 random bytes: unguessable, and safe to put in a cookie. */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The database key for a token. One-way, so the stored value is useless to a thief. */
export function sessionIdFor(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(db: Db, userId: string, now: Date = new Date()) {
  const token = newSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({ id: sessionIdFor(token), userId, expiresAt });
  return { token, expiresAt };
}

/** Returns the signed-in user for a cookie token, or null if it is unknown or expired. */
export async function findUserBySessionToken(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<SessionUser | null> {
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      isDemo: users.isDemo,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, sessionIdFor(token)), gt(sessions.expiresAt, now)))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionIdFor(token)));
}

/** Housekeeping: expired rows are harmless but should not pile up. */
export async function deleteExpiredSessions(db: Db, now: Date = new Date()): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
}
