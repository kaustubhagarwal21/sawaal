import { REFUND_IF_SILENT_DAYS, REFUND_IF_WITHDRAWN_HOURS } from "@/config/rules";

/**
 * Every case in which the introduction fee comes back by itself, in the order
 * the terms list them ("Refunds" in src/content/docs/terms.ts), worded to
 * follow "...comes back by itself if". `who` names the other person; the
 * introduction is "this" one on a page about it and "that" one elsewhere.
 *
 * One wording for every page that states the rule, so that what he reads at
 * the moment he pays, under a paid conversation and on the Account page
 * never names fewer cases than the terms do.
 */
export function refundCases(who: string, introduction: "this" | "that" = "that"): string {
  return (
    `${who} writes nothing for ${REFUND_IF_SILENT_DAYS} days after your yes, ends the introduction ` +
    `without writing or within ${REFUND_IF_WITHDRAWN_HOURS} hours of your yes, deletes their account or is removed ` +
    `while you are talking, or if your report about them in ${introduction} introduction is upheld or is still ` +
    "waiting for review when they delete their account"
  );
}
