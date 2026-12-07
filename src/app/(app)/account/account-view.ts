import { z } from "zod";

import type { Verification } from "@/config/options";
import {
  INTRODUCTION_FEE_INR,
  NO_RESPONSE_LOCKOUT_DAYS,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  RESPONSE_WINDOW_HOURS,
  UNREAD_RETURN_DAYS,
  WAIVER_YEAR_DAYS,
  WAIVERS_PER_YEAR,
} from "@/config/rules";
import type { ConsentItemId, CurrentConsent } from "@/server/consents";
import type { Fee, OrderLine } from "@/server/payments";

import { dateLabel, momentLabel } from "./dates";

/**
 * The words of the account page, worked out from what the server returns.
 * Kept apart from the page so that they can be tested.
 */

// ----------------------------------------------------------------- consents

/** Fields brought across from an eLitmus record when verifying. */
function isImport(item: string): boolean {
  return item.startsWith("import:");
}

/**
 * Whether a consent concerns this member at all. Someone verified by
 * invitation brought nothing across from an eLitmus record, so the import
 * items are not theirs to give or withdraw.
 */
export function consentApplies(item: string, verification: Verification): boolean {
  return verification === "elitmus" || !isImport(item);
}

/**
 * Whether the member can say yes to an item from the account page.
 *
 * A field is brought across from an eLitmus record only while verifying, so
 * a yes given later to a field that never came across would put a consent
 * in the ledger with nothing behind it. The one field that can be missing is
 * the college, which is optional.
 */
export function canGiveConsent(item: string, facts: { verification: Verification; collegeKnown: boolean }): boolean {
  if (!consentApplies(item, facts.verification)) return false;
  if (item === "import:college") return facts.collegeKnown;
  return true;
}

export type ConsentFacts = {
  verification: Verification;
  collegeKnown: boolean;
  /** The items this member's profile depends on, as the server lists them (`requiredItemsFor`). */
  required: readonly string[];
};

export type ConsentOffer = { choice: "withdraw" | "give"; label: string };

export type ConsentLine = {
  item: ConsentItemId;
  label: string;
  explanation: string;
  granted: boolean;
  /** "Yes, since 3 Dec 2026", "No, since 3 Dec 2026" or "Not asked". */
  answer: string;
  /** This member's profile cannot be live without it. */
  binding: boolean;
  /** What changing the answer does, when that needs saying. */
  consequence: string | null;
  offer: ConsentOffer | null;
  /** Withdrawing takes one more tap, because it pauses the profile or cannot be undone. */
  confirmFirst: boolean;
};

const PAUSES_PROFILE =
  "Your profile cannot be live without it: withdrawing it pauses your profile at once, until you give it again and resume.";

function answerWords(consent: Pick<CurrentConsent, "granted" | "at">): string {
  if (consent.at === null) return consent.granted ? "Yes" : "Not asked";
  return `${consent.granted ? "Yes" : "No"}, since ${dateLabel(consent.at)}`;
}

function consequenceOf(
  consent: CurrentConsent,
  binding: boolean,
  giveable: boolean,
  offer: ConsentOffer | null,
): string | null {
  if (binding) {
    if (consent.granted) return PAUSES_PROFILE;
    // Named as the button names it ("Give it again", "Sign it again"), so the sentence points at the button.
    return offer
      ? `Your profile cannot be live without it. ${offer.label}, then resume your profile.`
      : "Your profile cannot be live without it.";
  }
  if (consent.item === "import:college") {
    // Said the same way whether no college ever came across or one was removed when this was withdrawn.
    if (!giveable) return "No college is held for you. A college can be brought across only while verifying.";
    // Removing the college is a change of those choices, recorded like any other (withdrawConsent), so it too
    // applies only from now on. Those records hold the college as a keyed hash, so the line says that much stays.
    return consent.granted
      ? "Withdrawing it removes your college: it can no longer appear on your profile, and the tick that keeps you apart from people from your college is cleared. As with the choices above, questions already open stay as they were: to judge them as before, only a scrambled form of the college (a hash) stays, in the dated record of each such change. A college can be brought across only while verifying, so it cannot be given again afterwards."
      : null;
  }
  if (consent.item === "email:product_news") {
    return consent.granted
      ? "Turning it off stops news about the product. Notices about your own questions, answers and introductions carry on."
      : "Notices about your own questions, answers and introductions come either way.";
  }
  return null;
}

