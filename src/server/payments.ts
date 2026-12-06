import "server-only";

import { and, count, desc, eq, gt, isNotNull, lte, or } from "drizzle-orm";

import {
  FIRST_INTRODUCTION_FREE,
  INTRODUCTION_FEE_INR,
  REFUND_IF_SILENT_DAYS,
  WAIVER_YEAR_DAYS,
  WAIVERS_PER_YEAR,
} from "@/config/rules";
import type { OrderStatus } from "@/config/options";
import type { Db } from "@/db";
import { introductions, messages, orders } from "@/db/schema";
import { addDays } from "@/lib/time";

import { recordEvent } from "./notices";
import { refundIntroductionFee } from "./refunds";
import { fail, type Result } from "./result";

/**
 * SIMULATED. No payment provider is connected to this prototype.
 *
 * Nothing here moves money. A "payment" is a row in the orders table whose
 * method is always "test", and the caller says whether the pretend payment
 * should succeed or fail so that both paths can be shown. The interface
 * labels the checkout as a test wherever it appears.
 *
 * The rule being simulated is real, though: the one charge in the product is
 * made when an answerer says yes to an introduction from a named person whose
 * profile he has already seen. His first is free, one a year can be waived,
 * and the fee goes back if no reply ever comes.
 */

export type Fee =
  | { basis: "first_free" }
  | { basis: "paid"; amountInr: number; waiverAvailable: boolean };

/**
 * What saying yes to an introduction would cost this answerer right now.
 * Shown to him before he decides, so the price is never a surprise.
 */
export async function feeFor(db: Db, answererId: string, now: Date): Promise<Fee> {
  if (FIRST_INTRODUCTION_FREE) {
    // The fee basis is written only at his yes, so "none has one" means that
    // no introduction of his has ever reached a conversation.
    const [reached] = await db
      .select({ n: count() })
      .from(introductions)
      .where(and(eq(introductions.answererId, answererId), isNotNull(introductions.feeBasis)));
    if (reached.n === 0) return { basis: "first_free" };
  }

  const yearAgo = addDays(now, -WAIVER_YEAR_DAYS);
  const [waived] = await db
    .select({ n: count() })
    .from(introductions)
    .where(
      and(
        eq(introductions.answererId, answererId),
        eq(introductions.feeBasis, "waiver"),
        gt(introductions.respondedAt, yearAgo),
      ),
    );
  return { basis: "paid", amountInr: INTRODUCTION_FEE_INR, waiverAvailable: waived.n < WAIVERS_PER_YEAR };
}

export type PaymentSimulation = "success" | "failure";

export type ChargeError = "not_yours" | "already_paid" | "payment_failed";

/**
 * Takes the introduction fee (pretend: see the note at the top of this file).
 * A failed payment writes nothing at all, so there is never a half-paid order.
 */
export async function chargeIntroductionFee(
  db: Db,
  userId: string,
  introductionId: string,
  simulate: PaymentSimulation,
  now: Date,
): Promise<Result<{ orderId: string; amountInr: number }, ChargeError>> {
  const found = await db
    .select({ answererId: introductions.answererId })
    .from(introductions)
    .where(eq(introductions.id, introductionId))
    .limit(1);
  // Only the person the introduction was made to can be asked to pay for it.
  if (found.length === 0 || found[0].answererId !== userId) {
    return fail("not_yours", "That introduction was not made to you.");
  }

  const paid = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.introductionId, introductionId), eq(orders.status, "paid")))
    .limit(1);
  if (paid.length > 0) return fail("already_paid", "This introduction has already been paid for.");

  if (simulate === "failure") {
    return fail("payment_failed", "The test payment did not go through. Nothing was charged and the introduction is still waiting for you.");
  }

  const [order] = await db
    .insert(orders)
    .values({
      userId,
      introductionId,
      amountInr: INTRODUCTION_FEE_INR,
      status: "paid",
      method: "test",
      createdAt: now,
    })
    .returning({ id: orders.id, amountInr: orders.amountInr });

  await recordEvent(db, {
    type: "fee_paid",
    userId,
    meta: { introductionId, orderId: order.id, amountInr: order.amountInr },
    now,
  });
  return { ok: true, orderId: order.id, amountInr: order.amountInr };
}

/**
 * Returns the fee wherever he said yes and paid, and no reply came.
 *
 * He paid to be answered. If she has written nothing since his yes and enough
 * days have gone by, the product did not deliver what he paid for, so the
 * money goes back without his having to ask. Her opening line was written
 * before his yes and therefore does not count as a reply.
 *
 * That holds while the conversation is open, and equally once she has closed
 * it herself without writing: closing is not a reply. If he closed it, he
 * chose to stop, and nothing goes back.
 *
 * Returns how many introductions were refunded. The demo clock calls this.
 */
export async function settleRefunds(db: Db, now: Date): Promise<number> {
  const cutoff = addDays(now, -REFUND_IF_SILENT_DAYS);
  const waiting = await db
    .selectDistinct({
      id: introductions.id,
      askerId: introductions.askerId,
      respondedAt: introductions.respondedAt,
    })
    .from(introductions)
    .innerJoin(orders, and(eq(orders.introductionId, introductions.id), eq(orders.status, "paid")))
    .where(
      and(
        lte(introductions.respondedAt, cutoff),
        or(
          eq(introductions.status, "open"),
          and(eq(introductions.status, "closed"), eq(introductions.endedBy, introductions.askerId)),
        ),
      ),
    );

  let refunded = 0;
  for (const introduction of waiting) {
    if (introduction.respondedAt === null) continue;
    const replies = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.introductionId, introduction.id),
          eq(messages.senderId, introduction.askerId),
          gt(messages.createdAt, introduction.respondedAt),
        ),
      )
      .limit(1);
    if (replies.length > 0) continue;

    const amount = await refundIntroductionFee(
      db,
      introduction.id,
      `No reply came within ${REFUND_IF_SILENT_DAYS} days of your yes.`,
      now,
    );
    if (amount > 0) refunded += 1;
  }
  return refunded;
}

export type OrderLine = {
  id: string;
  amountInr: number;
  status: OrderStatus;
  createdAt: Date;
  refundedAt: Date | null;
  refundReason: string | null;
  introductionId: string | null;
};

/** A member's own payments and refunds, newest first. */
export async function ordersFor(db: Db, userId: string): Promise<OrderLine[]> {
  return db
    .select({
      id: orders.id,
      amountInr: orders.amountInr,
      status: orders.status,
      createdAt: orders.createdAt,
      refundedAt: orders.refundedAt,
      refundReason: orders.refundReason,
      introductionId: orders.introductionId,
    })
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.createdAt), desc(orders.id));
}
