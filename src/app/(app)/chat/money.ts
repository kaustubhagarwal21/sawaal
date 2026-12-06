import type { OrderStatus } from "@/config/options";
import { REFUND_IF_SILENT_DAYS, REFUND_IF_WITHDRAWN_HOURS, WAIVERS_PER_YEAR } from "@/config/rules";
import type { Fee } from "@/server/payments";

import { nameFor } from "../introductions/stages";
import { counted, dayLabel } from "../introductions/when";

/**
 * What saying yes costs, and what was paid, in words.
 *
 * Money in this prototype is simulated and the page labels it so; these
 * sentences describe the rule being simulated, which is the real one.
 */

export type FeeOffer =
  | { free: true; sentence: string }
  | { free: false; amountInr: number; waiverAvailable: boolean; sentence: string; waiverHint: string };

/** The price beside the yes button, worked out by the server before he decides. */
export function feeOffer(fee: Fee): FeeOffer {
  if (fee.basis === "first_free") {
    return { free: true, sentence: "Saying yes is free, because this is your first introduction." };
  }
  return {
    free: false,
    amountInr: fee.amountInr,
    waiverAvailable: fee.waiverAvailable,
    sentence: `Saying yes costs Rs ${fee.amountInr}.`,
    waiverHint: `${counted(WAIVERS_PER_YEAR, "introduction")} a year can be free, no questions asked. You have not used yours in the last year.`,
  };
}

/** The two things that send a fee back, after "...comes back automatically if". */
function refundConditions(otherFirstName: string): string {
  return (
    `${nameFor(otherFirstName)} sends no message within ${REFUND_IF_SILENT_DAYS} days of your yes, ` +
    `or withdraws within ${REFUND_IF_WITHDRAWN_HOURS} hours of it`
  );
}

/** When a fee goes back without anyone having to ask. Said once, before he pays. */
export function refundRule(otherFirstName: string): string {
  return `If you pay, the fee comes back automatically if ${refundConditions(otherFirstName)}.`;
}

type OrderLike = {
  amountInr: number;
  status: OrderStatus;
  createdAt: Date;
  refundedAt: Date | null;
  refundReason: string | null;
  introductionId: string | null;
};

/**
 * The payer's lines under a conversation: what this introduction cost him
 * and whether it came back. The refund reason is the server's own sentence.
 * While the conversation is open he is reminded when the fee would come back.
 * `paid` says whether any (test) money was involved, so the page can label it.
 */
export function paymentLines(
  orders: readonly OrderLike[],
  introductionId: string,
  otherFirstName: string,
  open: boolean,
): { paid: boolean; lines: string[] } {
  const forThis = orders.filter((order) => order.introductionId === introductionId);
  if (forThis.length === 0) return { paid: false, lines: ["This introduction cost you nothing."] };

  const lines: string[] = [];
  for (const order of forThis) {
    if (order.status === "refunded") {
      const when = order.refundedAt ? ` on ${dayLabel(order.refundedAt)}` : "";
      const why = order.refundReason ? ` ${order.refundReason}` : "";
      lines.push(`You paid Rs ${order.amountInr} on ${dayLabel(order.createdAt)}, and it was returned${when}.${why}`);
    } else {
      lines.push(`You paid Rs ${order.amountInr} on ${dayLabel(order.createdAt)}.`);
      if (open) lines.push(`It comes back automatically if ${refundConditions(otherFirstName)}.`);
    }
  }
  return { paid: true, lines };
}
