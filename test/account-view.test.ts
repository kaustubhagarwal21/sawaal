import { describe, expect, it } from "vitest";

import {
  ERASED,
  STAYS,
  addressCount,
  afterClearing,
  afterGiving,
  afterWithdrawing,
  canGiveConsent,
  clearingRules,
  clearingWaits,
  consentApplies,
  consentLines,
  feeRule,
  feeStanding,
  missingForResume,
  parseAddresses,
  pauseEffects,
  paymentRow,
  paymentsSummary,
  privacySaved,
  type ConsentFacts,
} from "@/app/(app)/account/account-view";
import { dateLabel, isoDay, momentLabel } from "@/app/(app)/account/dates";
import { AFTER_DELETION, DELETED_FLAG, DELETE_PHRASE, confirmsDeletion } from "@/app/(app)/account/delete-phrase";
import {
  INTRODUCTION_FEE_INR,
  NO_RESPONSE_LOCKOUT_DAYS,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  RESPONSE_WINDOW_HOURS,
  UNREAD_RETURN_DAYS,
  WAIVER_YEAR_DAYS,
} from "@/config/rules";
import { PRIVACY_DOC } from "@/content/docs/privacy";
import { CONSENT_ITEMS, requiredItemsFor, type CurrentConsent } from "@/server/consents";
import type { OrderLine } from "@/server/payments";

// 5:30 pm on Friday 20 November in India.
const NOW = new Date("2026-11-20T12:00:00Z");
const ORDER_ID = "6f1c2a9e-4b7d-4c1a-9e2f-3d5b8a7c6e10";

/** Every sentence on the page follows the house style, and none can tell an answerer what was decided about him. */
function expectHouseStyle(text: string) {
  expect(text).not.toMatch(/[—!]/);
  expect(text).not.toMatch(/\b(simply|just)\b/i);
  expect(text).not.toMatch(/\b(she|he|her|him|his|hers)\b/i);
  expect(text).not.toMatch(/\b(kept|passed)\b/i);
}

/** The catalogue as `currentConsents` returns it, every item answered the same way at the same moment. */
function catalogue(granted: boolean, at: Date | null = NOW): CurrentConsent[] {
  return CONSENT_ITEMS.map((item) => ({
    item: item.id,
    label: item.label,
    explanation: item.explanation,
    required: item.required,
    granted,
    at,
  }));
}

function withAnswer(consents: CurrentConsent[], item: string, granted: boolean, at: Date | null = NOW) {
  return consents.map((consent) => (consent.item === item ? { ...consent, granted, at } : consent));
}

const ELITMUS: ConsentFacts = { verification: "elitmus", collegeKnown: true, required: requiredItemsFor("elitmus") };
const INVITED: ConsentFacts = { verification: "invited", collegeKnown: false, required: requiredItemsFor("invited") };

function lineFor(lines: ReturnType<typeof consentLines>, item: string) {
  const line = lines.find((candidate) => candidate.item === item);
  if (!line) throw new Error(`no line for ${item}`);
  return line;
}

