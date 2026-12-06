import "server-only";

import { and, eq } from "drizzle-orm";

import type { Db } from "@/db";
import { answers } from "@/db/schema";
import { isId } from "@/server/eligibility";

/**
 * The id of this member's own answer to a question, or null if he has not
 * answered it.
 *
 * `myAnswers` lists his answers without their question ids, so the answer
 * page uses this to find which of them belongs to the question in its
 * address, and then shows that answer as `myAnswers` describes it. Only his
 * own answer can be found: the member's id is part of the lookup, and the
 * result is an id he already owns.
 */
export async function myAnswerIdFor(db: Db, answererId: string, questionId: string): Promise<string | null> {
  if (!isId(questionId)) return null;
  const rows = await db
    .select({ id: answers.id })
    .from(answers)
    .where(and(eq(answers.questionId, questionId), eq(answers.answererId, answererId)))
    .limit(1);
  return rows[0]?.id ?? null;
}
