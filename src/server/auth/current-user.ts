import "server-only";

import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { getDb } from "@/db";

import { createSession, deleteSession, findUserBySessionToken, type SessionUser } from "./sessions";

/** Name of the cookie that holds the session token. */
const SESSION_COOKIE = "sid";

/**
 * Who is signed in, or null. Wrapped in React's cache() so that a page, its
 * layout and its components can all ask during one request and the database
 * is queried once.
 *
 * Reading a cookie makes the caller request-time code, so in a page this must
 * be called from a component rendered inside <Suspense>.
 *
 * It answers only a real request. When a link is prefetched, Next.js may
 * prerender the page with the visitor's cookies; the session check would then
 * compare the session's expiry with the clock, which a prerender may not do.
 * `io()` stops that prerender here, so the prefetched page carries its
 * skeleton and nothing of the member's, and the rest is read on arrival.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  await io();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  return findUserBySessionToken(db, token);
});

/** For pages that need a signed-in user: sends everyone else to the sign-in page. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * Signs a browser in. Cookies can only be written from a Server Action or a
 * Route Handler, never while a page is rendering.
 */
export async function startSession(userId: string): Promise<void> {
  const db = await getDb();
  const { token, expiresAt } = await createSession(db, userId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, // not readable by scripts in the page
    secure: process.env.NODE_ENV === "production", // HTTPS only once deployed
    sameSite: "lax", // not sent on cross-site form posts
    path: "/",
    expires: expiresAt,
  });
}

/** Signs a browser out and forgets its session. Server Action or Route Handler only. */
export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await deleteSession(db, token);
  }
  store.delete(SESSION_COOKIE);
}