describe("the consents a member is shown", () => {
  it("lists every item for a member verified with eLitmus, with the answer and its date", () => {
    const lines = consentLines(catalogue(true), ELITMUS);
    expect(lines.map((line) => line.item)).toEqual(CONSENT_ITEMS.map((item) => item.id));
    for (const line of lines) {
      expect(line.answer).toBe("Yes, since 20 Nov 2026");
      expect(line.offer?.choice).toBe("withdraw");
    }
  });

  it("leaves out the eLitmus import items for a member verified by invitation", () => {
    const lines = consentLines(catalogue(true), INVITED);
    expect(lines.some((line) => line.item.startsWith("import:"))).toBe(false);
    expect(lines.map((line) => line.item)).toEqual(["process:gender_and_seeking", "declare:single", "email:product_news"]);
  });

  it("warns that withdrawing an item the profile depends on pauses it", () => {
    const lines = consentLines(catalogue(true), ELITMUS);
    for (const item of requiredItemsFor("elitmus")) {
      const line = lineFor(lines, item);
      expect(line.binding).toBe(true);
      expect(line.consequence).toContain("pauses your profile at once");
      expect(line.offer).toEqual({ choice: "withdraw", label: "Withdraw" });
    }
  });

  it("offers to give a binding item again once it has been withdrawn", () => {
    const lines = consentLines(withAnswer(catalogue(true), "process:gender_and_seeking", false), ELITMUS);
    const line = lineFor(lines, "process:gender_and_seeking");
    expect(line.answer).toBe("No, since 20 Nov 2026");
    expect(line.offer).toEqual({ choice: "give", label: "Give it again" });
    expect(line.consequence).toBe("Your profile cannot be live without it. Give it again, then resume your profile.");
  });

  it("asks for the declaration to be signed again rather than given, in the button and the sentence alike", () => {
    const lines = consentLines(withAnswer(catalogue(true), "declare:single", false), INVITED);
    const line = lineFor(lines, "declare:single");
    expect(line.offer).toEqual({ choice: "give", label: "Sign it again" });
    expect(line.consequence).toBe("Your profile cannot be live without it. Sign it again, then resume your profile.");
  });

  it("does not offer a college when none is held, whether none came across or it was withdrawn, and says why", () => {
    // Withdrawing the college removes it (withdrawConsent), so afterwards the member holds none, as one who never brought it across.
    const facts = { ...ELITMUS, collegeKnown: false };
    for (const answeredAt of [NOW, null]) {
      const consents = withAnswer(catalogue(true), "import:college", false, answeredAt);
      const line = lineFor(consentLines(consents, facts), "import:college");
      expect(line.offer).toBeNull();
      expect(line.consequence).toBe("No college is held for you. A college can be brought across only while verifying.");
    }
  });

  it("offers the college whenever one is held and the consent is not given", () => {
    const line = lineFor(consentLines(withAnswer(catalogue(true), "import:college", false), ELITMUS), "import:college");
    expect(line.binding).toBe(false);
    expect(line.offer).toEqual({ choice: "give", label: "Give it again" });
  });

  it("says before the college is withdrawn that it will be removed with the tick that used it, and cannot be given again", () => {
    const line = lineFor(consentLines(catalogue(true), ELITMUS), "import:college");
    expect(line.offer).toEqual({ choice: "withdraw", label: "Withdraw" });
    expect(line.consequence).toContain("Withdrawing it removes your college");
    expect(line.consequence).toContain("can no longer appear on your profile");
    expect(line.consequence).toContain("the tick that keeps you apart from people from your college is cleared");
    // Recorded like any change of those choices, so the questions already open are judged as before.
    expect(line.consequence).toContain("questions already open stay as they were");
    // Which is why a keyed hash of it stays in those records (removeCollege): the line must not say it all goes.
    expect(line.consequence).toContain(
      "to judge them as before, only a scrambled form of the college (a hash) stays, in the dated record of each such change",
    );
    expect(line.consequence).toContain("it cannot be given again afterwards");
    expect(line.consequence).not.toContain("does not remove");
  });

  it("says on the privacy page what withdrawing the college keeps, as the Account page does", () => {
    const section = PRIVACY_DOC.sections.find((candidate) => candidate.heading === "Consent, item by item");
    const text = section?.paragraphs.join(" ") ?? "";
    expect(text).toContain("Withdrawing the college removes it: it leaves your profile");
    expect(text).toContain("questions already open stay as they were");
    expect(text).toContain(
      "To judge those as before, only a keyed hash of the college (a scrambled form, never its name) stays, in the event log's dated record of each such change.",
    );
  });

  it("asks for one more tap before a withdrawal that pauses the profile or cannot be undone, and only then", () => {
    const lines = consentLines(catalogue(true), ELITMUS);
    for (const item of requiredItemsFor("elitmus")) expect(lineFor(lines, item).confirmFirst).toBe(true);
    // A withdrawn college can never be given again.
    expect(lineFor(lines, "import:college").confirmFirst).toBe(true);
    expect(lineFor(lines, "email:product_news").confirmFirst).toBe(false);
    // Giving is never behind the extra tap.
    const given = consentLines(catalogue(false), ELITMUS);
    expect(given.every((line) => !line.confirmFirst)).toBe(true);
  });

  it("turns product news on and off, and says the member's own notices carry on either way", () => {
    const on = lineFor(consentLines(catalogue(true), ELITMUS), "email:product_news");
    expect(on.offer).toEqual({ choice: "withdraw", label: "Turn it off" });
    expect(on.consequence).toContain("carry on");

    const off = lineFor(consentLines(withAnswer(catalogue(true), "email:product_news", false), ELITMUS), "email:product_news");
    expect(off.offer).toEqual({ choice: "give", label: "Turn it on" });
    expect(off.binding).toBe(false);
  });

  it("says when an item was never asked", () => {
    const lines = consentLines(catalogue(false, null), INVITED);
    expect(lineFor(lines, "email:product_news").answer).toBe("Not asked");
    const needed = lineFor(lines, "process:gender_and_seeking");
    expect(needed.offer).toEqual({ choice: "give", label: "Give it" });
    expect(needed.consequence).toBe("Your profile cannot be live without it. Give it, then resume your profile.");
    expect(lineFor(lines, "declare:single").offer).toEqual({ choice: "give", label: "Sign it" });
  });

  it("names the consents a paused profile is waiting for, and only those", () => {
    let consents = withAnswer(catalogue(true), "declare:single", false);
    consents = withAnswer(consents, "email:product_news", false);
    const missing = missingForResume(consentLines(consents, ELITMUS));
    expect(missing).toEqual([CONSENT_ITEMS.find((item) => item.id === "declare:single")?.label]);
  });

  it("writes every sentence of its own in the house style", () => {
    const states = [catalogue(true), catalogue(false), catalogue(false, null)];
    for (const consents of states) {
      for (const facts of [ELITMUS, INVITED, { ...ELITMUS, collegeKnown: false }]) {
        for (const line of consentLines(consents, facts)) {
          expectHouseStyle(line.answer);
          if (line.consequence) expectHouseStyle(line.consequence);
          if (line.offer) expectHouseStyle(line.offer.label);
        }
      }
    }
    for (const paused of [true, false]) {
      expectHouseStyle(afterWithdrawing(paused));
      expectHouseStyle(afterGiving(paused));
    }
  });
});

