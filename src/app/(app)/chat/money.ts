import type { OrderStatus } from "@/config/options";
import { REFUND_IF_WITHDRAWN_HOURS, WAIVERS_PER_YEAR } from "@/config/rules";
import { refundCases } from "@/lib/fee-rule";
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

/** Every case that sends a fee back, after "...comes back by itself if", in the words the Account page uses. */
function refundConditions(otherFirstName: string): string {
  return refundCases(nameFor(otherFirstName), "this");
}

/** When a fee goes back without anyone having to ask. Said once, before he pays. */
export function refundRule(otherFirstName: string): string {
  return `If you pay, the fee comes back by itself if ${refundConditions(otherFirstName)}.`;
}

/**
 * For the asker, before she withdraws from or closes an open conversation:
 * when ending it sends his fee back (`refundWhenAskerEnds` on the server; a
 * block from her follows the same rule). It is said whether or not he paid,
 * because what he paid is his business and not hers.
 */
export function feeBackIfYouEnd(): string {
  return (
    "If they paid to say yes, the fee goes back to them if you have not written to them since their yes, " +
    `or if they said yes within the last ${REFUND_IF_WITHDRAWN_HOURS} hours.`
  );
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
      if (open) lines.push(`It comes back by itself if ${refundConditions(otherFirstName)}.`);
    }
  }
  return { paid: true, lines };
}
