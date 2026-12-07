import "server-only";

import { createHash } from "node:crypto";

import { and, count, desc, eq, gt, lte } from "drizzle-orm";

import { QUESTION_OPEN_DAYS } from "@/config/rules";
import type { Db } from "@/db";
import { answers, avoidList, members, questions } from "@/db/schema";
import { addDays } from "@/lib/time";

import { recordEvent } from "./notices";
import { fail, type Result } from "./result";

/**
 * The avoid list: people a member never wants to meet here.
 *
 * Hiding from a college, an employer or a home state does not cover an ex, a
 * cousin or a former manager. So a member can list email addresses, and
 * anyone known by one of them is never shown that member's questions and can
 * never be introduced to them.
 *
 * An address counts for the questions posted after it was added, never for one
 * already open (src/server/apart.ts says why and applies it), and for the same
 * reason an asker cannot clear her list while it still guards her open
 * question (clearAvoidList). Only a hash of each address is stored. Reading
 * the table tells you nothing about who is on anyone's list, and the member is
 * told that the list cannot be shown back to them for the same reason.
 */

/** The event that dates a cleared list. Questions already open when it happened stay away from the member. */
export const AVOID_LIST_CLEARED = "avoid_list_cleared";

/**
 * A fixed secret mixed into every hash, so that a copy of the table cannot be
 * checked against a list of known email addresses, nor a copy of the event
 * log against a list of employers or colleges. Set AVOID_LIST_PEPPER in
 * production; the fallback exists only so local development needs no setup.
 *
 * Never change it on a running service. Every stored hash would stop
 * matching: avoid lists would keep nobody away, and the employer and college
 * keys in the records of earlier choices (apart.ts) would no longer keep the
 * questions already open from the people they were kept from.
 */
const PEPPER = process.env.AVOID_LIST_PEPPER ?? "local-development-only";

/**
 * A keyed hash, for anything that must be matched later without being kept:
 * addresses here, and employers and colleges in apart.ts.
 */
export function keyedHash(text: string): string {
  return createHash("sha256").update(`${PEPPER}:${text}`).digest("hex");
}

export function hashEmail(email: string): string {
  return keyedHash(email.trim().toLowerCase());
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

/** An asker's question that her list still guards, with the moment its days end and how many answers it has. */
export type GuardedQuestion = { questionId: string; openedAt: Date; until: Date; answers: number };

/**
 * The question of hers that her avoid list still guards, if any.
 *
 * A question is judged with the addresses on her list when she posted it
 * (apart.ts), so the list guards it only if it held one then; an address
 * added later applies from her next question. It guards the question for as
 * long as the question could still be offered to anyone: until she closes
 * it, or until its days are over. A question with all its answers is guarded
 * too, because a place opens again if an answer is ever removed (when its
 * writer deletes his account). The moment its days end and its answers so far
 * come with it, so that the account page can say when the list may be
 * cleared, and whether closing the question is possible now.
 */
export async function questionTheListGuards(db: Db, ownerId: string, now: Date): Promise<GuardedQuestion | null> {
  const [open] = await db
    .select({ id: questions.id, openedAt: questions.openedAt })
    .from(questions)
    .where(
      and(
        eq(questions.askerId, ownerId),
        eq(questions.status, "open"),
        gt(questions.openedAt, addDays(now, -QUESTION_OPEN_DAYS)),
      ),
    )
    .orderBy(desc(questions.openedAt))
    .limit(1);
  if (!open) return null;
  const [inForce] = await db
    .select({ n: count() })
    .from(avoidList)
    .where(and(eq(avoidList.ownerId, ownerId), lte(avoidList.createdAt, open.openedAt)));
  if (inForce.n === 0) return null;
  const [written] = await db.select({ n: count() }).from(answers).where(eq(answers.questionId, open.id));
  return {
    questionId: open.id,
    openedAt: open.openedAt,
    until: addDays(open.openedAt, QUESTION_OPEN_DAYS),
    answers: written.n,
  };
}

/** Why an asker's list cannot be cleared while her question is open, and when it can be. */
export const CLEARING_WAITS =
  "Your avoid list cannot be cleared yet. It keeps your question from the people you had listed when you posted " +
  "it, and clearing it now would show the question to them. You can clear it " +
  `${QUESTION_OPEN_DAYS} days after you posted the question, or sooner by closing the question while it is still ` +
  "taking answers.";

/**
 * The list cannot be shown back (only hashes are kept), so the only edit
 * offered is to clear it. What clearing may do depends on the side the
 * list protects:
 *
 * - Her open question was judged with her list when she posted it, and the
 *   list keeps it from the people on it. Cleared, the list would let the
 *   question appear, part way through its life, to a man she had listed,
 *   which tells him who asked it. So while she has a question the list still
 *   guards (questionTheListGuards), clearing is refused. Adding is not: an
 *   address added now applies from her next question.
 * - His list kept some open questions from him. Clearing it must not bring
 *   one back, because the question that reappeared would say who had asked
 *   it. So the moment is recorded, and every question already open then stops
 *   being offered to him (all of them alike, so that nothing can be read from
 *   which); the questions posted afterwards are offered as usual.
 *
 * Her row is held while this is checked, as posting a question holds it, so a
 * question posted at the same moment cannot slip in between the check and the
 * clearing.
 */
export async function clearAvoidList(db: Db, ownerId: string, now: Date): Promise<Result<object, "question_open">> {
  return db.transaction(async (tx): Promise<Result<object, "question_open">> => {
    await tx.select({ userId: members.userId }).from(members).where(eq(members.userId, ownerId)).for("update");
    if ((await questionTheListGuards(tx, ownerId, now)) !== null) return fail("question_open", CLEARING_WAITS);

    const removed = await tx
      .delete(avoidList)
      .where(eq(avoidList.ownerId, ownerId))
      .returning({ emailHash: avoidList.emailHash });
    if (removed.length > 0) await recordEvent(tx, { type: AVOID_LIST_CLEARED, userId: ownerId, now });
    return { ok: true };
  });
}

type Addressed = { id: string; email: string };

/**
 * Of `others`, the ids that must never meet `me`, by the lists as they stand
 * now: anyone who has listed my address, and anyone whose address I have
 * listed. It works in both directions because the person who made the list
 * should not be shown to the person on it either.
 *
 * Questions are judged by the stricter rule in apart.ts, which also looks at
 * when each address was added. This plain form is for callers outside a
 * question.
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