describe("who may give or withdraw a consent", () => {
  it("treats the import items as concerning only members verified with eLitmus", () => {
    expect(consentApplies("import:name", "elitmus")).toBe(true);
    expect(consentApplies("import:name", "invited")).toBe(false);
    expect(consentApplies("declare:single", "invited")).toBe(true);
  });

  it("lets the college be given only when one was brought across", () => {
    expect(canGiveConsent("import:college", { verification: "elitmus", collegeKnown: true })).toBe(true);
    expect(canGiveConsent("import:college", { verification: "elitmus", collegeKnown: false })).toBe(false);
    expect(canGiveConsent("import:degree", { verification: "invited", collegeKnown: false })).toBe(false);
    expect(canGiveConsent("email:product_news", { verification: "invited", collegeKnown: false })).toBe(true);
  });

  it("says after a withdrawal whether the profile was paused by it", () => {
    expect(afterWithdrawing(true)).toBe("Withdrawn. Your profile is paused until you give it again and resume.");
    expect(afterWithdrawing(false)).toBe("Withdrawn.");
    expect(afterGiving(true)).toBe("Given. Your profile is still paused: resume it when you are ready.");
  });
});

describe("what pausing does", () => {
  it("tells someone who asks that the question's clocks keep running", () => {
    const effects = pauseEffects({ canAsk: true, canAnswer: false }).join(" ");
    expect(effects).toContain(`${QUESTION_OPEN_DAYS} days after you posted it`);
    expect(effects).toContain(`after ${UNREAD_RETURN_DAYS} days`);
    expect(effects).toContain(`${RESPONSE_WINDOW_HOURS} hours after you made it`);
    expect(effects).not.toContain("cannot answer");
  });

  it("warns someone who answers that a waiting introduction still ends and costs a week of answering", () => {
    const effects = pauseEffects({ canAsk: false, canAnswer: true }).join(" ");
    expect(effects).toContain("You are offered no questions and cannot answer.");
    expect(effects).toContain(`stops you answering for ${NO_RESPONSE_LOCKOUT_DAYS} days`);
    expect(effects).toContain("Say yes or step back before you pause.");
    expect(effects).not.toContain("posted it");
  });

  it("gives someone who does both every effect, starting and ending with the ones everybody shares", () => {
    const both = pauseEffects({ canAsk: true, canAnswer: true });
    expect(both).toHaveLength(6);
    expect(both[0]).toBe("Nobody can open your profile, and you cannot open anyone else's.");
    expect(both.at(-1)).toBe("Open conversations stay open, but no message can be sent either way until you resume.");
    both.forEach(expectHouseStyle);
  });
});

