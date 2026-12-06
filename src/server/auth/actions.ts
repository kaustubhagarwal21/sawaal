"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";

import { DEMO_MODE, demoEmail } from "@/config/demo";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { ensureDemo } from "@/demo/engine";
import { problem, type FormState } from "@/lib/form-state";

import { appNow } from "../clock";
import { checkCredentials, createAccount } from "./accounts";
import { endSession, startSession } from "./current-user";

/**
 * Signing in, signing up and signing out.
 *
 * These are form actions: the browser posts a form here and either gets a
 * sentence back to show, or is moved to the next screen.
 */

function homeFor(role: "member" | "founder"): string {
  return role === "founder" ? "/founder" : "/home";
}

export async function signInAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return problem("Enter your email address and password.");

  const db = await getDb();
  // On an empty demo database the personas' accounts exist only once the city is seeded.
  await ensureDemo(db, await appNow(db));
  const user = await checkCredentials(db, email, password);
  // One message for a wrong password and an unknown email, so the form cannot be used to find out who has an account.
  if (!user) return problem("That email address and password do not match an account.");

  await startSession(user.id);
  redirect(homeFor(user.role));
}

const NewAccount = z.object({
  firstName: z.string().trim().min(1, "Enter your first name.").max(40, "Use a shorter first name."),
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Use a password of at least 8 characters.").max(200),
});

export async function signUpAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const parsed = NewAccount.safeParse({
    firstName: formData.get("firstName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return problem(parsed.error.issues[0]?.message ?? "Check the form and try again.");

  const db = await getDb();
  const created = await createAccount(db, {
    email: parsed.data.email,
    password: parsed.data.password,
    displayName: parsed.data.firstName,
  });
  if (!created.ok) return problem("There is already an account with that email address. Sign in instead.");

  await startSession(created.userId);
  redirect("/join");
}

export async function signOutAction(): Promise<void> {
  await endSession();
  redirect("/");
}

/**
 * One-click sign-in as a demo persona, so that a reviewer never has to type
 * a password. It works only in demo mode and only for accounts marked as
 * demo personas, which hold nothing but invented data.
 */
export async function signInAsPersonaAction(formData: FormData): Promise<void> {
  const key = String(formData.get("persona") ?? "");
  if (!DEMO_MODE || !/^[a-z0-9-]{1,40}$/.test(key)) redirect("/login");

  const db = await getDb();
  // The first door opened on an empty database seeds the city: until then there is no persona to find.
  await ensureDemo(db, await appNow(db));
  const rows = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(and(eq(users.email, demoEmail(key)), eq(users.isDemo, true)))
    .limit(1);
  const persona = rows[0];
  if (!persona) redirect("/login");

  // Leave whichever persona was signed in before, then sign in as this one.
  await endSession();
  await startSession(persona.id);
  redirect(homeFor(persona.role));
}
