import { describe, expect, it } from "vitest";

import { feeRule } from "@/app/(app)/account/account-view";
import { REFUND_IF_SILENT_DAYS, REFUND_IF_WITHDRAWN_HOURS } from "@/config/rules";

import { refundCases } from "./fee-rule";

describe("the cases in which the fee comes back by itself", () => {
  it("names all five that the terms list, with the numbers from the rules", () => {
    const cases = refundCases("Meera", "this");
    expect(cases).toBe(
      `Meera writes nothing for ${REFUND_IF_SILENT_DAYS} days after your yes, ends the introduction without writing ` +
        `or within ${REFUND_IF_WITHDRAWN_HOURS} hours of your yes, deletes their account or is removed while you are ` +
        "talking, or if your report about them in this introduction is upheld or is still waiting for review when " +
        "they delete their account",
    );
    expect(cases).not.toMatch(/[!—]/);
  });

  it("is word for word what the Account page says about the fee", () => {
    expect(feeRule()).toContain(`It comes back by itself if ${refundCases("the other person")}.`);
  });
});
