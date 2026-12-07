import "server-only";

import { and, desc, eq } from "drizzle-orm";

import type { Db } from "@/db";
import { introductions } from "@/db/schema";
import { introductionNamesHer } from "@/server/safety";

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

/**
 * My most recent answer through which `askerId` introduced themselves to me
 * and which still names them to me (`introductionNamesHer`): the introduction
 * is going, or I replied to it. Null if there is none.
 *
 * An introduction that ended before I replied is left out. It names nobody on
 * my screens, so the menu on a profile page must not name the answer behind
 * it either: if it did, the menu on the page of someone I know by name would
 * point at my answer to another of her questions exactly when that question
 * was hers, and a block from it would take that answer back rather than
 * block her.
 */
export async function myAnswerIntroducedBy(db: Db, userId: string, askerId: string, now: Date): Promise<string | null> {
  const rows = await db
    .select({
      answerId: introductions.answerId,
      status: introductions.status,
      createdAt: introductions.createdAt,
      respondedAt: introductions.respondedAt,
    })
    .from(introductions)
    .where(and(eq(introductions.askerId, askerId), eq(introductions.answererId, userId)))
    .orderBy(desc(introductions.createdAt), desc(introductions.id));
  return rows.find((row) => introductionNamesHer(row, now))?.answerId ?? null;
}

// There is deliberately no "have I blocked this person?" here. A writer could
// once block the person who asked without ever learning who she is (through
// his own answer; he now takes the answer back instead), and blocks made then
// remain, so a page that answered that question for any id he typed would
// tell him exactly who she was.
