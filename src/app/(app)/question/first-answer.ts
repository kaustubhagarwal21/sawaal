import "server-only";

import { and, eq, gt, lte } from "drizzle-orm";

import type { Db } from "@/db";
import { answers, questions } from "@/db/schema";
import { addDays } from "@/lib/time";
import { MONTH, median } from "@/server/board";

import { hoursToFirstAnswer } from "./question-view";

/**
 * How long questions in a city waited for their first answer over the
 * Board's longer period: the median, in hours, of questions that were
 * answered at all. Null when there is nothing to measure.
 *
 * It reads only times and question ids and returns one number for the whole
 * city, so it says nothing about any one person. It lets an asker whose
 * question has no answers yet be told, as a past figure, when answers
 * usually start to come.
 */
export async function typicalHoursToFirstAnswer(db: Db, city: string, now: Date): Promise<number | null> {
  const rows = await db
    .select({ questionId: questions.id, openedAt: questions.openedAt, answeredAt: answers.createdAt })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .where(
      and(
        eq(questions.city, city),
        gt(questions.openedAt, addDays(now, -MONTH)),
        lte(questions.openedAt, now),
        lte(answers.createdAt, now),
      ),
    );
  return median(hoursToFirstAnswer(rows));
}