function offerFor(consent: CurrentConsent, giveable: boolean): ConsentOffer | null {
  const news = consent.item === "email:product_news";
  if (consent.granted) return { choice: "withdraw", label: news ? "Turn it off" : "Withdraw" };
  if (!giveable) return null;
  if (news) return { choice: "give", label: "Turn it on" };
  if (consent.item === "declare:single") return { choice: "give", label: consent.at === null ? "Sign it" : "Sign it again" };
  return { choice: "give", label: consent.at === null ? "Give it" : "Give it again" };
}

/** Every consent that concerns this member, with its current answer and what can be done about it. */
export function consentLines(consents: readonly CurrentConsent[], facts: ConsentFacts): ConsentLine[] {
  return consents
    .filter((consent) => consentApplies(consent.item, facts.verification))
    .map((consent) => {
      const binding = facts.required.includes(consent.item);
      const giveable = canGiveConsent(consent.item, facts);
      const offer = offerFor(consent, giveable);
      return {
        item: consent.item,
        label: consent.label,
        explanation: consent.explanation,
        granted: consent.granted,
        answer: answerWords(consent),
        binding,
        consequence: consequenceOf(consent, binding, giveable, offer),
        offer,
        // Withdrawing a binding consent pauses the profile, and a withdrawn college can never be given again.
        confirmFirst: offer?.choice === "withdraw" && (binding || consent.item === "import:college"),
      };
    });
}

/** The consents a paused profile is waiting for, so the page can say what to give before resuming. */
export function missingForResume(lines: readonly ConsentLine[]): string[] {
  return lines.filter((line) => line.binding && !line.granted).map((line) => line.label);
}

/** The sentence after a consent was withdrawn. */
export function afterWithdrawing(paused: boolean): string {
  return paused ? "Withdrawn. Your profile is paused until you give it again and resume." : "Withdrawn.";
}

/** The sentence after a consent was given, which never resumes a paused profile by itself. */
export function afterGiving(paused: boolean): string {
  return paused ? "Given. Your profile is still paused: resume it when you are ready." : "Given.";
}

// --------------------------------------------------------- pausing and resuming

/**
 * What pausing does, said before the member pauses. The clocks that run on
 * other people keep running, so the page says so rather than letting a
 * pause cost someone a week of answering.
 */
export function pauseEffects(roles: { canAsk: boolean; canAnswer: boolean }): string[] {
  const effects = ["Nobody can open your profile, and you cannot open anyone else's."];
  if (roles.canAsk) {
    effects.push(
      `Your open question reaches nobody new, but its days keep counting: it stops taking answers ${QUESTION_OPEN_DAYS} days after you posted it, and answers you have not decided on go back to their writers after ${UNREAD_RETURN_DAYS} days.`,
      `An introduction you made that is still waiting for a yes cannot be accepted while you are paused, and it still ends ${RESPONSE_WINDOW_HOURS} hours after you made it.`,
    );
  }
  if (roles.canAnswer) {
    effects.push(
      "You are offered no questions and cannot answer.",
      `An introduction waiting for your response cannot be accepted while you are paused, and it still ends after ${RESPONSE_WINDOW_HOURS} hours, which stops you answering for ${NO_RESPONSE_LOCKOUT_DAYS} days. Say yes or step back before you pause.`,
    );
  }
  effects.push("Open conversations stay open, but no message can be sent either way until you resume.");
  return effects;
}

// ----------------------------------------------------------------- payments

