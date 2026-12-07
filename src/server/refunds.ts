import "server-only";

import { and, eq, gt } from "drizzle-orm";

import type { FeeBasis, IntroductionStatus } from "@/config/options";
import { REFUND_IF_SILENT_DAYS, REFUND_IF_WITHDRAWN_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { messages, orders } from "@/db/schema";
import { addDays, hoursBetween } from "@/lib/time";

import { notify } from "./notices";

/**
 * Gives back whatever was paid for one introduction.
 *
 * Money is returned in the five situations the terms list, all of which the
 * member is told about before paying: she sends no message within
 * `REFUND_IF_SILENT_DAYS` days of his yes; she ends the introduction without
 * having written since his yes; she ends it within `REFUND_IF_WITHDRAWN_HOURS`
 * hours of his yes, whatever was said; she deletes her account or is removed
 * by the service while they are talking; or a report he made about her in
 * that introduction is upheld, or is still waiting for review when she
 * deletes her account. In a live service the refund would go back to the
 * original payment method through the payment provider; here the order is
 * marked refunded.
 *
 * Returns the number of rupees refunded (0 if nothing had been paid).
 */
export async function refundIntroductionFee(
  db: Db,
  introductionId: string,
  reason: string,
  now: Date,
): Promise<number> {
  const refunded = await db
    .update(orders)
    .set({ status: "refunded", refundedAt: now, refundReason: reason })
    .where(and(eq(orders.introductionId, introductionId), eq(orders.status, "paid")))
    .returning({ userId: orders.userId, amountInr: orders.amountInr });

  let total = 0;
  for (const order of refunded) {
    total += order.amountInr;
    if (order.userId) {
      await notify(db, {
        toUserId: order.userId,
        subject: `Rs ${order.amountInr} refunded`,
        body: `Your introduction fee has been returned. Reason: ${reason}`,
        link: "/introductions",
        now,
      });
    }
  }
  return total;
}

/**
 * The reasons a member is given for a refund. They say why the money came
 * back and never how the introduction ended: the same words follow a
 * withdrawal, a close and a block, so a refund can never tell him that he
 * was blocked.
 */
export const REFUND_REASONS = {
  /** She ended it, by any means, without writing a word after his yes. */
  endedWithoutReply: "The introduction ended without a reply after your yes.",
  /** She ended it soon after his yes, whatever was said. */
  endedSoon: `The introduction ended within ${REFUND_IF_WITHDRAWN_HOURS} hours of your yes.`,
  /**
   * Nothing came from her for the set number of days after his yes. Given
   * while the conversation is still open, and also when it ended on his side
   * once those days had run out (`refundWhenAnswererEnds`).
   */
  silentForDays: `No reply came within ${REFUND_IF_SILENT_DAYS} days of your yes.`,
  /**
   * She deleted her account, or the service removed her. Both take away the
   * conversation he paid for, and neither is his doing; which of the two it
   * was is her business, so the words are the same.
   */
  endedEarly: "The introduction ended early, through no choice of yours.",
  /** A report he made about the other person in it was upheld. The refund rule is public, so this says no more than the refund does. */
  reportUpheld: "Your report about this introduction was upheld after review.",
} as const;

/**
 * The moment from which her silence has earned him his fee back: his yes plus
 * `REFUND_IF_SILENT_DAYS`. From then on the refund is owed whatever happens
 * next, provided she has still written nothing since his yes.
 */
export function silentRefundDueAt(respondedAt: Date): Date {
  return addDays(respondedAt, REFUND_IF_SILENT_DAYS);
}

/** Has the asker written anything since his yes? Her opening line came before it and is not a reply. */
export async function askerWroteSince(
  db: Db,
  introduction: { id: string; askerId: string },
  since: Date,
): Promise<boolean> {
  const written = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.introductionId, introduction.id),
        eq(messages.senderId, introduction.askerId),
        gt(messages.createdAt, since),
      ),
    )
    .limit(1);
  return written.length > 0;
}

/**
 * Whether the fee he paid goes back now that the asker is ending an open
 * introduction (by withdrawing, closing or blocking), and the reason he is
 * given. Null when it stays paid, or when nothing was paid.
 *
 * He paid to be answered. If she has written nothing since his yes, he got
 * nothing for his money, however long ago he said yes, so it goes back. If she
 * did write but ends it within `REFUND_IF_WITHDRAWN_HOURS` of his yes, it goes
 * back too: one line and a goodbye is not the conversation he paid for. Which
 * button she pressed never decides it.
 *
 * Pass the introduction as read under a lock, inside the transaction that
 * ends it, so that a yes or a message landing at the same moment is seen.
 */
export async function refundWhenAskerEnds(
  db: Db,
  introduction: {
    id: string;
    askerId: string;
    status: IntroductionStatus;
    feeBasis: FeeBasis | null;
    respondedAt: Date | null;
  },
  now: Date,
): Promise<string | null> {
  if (introduction.status !== "open" || introduction.feeBasis !== "paid" || introduction.respondedAt === null) {
    return null;
  }
  if (!(await askerWroteSince(db, introduction, introduction.respondedAt))) return REFUND_REASONS.endedWithoutReply;
  if (hoursBetween(introduction.respondedAt, now) <= REFUND_IF_WITHDRAWN_HOURS) return REFUND_REASONS.endedSoon;
  return null;
}

/**
 * Whether the fee he paid goes back now that an open introduction is ending
 * on his side, and the reason he is given. Null when it stays paid. His side
 * means he closes it, blocks her or deletes his account, or the service
 * suspends him.
 *
 * Each of these comes from his own choice or his own conduct, so as a rule
 * nothing goes back. The exception is a refund he was already owed: once
 * `REFUND_IF_SILENT_DAYS` have passed since his yes with no word from her,
 * the fee is his again. The job that pays that refund (`settleRefunds`) runs
 * only now and then, and an ending that comes before it runs must not cost
 * him the money. Before that moment an ending on his side earns nothing.
 *
 * Pass the introduction as read under a lock, inside the transaction that
 * ends it, as for `refundWhenAskerEnds`.
 */
export async function refundWhenAnswererEnds(
  db: Db,
  introduction: {
    id: string;
    askerId: string;
    status: IntroductionStatus;
    feeBasis: FeeBasis | null;
    respondedAt: Date | null;
  },
  now: Date,
): Promise<string | null> {
  if (introduction.status !== "open" || introduction.feeBasis !== "paid" || introduction.respondedAt === null) {
    return null;
  }
  if (now < silentRefundDueAt(introduction.respondedAt)) return null;
  if (await askerWroteSince(db, introduction, introduction.respondedAt)) return null;
  return REFUND_REASONS.silentForDays;
}
