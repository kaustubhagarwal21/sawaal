import "server-only";

import { and, count, desc, eq, gt, inArray, isNotNull, lte, or } from "drizzle-orm";

import {
  FIRST_INTRODUCTION_FREE,
  INTRODUCTION_FEE_INR,
  REFUND_IF_SILENT_DAYS,
  WAIVER_YEAR_DAYS,
  WAIVERS_PER_YEAR,
} from "@/config/rules";
import type { OrderStatus } from "@/config/options";
import type { Db } from "@/db";
import { introductions, members, orders } from "@/db/schema";
import { isId } from "@/lib/ids";
import { addDays } from "@/lib/time";

import { isLiveAt } from "./lapses";
import { recordEvent } from "./notices";
import { REFUND_REASONS, askerWroteSince, refundIntroductionFee, silentRefundDueAt } from "./refunds";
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
  // His introductions hold the history, except those that are gone: the
  // other person deleted their account, or he deleted his own and joined
  // again. What they showed was written on his member row before they went.
  const [carried] = await db
    .select({ firstFreeUsedAt: members.firstFreeUsedAt, waiverUsedAt: members.waiverUsedAt })
    .from(members)
    .where(eq(members.userId, answererId))
    .limit(1);

  if (FIRST_INTRODUCTION_FREE && !carried?.firstFreeUsedAt) {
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
  // The carried date is his latest waiver. With one waiver a year that is
  // all that matters; it is counted only when no introduction shows a waiver
  // this year, so the same waiver is never counted twice.
  const carriedThisYear = carried?.waiverUsedAt != null && carried.waiverUsedAt > yearAgo ? 1 : 0;
  const used = Math.max(waived.n, carriedThisYear);
  return { basis: "paid", amountInr: INTRODUCTION_FEE_INR, waiverAvailable: used < WAIVERS_PER_YEAR };
}

export type PaymentSimulation = "success" | "failure";

export type ChargeError = "not_yours" | "not_waiting" | "already_paid" | "payment_failed";

/**
 * Takes the introduction fee (pretend: see the note at the top of this file).
 * A failed payment writes nothing at all, so there is never a half-paid order.
 *
 * Only for an introduction still waiting for his yes: the fee is taken as he
 * says yes and at no other time, so an introduction that has opened, ended or
 * run out of time is refused. Whether a fee is due at all (his first is free,
 * or he chose his waiver) is for the caller, `respondYes`, to decide first.
 */
export async function chargeIntroductionFee(
  db: Db,
  userId: string,
  introductionId: string,
  simulate: PaymentSimulation,
  now: Date,
): Promise<Result<{ orderId: string; amountInr: number }, ChargeError>> {
  const found = isId(introductionId)
    ? await db
        .select({
          answererId: introductions.answererId,
          status: introductions.status,
          createdAt: introductions.createdAt,
        })
        .from(introductions)
        .where(eq(introductions.id, introductionId))
        .limit(1)
    : [];
  // Only the person the introduction was made to can be asked to pay for it.
  if (found.length === 0 || found[0].answererId !== userId) {
    return fail("not_yours", "That introduction was not made to you.");
  }
  if (found[0].status !== "offered" || !isLiveAt(found[0], now)) {
    return fail("not_waiting", "This introduction is no longer waiting for your response, so nothing was charged.");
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
 * He paid to be answered. While the conversation is open, if she has written
 * nothing since his yes and `REFUND_IF_SILENT_DAYS` have gone by, the product
 * did not deliver what he paid for, so the money goes back without his having
 * to ask. Her opening line was written before his yes and does not count.
 *
 * If she has ended it herself (withdrawn, closed or blocked) without ever
 * writing after his yes, the fee goes back whatever the timing: ending it is
 * not a reply. That refund is normally made the moment she ends it (see
 * `refundWhenAskerEnds`); finding it here as well means none is ever missed.
 *
 * If he ended it (closed it, or blocked her), he chose to stop, and nothing
 * goes back, with one exception: if he ended it at or after the moment her
 * silence had earned him the fee back (`silentRefundDueAt`), that refund was
 * already owed, and ending the conversation before this job ran must not
 * lose it. His close and his block pay it at once (`refundWhenAnswererEnds`);
 * finding it here as well means none is ever missed. Deleting his account
 * pays it at once too (`deleteMyAccount`), and must, because the introduction
 * goes with his account and this job could not find it afterwards. So does
 * his suspension (`resolveReport`), and it must as well: a conversation the
 * service ended names neither of the two as having ended it, and this job
 * never looks at it.
 *
 * Returns how many introductions were refunded. The demo clock calls this.
 */
export async function settleRefunds(db: Db, now: Date): Promise<number> {
  const cutoff = addDays(now, -REFUND_IF_SILENT_DAYS);
  const waiting = await db
    .selectDistinct({
      id: introductions.id,
      askerId: introductions.askerId,
      answererId: introductions.answererId,
      status: introductions.status,
      respondedAt: introductions.respondedAt,
      endedAt: introductions.endedAt,
      endedBy: introductions.endedBy,
    })
    .from(introductions)
    .innerJoin(orders, and(eq(orders.introductionId, introductions.id), eq(orders.status, "paid")))
    .where(
      and(
        isNotNull(introductions.respondedAt),
        or(
          and(eq(introductions.status, "open"), lte(introductions.respondedAt, cutoff)),
          and(inArray(introductions.status, ["withdrawn", "closed"]), eq(introductions.endedBy, introductions.askerId)),
          // Ended by him: only one whose days of silence have run out can
          // qualify, and the exact moment is checked below.
          and(
            eq(introductions.status, "closed"),
            eq(introductions.endedBy, introductions.answererId),
            lte(introductions.respondedAt, cutoff),
          ),
        ),
      ),
    );

  let refunded = 0;
  for (const introduction of waiting) {
    if (introduction.respondedAt === null) continue;
    const endedByHim = introduction.endedBy === introduction.answererId;
    if (endedByHim && (introduction.endedAt === null || introduction.endedAt < silentRefundDueAt(introduction.respondedAt))) {
      continue;
    }
    if (await askerWroteSince(db, introduction, introduction.respondedAt)) continue;

    const endedByHer = introduction.endedBy === introduction.askerId;
    const reason = endedByHer ? REFUND_REASONS.endedWithoutReply : REFUND_REASONS.silentForDays;
    const amount = await refundIntroductionFee(db, introduction.id, reason, now);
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