/** "once", "twice", "3 times", so a sentence still reads if a rule's number changes. */
function howOften(times: number): string {
  if (times === 1) return "once";
  if (times === 2) return "twice";
  return `${times} times`;
}

/** The one charge in the product and every case in which it comes back, as the terms list them. */
export function feeRule(): string {
  return (
    `The one charge is Rs ${INTRODUCTION_FEE_INR}, when you say yes to an introduction. It comes back by itself ` +
    `if the other person writes nothing for ${REFUND_IF_SILENT_DAYS} days after your yes, ends the introduction ` +
    `without writing or within ${REFUND_IF_WITHDRAWN_HOURS} hours of your yes, deletes their account or is removed ` +
    "while you are talking, or if your report about them in that introduction is upheld."
  );
}

/** Where this member stands: the free first introduction first, then the waiver. */
export function feeStanding(fee: Fee): string {
  const waiver = `${howOften(WAIVERS_PER_YEAR)} in any ${WAIVER_YEAR_DAYS} days`;
  if (fee.basis === "first_free") {
    return `Your first introduction will be free. After that, a waiver lets you say yes without paying, ${waiver}, no questions asked.`;
  }
  const costs = `Your free first introduction has been used, so a yes costs Rs ${fee.amountInr}.`;
  if (fee.waiverAvailable) {
    return `${costs} A waiver is available: you can use it on a yes and pay nothing, ${waiver}, no questions asked.`;
  }
  return `${costs} You have used your ${WAIVERS_PER_YEAR === 1 ? "waiver" : "waivers"} in the last ${WAIVER_YEAR_DAYS} days.`;
}

export type PaymentRow = { key: string; amount: string; paid: string; outcome: string; returned: boolean };

/** One payment: what was paid and when, and whether it came back and why. */
export function paymentRow(order: OrderLine): PaymentRow {
  const amount = `Rs ${order.amountInr}`;
  const paid = `Paid on ${dateLabel(order.createdAt)}.`;
  if (order.status !== "refunded") return { key: order.id, amount, paid, returned: false, outcome: "Not returned." };
  const when = order.refundedAt ? ` on ${dateLabel(order.refundedAt)}` : "";
  const why = order.refundReason ? ` ${order.refundReason}` : "";
  return { key: order.id, amount, paid, returned: true, outcome: `Returned${when}.${why}` };
}

/** One line over the list: how much in all, and how much of it came back. */
export function paymentsSummary(orders: readonly Pick<OrderLine, "amountInr" | "status">[]): string {
  if (orders.length === 0) return "You have paid nothing.";
  const paid = orders.reduce((total, order) => total + order.amountInr, 0);
  const returned = orders
    .filter((order) => order.status === "refunded")
    .reduce((total, order) => total + order.amountInr, 0);
  return returned > 0 ? `In all, Rs ${paid} paid and Rs ${returned} returned.` : `In all, Rs ${paid} paid.`;
}

// --------------------------------------------------------------- avoid list

export type Addresses = { ok: true; addresses: string[] } | { ok: false; message: string };

/**
 * Email addresses typed for the avoid list, one to a line (commas and spaces
 * work too). Each is checked here, because a slip would otherwise be stored
 * as a hash that can never match anyone and can never be shown back.
 */
export function parseAddresses(text: string): Addresses {
  const addresses = text.split(/[\s,;]+/).filter(Boolean);
  if (addresses.length === 0) return { ok: false, message: "Type at least one email address." };
  const wrong = addresses.find((address) => !z.email().safeParse(address).success);
  if (wrong !== undefined) {
    return { ok: false, message: `This is not an email address: ${wrong}. Please put one address on each line.` };
  }
  return { ok: true, addresses };
}

/** "1 address", "3 addresses". */
export function addressCount(count: number): string {
  return `${count} ${count === 1 ? "address" : "addresses"}`;
}

/**
 * Said in place of the button while the list guards an open question of the
 * member's own (questionTheListGuards): until when it cannot be cleared, and
 * why. Closing the question is mentioned only while the question page offers
 * it, which is while the question is still taking answers.
 */
