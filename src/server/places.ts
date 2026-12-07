import "server-only";

import { and, asc, count, eq, gt, isNotNull, isNull, lte, sql } from "drizzle-orm";

import { WEEK_DAYS } from "@/config/rules";
import type { Db } from "@/db";
import { answers, members, questions } from "@/db/schema";
import { cityCapacity, placesFree, weeklyAllowance } from "@/lib/allowance";
import { slotCameBack } from "@/lib/answer-return";
import { addDays } from "@/lib/time";

/**
 * Places and the weekly allowance: how a city with far more answerers than
 * askers still gives everyone a fair turn.
 *
 * The arithmetic lives in src/lib/allowance.ts. This file counts the rows.
 */

export type CityNumbers = {
  city: string;
  /** Active members who may ask. */
  askers: number;
  /** Questions opened in the last seven days. */
  questionsThisWeek: number;
  /** Room for answers this week: eight per question. */
  capacity: number;
  /** Answerers who have a place. */
  admittedAnswerers: number;
  /** Answerers still waiting for one. */
  waitingAnswerers: number;
  /** Answers each admitted answerer may write this week. */
  allowance: number;
};

export async function cityNumbers(db: Db, city: string, now: Date): Promise<CityNumbers> {
  const weekAgo = addDays(now, -WEEK_DAYS);
  const active = and(eq(members.city, city), eq(members.status, "active"));

  const [askers] = await db.select({ n: count() }).from(members).where(and(active, eq(members.canAsk, true)));
  const [admitted] = await db
    .select({ n: count() })
    .from(members)
    .where(and(active, eq(members.canAnswer, true), isNotNull(members.admittedAt)));
  const [waiting] = await db
    .select({ n: count() })
    .from(members)
    .where(and(active, eq(members.canAnswer, true), isNull(members.admittedAt)));
  // Only questions already asked by `now` count. The demo writes a persona's
  // history through postQuestion dated in the past, and a question dated
  // after that moment must not make room for anyone then.
  const [asked] = await db
    .select({ n: count() })
    .from(questions)
    .where(and(eq(questions.city, city), gt(questions.openedAt, weekAgo), lte(questions.openedAt, now)));

  const capacity = cityCapacity(asked.n);
  return {
    city,
    askers: askers.n,
    questionsThisWeek: asked.n,
    capacity,
    admittedAnswerers: admitted.n,
    waitingAnswerers: waiting.n,
    allowance: weeklyAllowance(capacity, admitted.n),
  };
}

/**
 * How many of this week's answers a member has used. An answer counts from
 * the moment it is written until its slot is returned, which happens only
 * when the asker did not get to it in time (`slotCameBack`).
 *
 * An answer he took back himself still counts. The same column marks it, so
 * the two are told apart by the one test made for that (src/lib/answer-return.ts):
 * if taking an answer back returned its slot, a writer could be read, take
 * the answer back and write again, and so have more of her attention than the
 * allowance gives anyone. A member writes only a few answers in a week, so
 * they are read here and counted with that test rather than repeated in SQL.
 */
export async function answersUsedThisWeek(db: Db, memberId: string, now: Date): Promise<number> {
  const weekAgo = addDays(now, -WEEK_DAYS);
  const written = await db
    .select({ decision: answers.decision, slotReturnedAt: answers.slotReturnedAt, createdAt: answers.createdAt })
    .from(answers)
    .where(and(eq(answers.answererId, memberId), gt(answers.createdAt, weekAgo)));
  return written.filter((answer) => !slotCameBack(answer)).length;
}

export async function answersLeftThisWeek(db: Db, memberId: string, city: string, now: Date): Promise<number> {
  const numbers = await cityNumbers(db, city, now);
  return Math.max(0, numbers.allowance - (await answersUsedThisWeek(db, memberId, now)));
}

/**
 * Admits waiting answerers, in the order they joined, for as long as the city
 * has room. Called whenever room may have appeared (a question was asked) and
 * by the demo clock. Returns the ids of those admitted.
 *
 * Counting the free places and filling them must not interleave with another
 * run for the same city, or two runs would each fill the same free places
 * with different people. So each run first takes a lock named after the
 * city, held until its transaction ends: a second run waits, then counts
 * what the first has already done.
 */
export async function admitWaiting(db: Db, city: string, now: Date): Promise<string[]> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`admit_waiting:${city}`}))`);

    const numbers = await cityNumbers(tx, city, now);
    const free = placesFree(numbers.capacity, numbers.admittedAnswerers);
    if (free === 0) return [];

    const next = await tx
      .select({ userId: members.userId })
      .from(members)
      .where(
        and(
          eq(members.city, city),
          eq(members.status, "active"),
          eq(members.canAnswer, true),
          isNull(members.admittedAt),
        ),
      )
      .orderBy(asc(members.createdAt), asc(members.userId))
      .limit(free);

    for (const row of next) {
      await tx.update(members).set({ admittedAt: now }).where(eq(members.userId, row.userId));
    }
    return next.map((row) => row.userId);
  });
}

/**
 * Where a waiting answerer stands: 1 means next. Null if they already have a
 * place or are not an answerer.
 */
export async function waitingPosition(db: Db, memberId: string): Promise<number | null> {
  const rows = await db.select().from(members).where(eq(members.userId, memberId)).limit(1);
  const me = rows[0];
  if (!me || !me.canAnswer || me.admittedAt !== null || me.status !== "active") return null;

  const queue = await db
    .select({ userId: members.userId })
    .from(members)
    .where(
      and(
        eq(members.city, me.city),
        eq(members.status, "active"),
        eq(members.canAnswer, true),
        isNull(members.admittedAt),
      ),
    )
    .orderBy(asc(members.createdAt), asc(members.userId));
  const index = queue.findIndex((row) => row.userId === memberId);
  return index === -1 ? null : index + 1;
}
