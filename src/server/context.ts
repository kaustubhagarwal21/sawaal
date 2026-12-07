import "server-only";

import { redirect } from "next/navigation";

import { getDb, type Db } from "@/db";
import { ensureDemo } from "@/demo/engine";

import { getCurrentUser } from "./auth/current-user";
import type { SessionUser } from "./auth/sessions";
import { appNow } from "./clock";
import { findMember, type MemberRow } from "./facts";

/**
 * The first lines of every page and every form action.
 *
 * Each of these answers "who is acting, and what time is it?" once, sends
 * people who are in the wrong place to the right one, and hands back the
 * database and the app's current time to pass down to the rules. In the demo,
 * the signed-in ones (and the Board's) first let the city and its personas
 * catch up with that time.
 *
 * They read the session cookie, so in a page they must be called from a
 * component rendered inside <Suspense>.
 */

export type VisitorContext = { db: Db; user: SessionUser | null; now: Date };
export type SignedInContext = { db: Db; user: SessionUser; member: MemberRow | null; now: Date };
export type MemberContext = { db: Db; user: SessionUser; member: MemberRow; now: Date };
export type FounderContext = { db: Db; user: SessionUser; now: Date };

/** For public pages that only want to know whether someone is signed in. */
export async function visitorContext(): Promise<VisitorContext> {
  const user = await getCurrentUser();
  const db = await getDb();
  return { db, user, now: await appNow(db) };
}

/**
 * For the public pages that show the city's numbers: the Board, and its strip
 * on the front page. In the demo the city catches up first, so that the first
 * visitor to a fresh deployment does not find it empty, and a visitor after a
 * quiet week does not find it as the last visitor left it.
 *
 * Only these readers do it. The demo bar on a signed-in screen is drawn beside
 * the page, so if it caught up as well, it could take the engine's turn while
 * the page read on without waiting; the page's own context catches up instead.
 *
 * Reading the Board is not using the demo: it does not count as a visit, and
 * it never puts the evaluators' personas back after a quiet spell. Otherwise
 * someone looking at the public numbers would reset the demo for a person
 * who is part way through it.
 */
export async function boardContext(): Promise<VisitorContext> {
  const context = await visitorContext();
  await ensureDemo(context.db, context.now, { countsAsUse: false });
  return context;
}

/** For pages any signed-in person may use, whether or not they have finished joining. */
export async function signedInContext(): Promise<SignedInContext> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const now = await appNow(db);
  // Before anything is read: whatever the demo's personas owe by now, and a
  // fresh start after a quiet spell. Cheap when nothing is due, and it never
  // throws, so it cannot cost anyone their page (see src/demo/engine.ts).
  await ensureDemo(db, now);
  return { db, user, member: await findMember(db, user.id), now };
}

/**
 * For the pages of the product itself. Sends the founder to the founder's
 * pages, people who have not finished joining to the joining steps, and
 * suspended members to their account page, which explains.
 */
export async function memberContext(): Promise<MemberContext> {
  const { db, user, member, now } = await signedInContext();
  if (user.role === "founder") redirect("/founder");
  if (!member || member.status === "onboarding") redirect("/join");
  if (member.status === "suspended") redirect("/account");
  return { db, user, member, now };
}

/** For the founder's pages. */
export async function founderContext(): Promise<FounderContext> {
  const { db, user, now } = await signedInContext();
  if (user.role !== "founder") redirect("/home");
  return { db, user, now };
}