describe("payments", () => {
  function order(input: Partial<OrderLine> = {}): OrderLine {
    return {
      id: ORDER_ID,
      amountInr: INTRODUCTION_FEE_INR,
      status: "paid",
      createdAt: NOW,
      refundedAt: null,
      refundReason: null,
      introductionId: null,
      ...input,
    };
  }

  it("states the one charge and every way it comes back, as the terms list them, from the rules", () => {
    const rule = feeRule();
    expect(rule).toContain(`Rs ${INTRODUCTION_FEE_INR}`);
    // The five cases in the terms: silence, ending without writing, ending soon, leaving or removal, and a report
    // that is upheld or is still waiting for review when the other person deletes their account.
    expect(rule).toContain(`writes nothing for ${REFUND_IF_SILENT_DAYS} days after your yes`);
    expect(rule).toContain("ends the introduction without writing");
    expect(rule).toContain(`within ${REFUND_IF_WITHDRAWN_HOURS} hours of your yes`);
    expect(rule).toContain("deletes their account or is removed while you are talking");
    expect(rule).toContain(
      "your report about them in that introduction is upheld or is still waiting for review when they delete their account.",
    );
    expectHouseStyle(rule);
  });

  it("says where the member stands: the free first introduction, then the waiver", () => {
    expect(feeStanding({ basis: "first_free" })).toMatch(/^Your first introduction will be free\./);
    const waiver = feeStanding({ basis: "paid", amountInr: INTRODUCTION_FEE_INR, waiverAvailable: true });
    expect(waiver).toContain(`a yes costs Rs ${INTRODUCTION_FEE_INR}`);
    expect(waiver).toContain(`A waiver is available: you can use it on a yes and pay nothing, once in any ${WAIVER_YEAR_DAYS} days`);
    const used = feeStanding({ basis: "paid", amountInr: INTRODUCTION_FEE_INR, waiverAvailable: false });
    expect(used).toContain(`You have used your waiver in the last ${WAIVER_YEAR_DAYS} days.`);
    [waiver, used, feeStanding({ basis: "first_free" })].forEach(expectHouseStyle);
  });

  it("shows a payment that was not returned", () => {
    expect(paymentRow(order())).toEqual({
      key: ORDER_ID,
      amount: `Rs ${INTRODUCTION_FEE_INR}`,
      paid: "Paid on 20 Nov 2026.",
      returned: false,
      outcome: "Not returned.",
    });
  });

  it("shows a returned payment with when and the server's reason, as it is", () => {
    const reason = `No reply came within ${REFUND_IF_SILENT_DAYS} days of your yes.`;
    const row = paymentRow(
      order({ status: "refunded", refundedAt: new Date("2026-11-27T12:00:00Z"), refundReason: reason }),
    );
    expect(row.returned).toBe(true);
    expect(row.outcome).toBe(`Returned on 27 Nov 2026. ${reason}`);
  });

  it("adds the payments up, and says so when there are none", () => {
    expect(paymentsSummary([])).toBe("You have paid nothing.");
    expect(paymentsSummary([order()])).toBe(`In all, Rs ${INTRODUCTION_FEE_INR} paid.`);
    expect(paymentsSummary([order(), order({ status: "refunded" })])).toBe(
      `In all, Rs ${INTRODUCTION_FEE_INR * 2} paid and Rs ${INTRODUCTION_FEE_INR} returned.`,
    );
  });
});

