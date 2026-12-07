import { describe, expect, it } from "vitest";

import {
  byDay,
  lastIdOf,
  mergeMessages,
  sharePlanText,
  showsSafetyCard,
  toLine,
  type MessageLine,
} from "@/app/(app)/chat/messages";
import { feeBackIfYouEnd, feeOffer, paymentLines, refundRule } from "@/app/(app)/chat/money";
import { APP_NAME } from "@/config/brand";
import {
  INTRODUCTION_FEE_INR,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  SAFETY_CARD_AFTER_MESSAGES,
  WAIVERS_PER_YEAR,
} from "@/config/rules";

const NOW = new Date("2026-11-20T12:00:00Z");
const INTRODUCTION = "6f1c2a9e-4b7d-4c1a-9e2f-3d5b8a7c6e10";
const ANOTHER = "0b9d8c7e-6f5a-4e3d-8c2b-1a0f9e8d7c6b";

function line(id: number, at = NOW.toISOString(), mine = false): MessageLine {
  return { id, mine, body: `Message ${id}`, at };
}

describe("messages sent to the browser", () => {
  it("carry only what the page needs: no sender id, and the time as text", () => {
    const fromServer = { id: 7, mine: false, body: "Hello", createdAt: NOW, senderId: "someone" };
    const sent = toLine(fromServer);
    expect(sent).toEqual({ id: 7, mine: false, body: "Hello", at: "2026-11-20T12:00:00.000Z" });
    expect(Object.keys(sent).sort()).toEqual(["at", "body", "id", "mine"]);
  });

  it("are kept once each when a message arrives both from this page and from a poll", () => {
    const merged = mergeMessages([line(1), line(2, undefined, true)], [line(2, undefined, true), line(3)]);
    expect(merged.map((message) => message.id)).toEqual([1, 2, 3]);
  });

  it("stay in the order the server stored them, whatever order they arrive in", () => {
    const merged = mergeMessages([line(5)], [line(4), line(2)]);
    expect(merged.map((message) => message.id)).toEqual([2, 4, 5]);
  });

  it("are returned as a new list when nothing new has arrived", () => {
    const current = [line(1)];
    const merged = mergeMessages(current, []);
    expect(merged).toEqual(current);
    expect(merged).not.toBe(current);
  });

  it("give the next poll the newest id, or 0 before the first message", () => {
    expect(lastIdOf([])).toBe(0);
    expect(lastIdOf([line(3), line(9), line(4)])).toBe(9);
  });

  it("are grouped under the day they were sent in India", () => {
    const lateEvening = line(1, "2026-12-07T18:29:00Z");
    const afterMidnight = line(2, "2026-12-07T18:31:00Z");
    const morning = line(3, "2026-12-08T03:35:00Z");
    expect(byDay([lateEvening, afterMidnight, morning])).toEqual([
      { day: "Mon 7 Dec", messages: [lateEvening] },
      { day: "Tue 8 Dec", messages: [afterMidnight, morning] },
    ]);
    expect(byDay([])).toEqual([]);
  });
});

describe("the meeting safely card", () => {
  it("appears once the two have written the number of messages the rules set", () => {
    expect(showsSafetyCard(SAFETY_CARD_AFTER_MESSAGES - 1)).toBe(false);
    expect(showsSafetyCard(SAFETY_CARD_AFTER_MESSAGES)).toBe(true);
  });

  it("offers a plan to send a friend, with blanks to fill in", () => {
    const plan = sharePlanText("Rohit");
    expect(plan).toContain(`I am meeting Rohit, someone I met on ${APP_NAME}`);
    for (const blank of ["[place]", "[day]", "[time]"]) expect(plan).toContain(blank);
    expect(plan).not.toMatch(/[—!]/);
  });
});

