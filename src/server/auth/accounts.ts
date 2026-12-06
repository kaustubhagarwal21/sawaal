import "server-only";

import { eq } from "drizzle-orm";

import { DEMO_MODE } from "@/config/demo";
import type { Db } from "@/db";
import { users } from "@/db/schema";

import { hashPassword, verifyPassword } from "./passwords";
import type { SessionUser } from "./sessions";

/** Emails are compared case-insensitively, so store one canonical form. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export type NewAccount = {
  email: string;
  password: string;
  displayName: string;
  role?: "member" | "founder";
  isDemo?: boolean;
};

export type CreateAccountResult = { ok: true; userId: string } | { ok: false; error: "email_taken" };

export async function createAccount(db: Db, account: NewAccount): Promise<CreateAccountResult> {
  const email = normaliseEmail(account.email);

  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) return { ok: false, error: "email_taken" };

  const inserted = await db
    .insert(users)
    .values({
      email,
      passwordHash: await hashPassword(account.password),
      displayName: account.displayName.trim(),
      role: account.role ?? "member",
      isDemo: account.isDemo ?? false,
    })
    // Two sign-ups with the same email at the same instant: the unique index
    // lets only one through, and the other gets the same friendly answer.
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });

  if (inserted.length === 0) return { ok: false, error: "email_taken" };
  return { ok: true, userId: inserted[0].id };
}

/**
 * Returns the user when the email and password match, otherwise null.
 * Callers show one message for both failures so that nobody can use the
 * sign-in form to find out which emails have accounts.
 *
 * A demo persona's account opens only while the app runs as a demonstration.
 * The personas share a password printed on the sign-in screen, so outside
 * demo mode that password must open nothing, whatever such an account holds.
 */
export async function checkCredentials(db: Db, email: string, password: string): Promise<SessionUser | null> {
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, normaliseEmail(email)))
    .limit(1);
  const user = rows[0];
  if (!user) return null;
  if (!(await verifyPassword(password, user.passwordHash))) return null;
  if (user.isDemo && !DEMO_MODE) return null;
  return { id: user.id, email: user.email, displayName: user.displayName, role: user.role, isDemo: user.isDemo };
}