describe("the avoid list", () => {
  it("reads addresses one to a line, or separated by commas or spaces", () => {
    expect(parseAddresses("ex@example.com\n  cousin@example.org, boss@example.net ")).toEqual({
      ok: true,
      addresses: ["ex@example.com", "cousin@example.org", "boss@example.net"],
    });
  });

  it("refuses anything that is not an address, naming it, so a slip is not stored for good", () => {
    expect(parseAddresses("ex@example.com\nmy manager")).toEqual({
      ok: false,
      message: "This is not an email address: my. Please put one address on each line.",
    });
  });

  it("asks for an address when the box is empty", () => {
    expect(parseAddresses("  \n ")).toEqual({ ok: false, message: "Type at least one email address." });
  });

  it("counts addresses in words", () => {
    expect(addressCount(1)).toBe("1 address");
    expect(addressCount(0)).toBe("0 addresses");
    expect(addressCount(3)).toBe("3 addresses");
  });

  it("says before anything is pressed until when the list cannot be cleared, and why", () => {
    // Seven days after NOW, in India's time.
    const until = new Date("2026-11-27T12:00:00Z");
    const why =
      "Your list cannot be cleared until Fri 27 Nov, 5:30 pm. Until then it keeps your question from the people you " +
      "had listed when you posted it, and clearing it would show the question to them.";
    expect(clearingWaits(until, true)).toBe(`${why} If you close the question first, you can clear the list straight away.`);
    // A question with all its answers cannot be closed from its page, so closing is not offered.
    expect(clearingWaits(until, false)).toBe(why);
    expectHouseStyle(clearingWaits(until, true));
  });

  it("states the rule for each side before the list is cleared, both to someone who does both", () => {
    // Closing is offered only while the question is still taking answers (the question page), so the rule says so.
    const asks = `If the list holds any address when you post a question, it cannot be cleared for ${QUESTION_OPEN_DAYS} days unless you close the question while it is still taking answers`;
    const answers = "Clearing it stops the questions open at that moment from being shown to you";
    expect(clearingRules({ canAsk: true, canAnswer: false })).toEqual([expect.stringContaining(asks)]);
    expect(clearingRules({ canAsk: false, canAnswer: true })).toEqual([expect.stringContaining(answers)]);
    const both = clearingRules({ canAsk: true, canAnswer: true });
    expect(both).toEqual([expect.stringContaining(asks), expect.stringContaining(answers)]);
    both.forEach(expectHouseStyle);
  });

  it("states the same two rules as the avoid-list section of the privacy page", () => {
    const section = PRIVACY_DOC.sections.find((candidate) => candidate.heading === "The avoid list");
    const text = section?.paragraphs.join(" ") ?? "";
    expect(text).toContain(
      `holds any address when you post a question, it cannot be cleared for ${QUESTION_OPEN_DAYS} days unless you close the question while it is still taking answers`,
    );
    expect(text).toContain("clearing your list stops the questions open at that moment from being shown to you");
    expect(text).toContain("An address counts for the questions posted after you add it, never for one already open");
  });

  it("tells someone who answers, after clearing, what happens to the questions open now", () => {
    expect(afterClearing(false)).toBe("Cleared. Your avoid list is empty.");
    expect(afterClearing(true)).toBe(
      "Cleared. Your avoid list is empty. Questions that were already open are no longer shown to you; new ones are, as usual.",
    );
    expectHouseStyle(afterClearing(true));
  });
});