describe("what saying yes costs", () => {
  it("is free for a first introduction", () => {
    expect(feeOffer({ basis: "first_free" })).toEqual({
      free: true,
      sentence: "Saying yes is free, because this is your first introduction.",
    });
  });

  it("gives the server's price, and says how many introductions a year can be free", () => {
    const offer = feeOffer({ basis: "paid", amountInr: INTRODUCTION_FEE_INR, waiverAvailable: true });
    expect(offer.free).toBe(false);
    if (offer.free) return;
    expect(offer.amountInr).toBe(INTRODUCTION_FEE_INR);
    expect(offer.waiverAvailable).toBe(true);
    expect(offer.sentence).toBe(`Saying yes costs Rs ${INTRODUCTION_FEE_INR}.`);
    expect(offer.waiverHint.startsWith(`${WAIVERS_PER_YEAR} introduction`)).toBe(true);
  });

  it("states every case in which the fee comes back, with the numbers from the rules", () => {
    expect(refundRule("Meera")).toBe(
      `If you pay, the fee comes back by itself if Meera writes nothing for ${REFUND_IF_SILENT_DAYS} days after your yes, ` +
        `ends the introduction without writing or within ${REFUND_IF_WITHDRAWN_HOURS} hours of your yes, deletes their ` +
        "account or is removed while you are talking, or if your report about them in this introduction is upheld or " +
        "is still waiting for review when they delete their account.",
    );
    expect(refundRule("")).toContain("if the other person writes nothing");
  });
});

describe("what she is told before she ends an open conversation", () => {
  it("says when his fee goes back, without saying whether he paid", () => {
    expect(feeBackIfYouEnd()).toBe(
      "If they paid to say yes, the fee goes back to them if you have not written to them since their yes, " +
        `or if they said yes within the last ${REFUND_IF_WITHDRAWN_HOURS} hours.`,
    );
    expect(feeBackIfYouEnd()).not.toMatch(/[!—]/);
  });
});

describe("what was paid for an introduction", () => {
  const paid = {
    amountInr: INTRODUCTION_FEE_INR,
    status: "paid" as const,
    createdAt: NOW,
    refundedAt: null,
    refundReason: null,
    introductionId: INTRODUCTION,
  };

  it("says it cost nothing when there is no payment for this introduction", () => {
    expect(paymentLines([{ ...paid, introductionId: ANOTHER }], INTRODUCTION, "Meera", true)).toEqual({
      paid: false,
      lines: ["This introduction cost you nothing."],
    });
  });

  it("reminds the payer of every case in which the fee comes back while the conversation is open", () => {
    const result = paymentLines([paid], INTRODUCTION, "Meera", true);
    expect(result.paid).toBe(true);
    expect(result.lines).toEqual([
      `You paid Rs ${INTRODUCTION_FEE_INR} on Fri 20 Nov.`,
      `It comes back by itself if Meera writes nothing for ${REFUND_IF_SILENT_DAYS} days after your yes, ` +
        `ends the introduction without writing or within ${REFUND_IF_WITHDRAWN_HOURS} hours of your yes, deletes their ` +
        "account or is removed while you are talking, or if your report about them in this introduction is upheld or " +
        "is still waiting for review when they delete their account.",
    ]);
  });

  it("drops the reminder once the conversation has ended", () => {
    expect(paymentLines([paid], INTRODUCTION, "Meera", false).lines).toEqual([
      `You paid Rs ${INTRODUCTION_FEE_INR} on Fri 20 Nov.`,
    ]);
  });

  it("says when a fee was returned, in the server's own words", () => {
    const refunded = {
      ...paid,
      status: "refunded" as const,
      refundedAt: new Date("2026-11-27T12:00:00Z"),
      refundReason: `Meera did not write within ${REFUND_IF_SILENT_DAYS} days.`,
    };
    expect(paymentLines([refunded], INTRODUCTION, "Meera", false)).toEqual({
      paid: true,
      lines: [
        `You paid Rs ${INTRODUCTION_FEE_INR} on Fri 20 Nov, and it was returned on Fri 27 Nov. Meera did not write within ${REFUND_IF_SILENT_DAYS} days.`,
      ],
    });
  });
});
