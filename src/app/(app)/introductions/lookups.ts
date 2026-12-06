import "server-only";

import { and, desc, eq } from "drizzle-orm";

import type { Db } from "@/db";
import { blocks, introductions } from "@/db/schema";

/**
 * Small reads the introduction screens need and the server modules do not
 * offer. Each one answers only about the member asking, never about anyone
 * else, so none of them can be used to learn something new about a person.
 */

/**
 * My answer that this introduction was made to. Null unless the introduction
 * was made to me.
 *
 * The writer of an answer blocks or reports the person who asked it by
 * naming his own answer; the server works out who asked. This finds that
 * answer for the conversation page.
 */
export async function myAnswerInIntroduction(db: Db, userId: string, introductionId: string): Promise<string | null> {
  const rows = await db
    .select({ answerId: introductions.answerId })
    .from(introductions)
    .where(and(eq(introductions.id, introductionId), eq(introductions.answererId, userId)))
    .limit(1);
  return rows[0]?.answerId ?? null;
}

/** My most recent answer through which `askerId` introduced themselves to me. Null if there is none. */
export async function myAnswerIntroducedBy(db: Db, userId: string, askerId: string): Promise<string | null> {
  const rows = await db
    .select({ answerId: introductions.answerId })
    .from(introductions)
    .where(and(eq(introductions.askerId, askerId), eq(introductions.answererId, userId)))
    .orderBy(desc(introductions.createdAt))
    .limit(1);
  return rows[0]?.answerId ?? null;
}

/**
 * Have I blocked this person? Only my own blocks are looked at, never
 * whether they blocked me, which would tell me something they chose not to.
 * Used so that a profile I have just blocked says so instead of vanishing.
 */
export async function haveIBlocked(db: Db, userId: string, otherId: string): Promise<boolean> {
  const rows = await db
    .select({ blockedId: blocks.blockedId })
    .from(blocks)
    .where(and(eq(blocks.blockerId, userId), eq(blocks.blockedId, otherId)))
    .limit(1);
  return rows.length > 0;
}
