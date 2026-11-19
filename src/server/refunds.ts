import "server-only";

import { and, eq } from "drizzle-orm";

import type { Db } from "@/db";
import { orders } from "@/db/schema";

import { notify } from "./notices";

/**
 * Gives back whatever was paid for one introduction.
 *
 * Money is returned in three situations, all of which the member is told
 * about before paying: she never replies after his yes, she withdraws soon
 * after it, or a report about the introduction is upheld. In a live service
 * the refund would go back to the original payment method through the
 * payment provider; here the order is simply marked refunded.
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