describe("privacy choices", () => {
  it("says a change applies to questions posted from now on", () => {
    expect(privacySaved(false, false)).toBe("Saved. It applies to questions posted from now on.");
  });

  it("says when the college tick has nothing to compare, in the words of the consent line, true also after a withdrawal", () => {
    // A member who withdrew the college did bring one across, and none can be added later, so neither "did not" nor "yet".
    expect(privacySaved(true, false)).toBe(
      "Saved. It applies to questions posted from now on. No college is held for you, so the college tick has nothing to compare.",
    );
    expect(privacySaved(true, false)).not.toMatch(/did not bring|\byet\b/);
    expect(privacySaved(true, true)).toBe("Saved. It applies to questions posted from now on.");
    expectHouseStyle(privacySaved(true, false));
  });
});

describe("deleting an account", () => {
  it("is confirmed by the typed sentence, whatever its capitals and spacing", () => {
    expect(confirmsDeletion(DELETE_PHRASE)).toBe(true);
    expect(confirmsDeletion("  Delete   my ACCOUNT ")).toBe(true);
  });

  it("is not confirmed by anything else", () => {
    expect(confirmsDeletion("")).toBe(false);
    expect(confirmsDeletion("delete")).toBe(false);
    expect(confirmsDeletion("delete my account now")).toBe(false);
    expect(confirmsDeletion("delete my acount")).toBe(false);
  });

  it("says what is erased and what stays, with a reason for everything that stays", () => {
    expect(ERASED.join(" ")).toContain("conversations, for both people");
    for (const item of STAYS) {
      expect(item.why.length).toBeGreaterThan(0);
      expectHouseStyle(item.what);
      expectHouseStyle(item.why);
    }
    ERASED.forEach(expectHouseStyle);
  });

  it("describes the event log as what it is, a record, and not as the source of any published number", () => {
    // The Board, the Readout and the Books count from the product's own tables (questions, answers, introductions, orders and the like), never from the log.
    const log = STAYS.find((item) => item.what.includes("event log"));
    expect(log?.what).toContain("with the link to you cleared");
    expect(log?.what).toContain("never the words of a question, answer or message");
    expect(`${log?.what} ${log?.why}`).not.toMatch(/numbers|counted|published/);
  });

  it("names the record that stops a ban being undone by joining again", () => {
    const rejoin = STAYS.find((item) => item.what.includes("eLitmus record"));
    expect(rejoin?.what).toContain("whether you were suspended");
    expect(rejoin?.why).toContain("must not undo a ban or a block");
  });

  it("ends on the front page with a flag that says only that an account was deleted", () => {
    const landing = new URL(AFTER_DELETION, "https://example.test");
    expect(landing.pathname).toBe("/");
    expect([...landing.searchParams]).toEqual([[DELETED_FLAG.name, DELETED_FLAG.value]]);
  });
});

describe("dates on these pages", () => {
  it("are written in India's time", () => {
    expect(dateLabel(NOW)).toBe("20 Nov 2026");
    expect(momentLabel(NOW)).toBe("Fri 20 Nov, 5:30 pm");
    // 8 pm in London is already the next morning in Bengaluru.
    const lateEvening = new Date("2026-11-20T20:00:00Z");
    expect(dateLabel(lateEvening)).toBe("21 Nov 2026");
    expect(momentLabel(lateEvening)).toBe("Sat 21 Nov, 1:30 am");
    expect(isoDay(lateEvening)).toBe("2026-11-21");
  });
});