export function clearingWaits(until: Date, closable: boolean): string {
  const why =
    `Your list cannot be cleared until ${momentLabel(until)}. Until then it keeps your question from the people ` +
    "you had listed when you posted it, and clearing it would show the question to them.";
  return closable ? `${why} If you close the question first, you can clear the list straight away.` : why;
}

/**
 * What clearing does, said before the member clears: one rule for the
 * questions they ask and one for the questions they answer (a member who does
 * both is told both). Each exists so that clearing can never show anyone who
 * asked a question that is already open. Closing early is named with the
 * condition the question page offers it under (see clearingWaits), so that a
 * question with all its answers is not promised a way out it does not have.
 */
export function clearingRules(roles: { canAsk: boolean; canAnswer: boolean }): string[] {
  const rules: string[] = [];
  if (roles.canAsk) {
    rules.push(
      `If the list holds any address when you post a question, it cannot be cleared for ${QUESTION_OPEN_DAYS} days ` +
        "unless you close the question while it is still taking answers: until then it keeps that question from " +
        "those people, and clearing it would show the question to them.",
    );
  }
  if (roles.canAnswer) {
    rules.push(
      "Clearing it stops the questions open at that moment from being shown to you, so that clearing cannot be used " +
        "to find out who asked one. Questions posted afterwards are shown as usual.",
    );
  }
  return rules;
}

/** The sentence after the list was cleared. Someone who answers is told what happens to the questions open now. */
export function afterClearing(canAnswer: boolean): string {
  const cleared = "Cleared. Your avoid list is empty.";
  return canAnswer
    ? `${cleared} Questions that were already open are no longer shown to you; new ones are, as usual.`
    : cleared;
}

// ---------------------------------------------------------- privacy choices

/**
 * The sentence after the privacy choices are saved. A change applies only to
 * questions posted afterwards, so that ticking and unticking can never be
 * used to find out who asked a question that is already open.
 *
 * Without a college the college tick compares nothing. That is said in the
 * consent line's words, because the member may have brought one across and
 * withdrawn it, and a college can never be added later.
 */
export function privacySaved(hideFromCollege: boolean, collegeKnown: boolean): string {
  const saved = "Saved. It applies to questions posted from now on.";
  if (hideFromCollege && !collegeKnown) {
    return `${saved} No college is held for you, so the college tick has nothing to compare.`;
  }
  return saved;
}

// ----------------------------------------------------------------- deletion

/** What deleting an account removes, at once and for good. */
export const ERASED: readonly string[] = [
  "Your account, your profile and photo, and every signed-in session.",
  "Your questions, with the answers people wrote to them.",
  "Your answers to other people's questions.",
  "Your introductions and their conversations, for both people in each.",
  "Your consents, blocks, avoid list and notices, and the record of whose profiles you opened and who opened yours.",
];

/** What survives deletion, stripped of who it was about, and why each thing must. */
export const STAYS: readonly { what: string; why: string }[] = [
  {
    what: "Payment records: the amount, the date and whether it was returned, with the link to you cleared.",
    why: "Accounts of money have to add up.",
  },
  {
    what: "A report someone made about you. Your account is replaced by a scrambled reference, and what they wrote stays.",
    why: "Deleting an account must not be a way to escape a review.",
  },
  {
    what: "A report you made, without your name on it.",
    why: "The person you reported should still be reviewed.",
  },
  {
    what: "Lines in the event log, with the link to you cleared. Each notes something that happened and when, such as an answer being written, never the words of a question, answer or message.",
    why: "It is the record of how the service has been used, and that record should not change because someone left.",
  },
  {
    what: "If you verified with an eLitmus record, a short note tied to that record: whether you were suspended, which blocks involved you, and whether your free first introduction and your waiver were used.",
    why: "Deleting an account and joining again must not undo a ban or a block, or give a second free introduction.",
  },
];
