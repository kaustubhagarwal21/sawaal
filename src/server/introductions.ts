import "server-only";

import { and, asc, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";

import type { FeeBasis, IntroductionStatus } from "@/config/options";
import {
  END_REASON_MAX_CHARS,
  KEEP_DAYS,
  MAX_INTRODUCTIONS_PER_QUESTION,
  NO_RESPONSE_LOCKOUT_DAYS,
  OPENING_LINE_MAX_CHARS,
  RESPONSE_WINDOW_HOURS,
} from "@/config/rules";
import type { Db } from "@/db";
import { answers, blocks, introductions, members, messages, questions, users } from "@/db/schema";
import { wasTakenBack } from "@/lib/answer-return";
import { isId } from "@/lib/ids";
import { findContactDetails, tidy } from "@/lib/text-checks";
import { addDays, addHours } from "@/lib/time";

import { keptApartOnQuestion } from "./apart";
import { findMember, isActive } from "./facts";
import { isLiveAt, lapseLocksOut, lockoutEndsFor, respondByFor, statusAt } from "./lapses";
import { notify, recordEvent } from "./notices";
import { chargeIntroductionFee, feeFor, type Fee, type PaymentSimulation } from "./payments";
import { firstNameOf } from "./profiles";
import { refundIntroductionFee, refundWhenAnswererEnds, refundWhenAskerEnds } from "./refunds";
import { fail, type Result } from "./result";
import { introductionNamesHer } from "./safety";
import { isBlockedEitherWay, profileAccess, wentBackUnread } from "./visibility";

/**
 * Introductions: the step at which two people stop being anonymous.
 *
 * She reads the answers to her question and introduces herself to the writer
 * of at most two. Until that moment he knows nothing about her. From it, he
 * can see a little of her and has a fixed time to say yes or step back. She
 * can take the introduction back whenever she likes.
 *
 * A note on notices. A notice stands in for an email, and an email cannot be
 * taken back when an introduction ends. So no notice below names the other
 * person or quotes anything they wrote: it says what happened and points to
 * the page that shows the rest for as long as the reader is allowed to see it.
 */

/** Used when she sends an introduction without writing anything of her own. */
export const DEFAULT_OPENING_LINE = "I liked your answer.";

/**
 * The one refusal for every reason two people cannot be in touch: a block in
 * either direction, an avoid list, or an account paused, suspended or hidden.
 * One sentence for all of them, so that a refusal never says which it was.
 */
export const CANNOT_MEET_MESSAGE = "An introduction to this person is not possible.";

/** The longest note either person may leave when ending an introduction; the value lives in the rules. */
export { END_REASON_MAX_CHARS };

/** The moment by which he must have said yes or stepped back. It lives with the rest of that clock, in lapses.ts. */
export { respondByFor };

async function findIntroduction(db: Db, introductionId: string) {
  // An id from a form that is not even shaped like one belongs to nobody.
  if (!isId(introductionId)) return null;
  const rows = await db.select().from(introductions).where(eq(introductions.id, introductionId)).limit(1);
  return rows[0] ?? null;
}

/**
 * The same, with the row held until the transaction ends, so that a yes, a
 * withdrawal or a close made at the same moment wait for this one and then
 * see what it wrote.
 */
async function holdIntroduction(tx: Db, introductionId: string) {
  if (!isId(introductionId)) return null;
  const rows = await tx.select().from(introductions).where(eq(introductions.id, introductionId)).for("update");
  return rows[0] ?? null;
}

/** A reason for ending is optional, but if given it must be short. */
function checkEndReason(raw: string): { ok: true; text: string | null } | { ok: false } {
  const text = tidy(raw);
  if (text.length > END_REASON_MAX_CHARS) return { ok: false };
  return { ok: true, text: text === "" ? null : text };
}

const END_REASON_TOO_LONG = `A reason can be at most ${END_REASON_MAX_CHARS} characters.`;

// ============================================================ she introduces

export type IntroduceError =
  | "not_yours"
  | "already_decided"
  | "taken_back"
  | "keep_expired"
  | "timed_out"
  | "not_allowed"
  | "blocked"
  | "bad_text"
  | "too_many";

type AnswerState = {
  decision: "introduce" | "keep" | "pass" | null;
  decidedAt: Date | null;
  slotReturnedAt: Date | null;
  createdAt: Date;
};

/**
 * Why this answer can no longer lead to an introduction, or null if it can:
 * undecided and not yet returned to its writer, or kept within `KEEP_DAYS`.
 *
 * "Returned" is judged as every other path judges it (`wentBackUnread`): an
 * answer left undecided for `UNREAD_RETURN_DAYS` has gone back, whether or
 * not the job that writes `slotReturnedAt` has run. He has already been told
 * it was not read in time, so it must not then bring him an introduction.
 *
 * Nor can an answer its writer took back: he stopped showing his profile
 * through it ("Stop showing my profile to this person"), kept or not.
 */
function whyAnswerCannotLead(answer: AnswerState, now: Date) {
  if (answer.decision === "introduce" || answer.decision === "pass") {
    return fail("already_decided", "You have already decided on this answer.");
  }
  if (wasTakenBack(answer)) {
    return fail("taken_back", "Its writer took this answer back, so it can no longer lead to an introduction.");
  }
  if (answer.decision === "keep" && (answer.decidedAt === null || addDays(answer.decidedAt, KEEP_DAYS) <= now)) {
    return fail(
      "keep_expired",
      `A kept answer can lead to an introduction for ${KEEP_DAYS} days, and that time has passed.`,
    );
  }
  if (wentBackUnread(answer, now)) {
    return fail(
      "timed_out",
      "This answer was not read in time and its writer has moved on, so it can no longer lead to an introduction.",
    );
  }
  return null;
}

/**
 * She introduces herself to the writer of one answer to her own question.
 * This is the only act in the product that makes an asker visible to anyone.
 *
 * Introducing herself is also her decision on the answer, so it does what any
 * first decision does: the answer is marked read and its writer is told it
 * was read, in the same words a keep or a pass would send.
 */
export async function introduce(
  db: Db,
  askerId: string,
  answerId: string,
  openingLine: string,
  now: Date,
): Promise<Result<{ introductionId: string }, IntroduceError>> {
  const notYours = fail("not_yours", "That answer was not written to a question of yours.");
  if (!isId(answerId)) return notYours;
  const found = await db
    .select({
      questionId: answers.questionId,
      answererId: answers.answererId,
      decision: answers.decision,
      decidedAt: answers.decidedAt,
      slotReturnedAt: answers.slotReturnedAt,
      createdAt: answers.createdAt,
      askerId: questions.askerId,
      questionText: questions.text,
    })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .where(eq(answers.id, answerId))
    .limit(1);
  const answer = found[0];
  if (!answer || answer.askerId !== askerId) return notYours;

  // Checked here to refuse early, and again below on the locked row.
  const cannotLead = whyAnswerCannotLead(answer, now);
  if (cannotLead) return cannotLead;

  // He will be asked to respond, and perhaps to pay, on the strength of who
  // she says she is. So she must be a checked member in good standing, and
  // her profile must be one that can actually be shown to him.
  const asker = await findMember(db, askerId);
  if (!isActive(asker) || asker.verification === "none" || asker.verifiedAt === null || asker.hiddenPendingReview) {
    return fail("not_allowed", "Only active, verified members can introduce themselves.");
  }

  // One answer for every reason these two cannot meet (a block in either
  // direction, an avoid list, or his account being paused or suspended), so
  // that the refusal cannot be used to find out which of them it was.
  const cannotMeet = fail("blocked", CANNOT_MEET_MESSAGE);
  const answerer = await findMember(db, answer.answererId);
  if (!isActive(answerer) || answerer.hiddenPendingReview) return cannotMeet;
  if (await isBlockedEitherWay(db, askerId, answer.answererId)) return cannotMeet;
  // The avoid list and the ticks, judged as at the question's posting like every other step (apart.ts).
  if (await keptApartOnQuestion(db, answer.questionId, askerId, answer.answererId)) return cannotMeet;

  const line = tidy(openingLine) || DEFAULT_OPENING_LINE;
  if (line.length > OPENING_LINE_MAX_CHARS) {
    return fail("bad_text", `An opening line can be at most ${OPENING_LINE_MAX_CHARS} characters.`);
  }
  // Contact details in the very first line would let the two skip the yes
  // (and everything that protects them both) altogether.
  if (findContactDetails(line).length > 0) {
    return fail(
      "bad_text",
      "An opening line cannot include a phone number, email, payment id or link. You can share those once you are talking.",
    );
  }

  const created = await db.transaction(async (tx) => {
    // Locking the question makes two introductions sent at the same instant
    // wait for each other, so the limit below cannot be slipped past.
    await tx.select({ id: questions.id }).from(questions).where(eq(questions.id, answer.questionId)).for("update");

    // The answer is held too, and looked at again: a pass in another tab, or
    // its slot going back to its writer, may have landed since it was read
    // above, and an introduction must not be made on top of either.
    const [held] = await tx
      .select({
        decision: answers.decision,
        decidedAt: answers.decidedAt,
        readAt: answers.readAt,
        slotReturnedAt: answers.slotReturnedAt,
        createdAt: answers.createdAt,
      })
      .from(answers)
      .where(eq(answers.id, answerId))
      .for("update");
    if (!held) return notYours;
    const changed = whyAnswerCannotLead(held, now);
    if (changed) return changed;
    // A block made since the checks above still wins.
    if (await isBlockedEitherWay(tx, askerId, answer.answererId)) return cannotMeet;

    const existing = await tx
      .select({ answerId: introductions.answerId })
      .from(introductions)
      .where(eq(introductions.questionId, answer.questionId));
    if (existing.some((row) => row.answerId === answerId)) {
      return fail("already_decided", "You have already introduced yourself to the writer of this answer.");
    }
    if (existing.length >= MAX_INTRODUCTIONS_PER_QUESTION) {
      return fail(
        "too_many",
        `One question can lead to at most ${MAX_INTRODUCTIONS_PER_QUESTION} introductions, and this one already has.`,
      );
    }

    const [introduction] = await tx
      .insert(introductions)
      .values({
        answerId,
        questionId: answer.questionId,
        askerId,
        answererId: answer.answererId,
        openingLine: line,
        status: "offered",
        createdAt: now,
      })
      .returning({ id: introductions.id });

    await tx
      .update(answers)
      .set({ decision: "introduce", decidedAt: now, readAt: held.readAt ?? now })
      .where(eq(answers.id, answerId));

    // Her opening line is the first message of the conversation, so that he
    // reads it in the same place he will reply.
    await tx.insert(messages).values({ introductionId: introduction.id, senderId: askerId, body: line, createdAt: now });

    return { ok: true as const, introductionId: introduction.id, firstRead: held.readAt === null };
  });
  if (!created.ok) return created;

  if (created.firstRead) {
    // The same notice, word for word, that a first keep or pass sends
    // (answers.ts), so that "read" means one thing on his side.
    await notify(db, {
      toUserId: answer.answererId,
      subject: "Your answer was read",
      body:
        `Your answer to "${answer.questionText}" has been read. ` +
        "That is all this notice says about it: what a reader decides is never shown. " +
        "If they introduce themselves you will hear from us at once.",
      link: `/answer/${answer.questionId}`,
      now,
    });
    await recordEvent(db, { type: "answer_read", userId: askerId, meta: { answerId, questionId: answer.questionId }, now });
  }
  await notify(db, {
    toUserId: answer.answererId,
    subject: "Someone has introduced themselves to you",
    body: `Someone who read your answer would like to meet you. You can now see a little of their profile. You have ${RESPONSE_WINDOW_HOURS} hours to say yes or step back.`,
    link: "/introductions",
    now,
  });
  await recordEvent(db, {
    type: "introduced",
    userId: askerId,
    meta: { introductionId: created.introductionId, questionId: answer.questionId, answerId },
    now,
  });
  return { ok: true, introductionId: created.introductionId };
}

// ================================================================ he responds

export type RespondYesError = "not_yours" | "not_waiting" | "too_late" | "price_changed" | "payment_failed";

/** What a yes costs him, given the price as it stands and whether he asked to use his waiver. */
function basisOfYes(fee: Fee, useWaiver: boolean): FeeBasis {
  if (fee.basis === "first_free") return "first_free";
  return useWaiver && fee.waiverAvailable ? "waiver" : "paid";
}

/**
 * What he agreed to: the price the page showed him ("first_free" or "paid"),
 * and, beside a price, whether he ticked his waiver. Null for anything else.
 */
function agreedBasisOfYes(shown: string, useWaiver: boolean): FeeBasis | null {
  if (shown === "first_free") return "first_free";
  if (shown === "paid") return useWaiver ? "waiver" : "paid";
  return null;
}

/** The sentence that tells him the real price when it is not the one he saw. It follows `basisOfYes` case by case. */
function priceChangedMessage(fee: Fee, useWaiver: boolean): string {
  let real: string;
  if (fee.basis === "first_free") real = "Saying yes is now free, because this is your first introduction.";
  else if (useWaiver && fee.waiverAvailable) real = "Saying yes now uses your free introduction for this year.";
  else if (useWaiver) {
    real = `Your free introduction for this year has already been used, so saying yes costs Rs ${fee.amountInr}.`;
  } else real = `Saying yes now costs Rs ${fee.amountInr}.`;
  return `The price has changed since this page was shown. ${real} Nothing has been charged: look again, and say yes if you still want to.`;
}

/**
 * He says yes. This is the one moment in the product at which money can be
 * due, and the conversation opens only if whatever is due has been settled.
 *
 * `agreedBasis` is the price the page showed him ("first_free" or "paid").
 * If the price has changed since (another introduction of his opened, or his
 * waiver was used, in another tab), nothing happens and he is told the real
 * price: he is never charged more, or differently, than what he agreed to.
 * Callers that show no price, such as the demo's personas, leave it out.
 */
export async function respondYes(
  db: Db,
  answererId: string,
  introductionId: string,
  options: { useWaiver: boolean; simulatePayment: PaymentSimulation; agreedBasis?: string },
  now: Date,
): Promise<Result<{ feeBasis: FeeBasis; amountPaidInr: number }, RespondYesError>> {
  const outcome = await db.transaction(async (tx) => {
    // The row is locked so that two taps on "yes" cannot both pay, and so
    // that his yes and her withdrawal cannot both go through at once.
    const introduction = await holdIntroduction(tx, introductionId);
    if (!introduction || introduction.answererId !== answererId) {
      return fail("not_yours", "That introduction was not made to you.");
    }
    if (introduction.status !== "offered") {
      return fail("not_waiting", "This introduction is no longer waiting for your response.");
    }
    if (now > respondByFor(introduction.createdAt)) {
      return fail("too_late", `The ${RESPONSE_WINDOW_HOURS} hours to respond to this introduction have passed.`);
    }
    // If he can no longer see her at all (a block, or an account taken down
    // since she wrote), he must not be able to pay for a conversation that
    // cannot happen.
    if ((await profileAccess(tx, answererId, introduction.askerId, now)) === "none") {
      return fail("not_waiting", "This introduction is no longer available.");
    }

    // His own row is held before the price is worked out. Two yeses sent at
    // once to two different introductions then go one after the other, and
    // the second sees what the first wrote: they cannot both be his free
    // first introduction, or both use his one waiver of the year.
    await tx.select({ userId: members.userId }).from(members).where(eq(members.userId, answererId)).for("update");
    const fee = await feeFor(tx, answererId, now);
    const feeBasis = basisOfYes(fee, options.useWaiver);
    if (options.agreedBasis !== undefined && agreedBasisOfYes(options.agreedBasis, options.useWaiver) !== feeBasis) {
      return fail("price_changed", priceChangedMessage(fee, options.useWaiver));
    }

    let amountPaidInr = 0;
    if (fee.basis === "paid" && feeBasis === "paid") {
      const charge = await chargeIntroductionFee(tx, answererId, introductionId, options.simulatePayment, now);
      // "Already paid" means the fee for this very introduction was taken a
      // moment ago, so there is nothing more to collect.
      if (!charge.ok && charge.error !== "already_paid") return fail("payment_failed", charge.message);
      amountPaidInr = fee.amountInr;
    }

    await tx
      .update(introductions)
      .set({ status: "open", respondedAt: now, feeBasis })
      .where(eq(introductions.id, introductionId));
    return { ok: true as const, feeBasis, amountPaidInr, askerId: introduction.askerId };
  });
  if (!outcome.ok) return outcome;

  await notify(db, {
    toUserId: outcome.askerId,
    subject: "Your introduction was accepted",
    body: "The person you introduced yourself to has said yes. The two of you can now talk.",
    link: `/chat/${introductionId}`,
    now,
  });
  await recordEvent(db, {
    type: "said_yes",
    userId: answererId,
    meta: { introductionId, feeBasis: outcome.feeBasis },
    now,
  });
  return { ok: true, feeBasis: outcome.feeBasis, amountPaidInr: outcome.amountPaidInr };
}

export type StepBackError = "not_yours" | "not_waiting" | "too_late";

/**
 * He steps back. There is no penalty of any kind: an honest no within the
 * time is better for her than silence, and punishing it would teach people
 * to stay silent.
 */
export async function stepBack(
  db: Db,
  answererId: string,
  introductionId: string,
  now: Date,
): Promise<Result<object, StepBackError>> {
  const introduction = await findIntroduction(db, introductionId);
  if (!introduction || introduction.answererId !== answererId) {
    return fail("not_yours", "That introduction was not made to you.");
  }
  const noLongerWaiting = fail("not_waiting", "This introduction is no longer waiting for your response.");
  if (introduction.status !== "offered") return noLongerWaiting;
  if (now > respondByFor(introduction.createdAt)) {
    return fail("too_late", `The ${RESPONSE_WINDOW_HOURS} hours to respond to this introduction have passed.`);
  }

  // The status is checked again in the update itself, in case she withdrew
  // in the moment between the check above and this line.
  const changed = await db
    .update(introductions)
    .set({ status: "declined", respondedAt: now, endedAt: now, endedBy: answererId })
    .where(and(eq(introductions.id, introductionId), eq(introductions.status, "offered")))
    .returning({ id: introductions.id });
  if (changed.length === 0) return noLongerWaiting;

  await notify(db, {
    toUserId: introduction.askerId,
    subject: "Your introduction was not taken up",
    body: "The person you introduced yourself to did not take up the introduction. They can no longer see your profile.",
    link: "/introductions",
    now,
  });
  return { ok: true };
}

// ============================================================ ending it later

export type WithdrawError = "not_yours" | "already_ended" | "bad_text";

/**
 * She takes the introduction back, at any time and without having to say
 * why. His view of her ends at once, because the visibility rule looks only
 * at the status written here.
 *
 * If he had said yes and paid, the fee goes back when she has written nothing
 * since his yes, or when she withdraws soon after it (`refundWhenAskerEnds`).
 * The row is held while that is decided, so a yes or a message that lands at
 * the same moment is counted, and the withdrawal and the refund are written
 * together: he is never left with an ended introduction and a fee still taken.
 */
export async function withdraw(
  db: Db,
  askerId: string,
  introductionId: string,
  reason: string,
  now: Date,
): Promise<Result<object, WithdrawError>> {
  const outcome = await db.transaction(async (tx) => {
    const introduction = await holdIntroduction(tx, introductionId);
    if (!introduction || introduction.askerId !== askerId) {
      return fail("not_yours", "That introduction is not one you made.");
    }
    // An offer whose time ran out has lapsed, whether or not that was written
    // down yet: taking it back now would only wipe out his lapse.
    if (!isLiveAt(introduction, now)) return fail("already_ended", "This introduction has already ended.");
    const endReason = checkEndReason(reason);
    if (!endReason.ok) return fail("bad_text", END_REASON_TOO_LONG);

    const refundReason = await refundWhenAskerEnds(tx, introduction, now);
    await tx
      .update(introductions)
      .set({ status: "withdrawn", endedAt: now, endedBy: askerId, endReason: endReason.text })
      .where(eq(introductions.id, introductionId));
    if (refundReason !== null) await refundIntroductionFee(tx, introductionId, refundReason, now);
    return { ok: true as const, answererId: introduction.answererId };
  });
  if (!outcome.ok) return outcome;

  // Her reason, if she gave one, is for the people who run the service. He
  // is told only that it happened, in words that blame nobody.
  await notify(db, {
    toUserId: outcome.answererId,
    subject: "An introduction was withdrawn",
    body: "The person who introduced themselves to you has withdrawn the introduction, as anyone here may at any time. You can no longer see their profile.",
    link: "/introductions",
    now,
  });
  return { ok: true };
}

export type CloseError = "not_yours" | "not_open" | "bad_text";

/**
 * Either of the two ends a conversation that had started.
 *
 * When she closes it, the refund rule of a withdrawal applies: the button she
 * chose must not decide whether he is refunded. When he closes it, he chose
 * to end what he paid for, so nothing goes back, unless her silence had
 * already earned him the fee back (`refundWhenAnswererEnds`): a refund that
 * was owed is paid here, in the same transaction, rather than lost because
 * the job that pays it had not run yet.
 */
export async function closeIntroduction(
  db: Db,
  userId: string,
  introductionId: string,
  reason: string,
  now: Date,
): Promise<Result<object, CloseError>> {
  const outcome = await db.transaction(async (tx) => {
    const introduction = await holdIntroduction(tx, introductionId);
    if (!introduction || (introduction.askerId !== userId && introduction.answererId !== userId)) {
      return fail("not_yours", "That conversation is not yours.");
    }
    if (introduction.status !== "open") return fail("not_open", "Only a conversation that is open can be ended.");
    const endReason = checkEndReason(reason);
    if (!endReason.ok) return fail("bad_text", END_REASON_TOO_LONG);

    const refundReason =
      introduction.askerId === userId
        ? await refundWhenAskerEnds(tx, introduction, now)
        : await refundWhenAnswererEnds(tx, introduction, now);
    await tx
      .update(introductions)
      .set({ status: "closed", endedAt: now, endedBy: userId, endReason: endReason.text })
      .where(eq(introductions.id, introductionId));
    if (refundReason !== null) await refundIntroductionFee(tx, introductionId, refundReason, now);
    return { ok: true as const, other: introduction.askerId === userId ? introduction.answererId : introduction.askerId };
  });
  if (!outcome.ok) return outcome;

  await notify(db, {
    toUserId: outcome.other,
    subject: "A conversation has ended",
    body: "The person you were talking to has ended the conversation. Neither of you can see the other's profile any longer.",
    link: "/introductions",
    now,
  });
  return { ok: true };
}

export type MarkMetError = "not_yours" | "not_open";

/**
 * The blocks between the two people of an introduction, as one of them sees
 * it: when they blocked the other (`byMe`) and when the other blocked them
 * (`byOther`), or null for none.
 */
export type BlocksBetween = { byMe: Date | null; byOther: Date | null };

/** When `viewerId` and `otherId` blocked each other, if they did. */
async function blocksBetween(db: Db, viewerId: string, otherId: string): Promise<BlocksBetween> {
  const rows = await db
    .select({ blockerId: blocks.blockerId, at: blocks.at })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, otherId)),
        and(eq(blocks.blockerId, otherId), eq(blocks.blockedId, viewerId)),
      ),
    );
  return {
    byMe: rows.find((row) => row.blockerId === viewerId)?.at ?? null,
    byOther: rows.find((row) => row.blockerId === otherId)?.at ?? null,
  };
}

/**
 * Whether one of the two may say "we met" about an introduction. It must have
 * opened (he said yes) and be open, or closed as an ordinary goodbye. A
 * person who was blocked or removed must not be able to put "said you met"
 * on the other's screen, so:
 *
 *   - Not when a suspension ended it, for either of them. That is the one
 *     ending with no member's name on it: every ending a member makes is
 *     signed with their own id, so a closed introduction with no `endedBy`
 *     was closed by the service.
 *   - Not when a block ended it, for either of them. That tells neither of
 *     them anything new: the conversation stopped there and then, and the
 *     one who was blocked was told it had ended. A block ended it when the
 *     block already stood at the moment it ended (`blockMember` writes the
 *     block and the ending with the same moment).
 *   - When one blocks the other after an ordinary goodbye, only the one who
 *     made the block is stopped. Nothing else about that goodbye changes for
 *     the one who was blocked, so taking his button away would be the only
 *     sign of a block he must never be told about (and, if the person who
 *     blocked him had asked a question he answered without being told who
 *     asked, a sign of who she is). So he keeps the button and his word is
 *     kept, but a word given after the block is never shown to the one who
 *     made it (`metByOther`). One given before the block stays as it was.
 *
 * Everything here is read from what the server wrote, never from what a
 * member typed: the reason given when closing (`endReason`) is the member's
 * own words, so a typed "blocked" is never taken for a block.
 */
export function mayMarkMetOn(
  introduction: { status: IntroductionStatus; respondedAt: Date | null; endedAt: Date | null; endedBy: string | null },
  between: BlocksBetween,
): boolean {
  if (introduction.respondedAt === null) return false;
  // A block ends an open conversation in the same step as it is made, so an
  // open one never has a block beside it; refusing one that did is only a guard.
  if (introduction.status === "open") return between.byMe === null && between.byOther === null;
  if (introduction.status !== "closed" || introduction.endedBy === null) return false;
  const { endedAt } = introduction;
  const endedIt = (blockedAt: Date | null) => blockedAt !== null && endedAt !== null && blockedAt <= endedAt;
  if (endedIt(between.byMe) || endedIt(between.byOther)) return false;
  return between.byMe === null;
}

/**
 * Either of them says "we met". First meetings are the number this product
 * exists to produce, so each side's word is kept separately and the event is
 * counted once, the first time either says so.
 */
export async function markMet(
  db: Db,
  userId: string,
  introductionId: string,
  now: Date,
): Promise<Result<object, MarkMetError>> {
  const introduction = await findIntroduction(db, introductionId);
  if (!introduction || (introduction.askerId !== userId && introduction.answererId !== userId)) {
    return fail("not_yours", "That conversation is not yours.");
  }
  // Two people can only have met if they had first talked, and a block or a
  // suspension can stop it, as `mayMarkMetOn` sets out. The refusal does not
  // say why, so that it cannot tell anyone which it was.
  const otherId = introduction.askerId === userId ? introduction.answererId : introduction.askerId;
  if (!mayMarkMetOn(introduction, await blocksBetween(db, userId, otherId))) {
    return fail("not_open", "Saying that you met is not possible for this introduction.");
  }

  const iAmAsker = introduction.askerId === userId;
  const alreadySaid = iAmAsker ? introduction.metAskerAt !== null : introduction.metAnswererAt !== null;
  if (alreadySaid) return { ok: true };

  await db
    .update(introductions)
    .set(iAmAsker ? { metAskerAt: now } : { metAnswererAt: now })
    .where(eq(introductions.id, introductionId));

  if (introduction.metAskerAt === null && introduction.metAnswererAt === null) {
    await recordEvent(db, { type: "met", userId, meta: { introductionId }, now });
  }
  return { ok: true };
}

// ======================================================== when he says nothing

/**
 * Writes down every introduction he left unanswered past the time allowed.
 *
 * She took the one risk the product asks of her and was met with silence.
 * His view of her ends, and he cannot write new answers for a while: the
 * only penalty in the product, and it is for silence, never for saying no.
 *
 * Everything is dated from the moment his time ran out, not from when this
 * job happened to run: the introduction ended then (every reader already
 * treats it so, see lapses.ts), and the lockout runs from then. And the
 * lockout applies only if she could be seen for the whole of his time; if
 * she went out of view (paused, hidden or suspended) at a moment inside it,
 * he could not have answered, so the introduction ends and costs him
 * nothing. That is judged on his time alone (`lapseLocksOut`): her status
 * now is never read, so what she does after his time cannot change what the
 * lapse costs him or what he is told.
 *
 * Returns how many introductions lapsed. The demo clock calls this.
 */
export async function settleLapses(db: Db, now: Date): Promise<number> {
  const overdue = await db
    .select({
      id: introductions.id,
      askerId: introductions.askerId,
      answererId: introductions.answererId,
      createdAt: introductions.createdAt,
      lastOutOfViewAt: members.lastOutOfViewAt,
      verification: members.verification,
    })
    .from(introductions)
    .innerJoin(members, eq(members.userId, introductions.askerId))
    .where(
      and(eq(introductions.status, "offered"), lt(introductions.createdAt, addHours(now, -RESPONSE_WINDOW_HOURS))),
    );

  let lapsed = 0;
  for (const introduction of overdue) {
    const locksOut = await lapseLocksOut(db, introduction);
    const lockedOutUntil = lockoutEndsFor(introduction.createdAt);
    const changed = await db.transaction(async (tx) => {
      const updated = await tx
        .update(introductions)
        .set({ status: "lapsed", endedAt: respondByFor(introduction.createdAt) })
        .where(and(eq(introductions.id, introduction.id), eq(introductions.status, "offered")))
        .returning({ id: introductions.id });
      if (updated.length === 0) return false;
      if (locksOut) {
        // Never shortens a lockout that already runs longer.
        await tx
          .update(members)
          .set({ lockedOutUntil })
          .where(
            and(
              eq(members.userId, introduction.answererId),
              or(isNull(members.lockedOutUntil), lt(members.lockedOutUntil, lockedOutUntil)),
            ),
          );
      }
      return true;
    });
    if (!changed) continue;
    lapsed += 1;

    await notify(db, {
      toUserId: introduction.askerId,
      subject: "Your introduction was not answered",
      body: `The person you introduced yourself to did not respond within ${RESPONSE_WINDOW_HOURS} hours. They can no longer see your profile.`,
      link: "/introductions",
      now,
    });
    let cost: string;
    // Said only when the test that waived the lockout found her out of view inside his time.
    if (!locksOut) {
      cost = "Their profile could not be shown to you for part of that time, so this carries no penalty.";
    } else if (lockedOutUntil > now) {
      cost = `Because they were left waiting, you cannot write new answers for ${NO_RESPONSE_LOCKOUT_DAYS} days from the end of that time. Stepping back in time carries no penalty.`;
    } else {
      cost = `Because they were left waiting, you could not write new answers for ${NO_RESPONSE_LOCKOUT_DAYS} days from the end of that time, and those days have already passed.`;
    }
    await notify(db, {
      toUserId: introduction.answererId,
      subject: "An introduction lapsed",
      body: `Someone introduced themselves to you and had no response within ${RESPONSE_WINDOW_HOURS} hours, so the introduction has ended. ${cost}`,
      link: "/introductions",
      now,
    });
  }
  return lapsed;
}

// ============================================================ reading them

/** One line of a member's list of introductions. */
export type IntroductionSummary = {
  id: string;
  myRole: "asker" | "answerer";
  status: IntroductionStatus;
  /** For loading the other person's profile and photo. Null once the reader may no longer see them. */
  otherId: string | null;
  /**
   * Empty for an answerer once the introduction has ended, unless he took
   * part (a yes or a step back); screens then use neutral words instead.
   * While it is going her first name stays, even when the rest of her side
   * is not shown because one of them is out of view (`introductionNamesHer`).
   */
  otherFirstName: string;
  questionText: string;
  answerText: string;
  /** Null once an answerer is no longer allowed anything of hers. */
  openingLine: string | null;
  createdAt: Date;
  /** For the answerer, while he still has to respond. */
  respondBy: Date | null;
  messageCount: number;
  lastMessageAt: Date | null;
  needsMyResponse: boolean;
  metByMe: boolean;
  /** Whether the other said they met. A word given after the reader blocked them is never shown (see `mayMarkMetOn`). */
  metByOther: boolean;
  /** Whether "We met" may be offered: the rule of `mayMarkMetOn`, which `markMet` applies too. */
  mayMarkMet: boolean;
};

export type IntroductionDetail = IntroductionSummary & {
  /** What a yes would cost, for the answerer while he still has to respond. */
  fee: Fee | null;
};

type SentMessage = { senderId: string; createdAt: Date };

/**
 * Whose move is it in an open conversation? A reply is a message sent after
 * his yes. Until one exists his yes is the last word, so it is her turn (and
 * the refund clock is running). After that, it is the turn of whoever did
 * not write last.
 */
function isMyTurn(userId: string, myRole: "asker" | "answerer", respondedAt: Date | null, sent: SentMessage[]): boolean {
  const replies = sent.filter((message) => respondedAt !== null && message.createdAt > respondedAt);
  if (replies.length === 0) return myRole === "asker";
  return replies[replies.length - 1].senderId !== userId;
}

async function summarise(
  db: Db,
  userId: string,
  now: Date,
  onlyIntroductionId?: string,
): Promise<IntroductionSummary[]> {
  const mine = or(eq(introductions.askerId, userId), eq(introductions.answererId, userId));
  const rows = await db
    .select({
      id: introductions.id,
      askerId: introductions.askerId,
      answererId: introductions.answererId,
      status: introductions.status,
      openingLine: introductions.openingLine,
      createdAt: introductions.createdAt,
      respondedAt: introductions.respondedAt,
      endedAt: introductions.endedAt,
      endedBy: introductions.endedBy,
      metAskerAt: introductions.metAskerAt,
      metAnswererAt: introductions.metAnswererAt,
      questionText: questions.text,
      answerText: answers.text,
    })
    .from(introductions)
    .innerJoin(questions, eq(questions.id, introductions.questionId))
    .innerJoin(answers, eq(answers.id, introductions.answerId))
    .where(onlyIntroductionId ? and(eq(introductions.id, onlyIntroductionId), mine) : mine)
    .orderBy(desc(introductions.createdAt), desc(introductions.id));
  if (rows.length === 0) return [];

  const otherIdOf = (row: { askerId: string; answererId: string }) =>
    row.askerId === userId ? row.answererId : row.askerId;

  const names = await db
    .select({ id: users.id, displayName: users.displayName })
    .from(users)
    .where(inArray(users.id, [...new Set(rows.map(otherIdOf))]));
  const nameOf = new Map(names.map((row) => [row.id, firstNameOf(row.displayName)]));

  // When this member blocked, or was blocked by, each person they were
  // introduced to: "we met" depends on it (`mayMarkMetOn`).
  const blockRows = await db
    .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId, at: blocks.at })
    .from(blocks)
    .where(or(eq(blocks.blockerId, userId), eq(blocks.blockedId, userId)));
  const blockedByMe = new Map<string, Date>();
  const blockedMe = new Map<string, Date>();
  for (const block of blockRows) {
    if (block.blockerId === userId) blockedByMe.set(block.blockedId, block.at);
    else blockedMe.set(block.blockerId, block.at);
  }

  // Only who wrote and when: the list never needs the words themselves.
  const sent = await db
    .select({ introductionId: messages.introductionId, senderId: messages.senderId, createdAt: messages.createdAt })
    .from(messages)
    .where(
      inArray(
        messages.introductionId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(messages.id));

  const summaries: IntroductionSummary[] = [];
  for (const stored of rows) {
    // An offer whose time is up is shown as lapsed, whether or not that has been written down yet.
    const row = { ...stored, status: statusAt(stored, now) };
    const myRole = row.askerId === userId ? "asker" : "answerer";
    const otherId = otherIdOf(row);
    const live = row.status === "offered" || row.status === "open";

    // She can always read her own history. He is shown her side only while
    // the visibility rule lets him see her, or after a conversation that
    // really took place (he said yes) was closed. After a withdrawal, a step
    // back or a lapse he keeps the question he answered and his own answer,
    // and nothing else of hers.
    let herSideShown = true;
    let nameShown = true;
    if (myRole === "answerer") {
      herSideShown = live
        ? (await profileAccess(db, userId, otherId, now)) !== "none"
        : row.status === "closed" && row.respondedAt !== null;
      // Her first name while the introduction is going, even while one of
      // them is out of view, and after it if he took part (said yes or
      // stepped back). It is the very test a block or a report through his
      // answer acts on (`introductionNamesHer`), so neither can reach someone
      // this list never named. An introduction she withdrew, or that lapsed,
      // before he did either stays in neutral words, so his list does not
      // keep a name for the stub of a question he answered.
      nameShown = introductionNamesHer(row, now);
    }

    const thread = herSideShown ? sent.filter((message) => message.introductionId === row.id) : [];
    const respondBy = respondByFor(row.createdAt);
    const iMet = myRole === "asker" ? row.metAskerAt : row.metAnswererAt;
    const otherMet = myRole === "asker" ? row.metAnswererAt : row.metAskerAt;
    const between = { byMe: blockedByMe.get(otherId) ?? null, byOther: blockedMe.get(otherId) ?? null };

    let needsMyResponse = false;
    if (herSideShown && row.status === "offered") needsMyResponse = myRole === "answerer" && now <= respondBy;
    if (herSideShown && row.status === "open") needsMyResponse = isMyTurn(userId, myRole, row.respondedAt, thread);

    summaries.push({
      id: row.id,
      myRole,
      status: row.status,
      otherId: herSideShown ? otherId : null,
      otherFirstName: nameShown ? (nameOf.get(otherId) ?? "") : "",
      questionText: row.questionText,
      answerText: row.answerText,
      openingLine: herSideShown ? row.openingLine : null,
      createdAt: row.createdAt,
      respondBy: myRole === "answerer" && row.status === "offered" ? respondBy : null,
      messageCount: thread.length,
      lastMessageAt: thread.length > 0 ? thread[thread.length - 1].createdAt : null,
      needsMyResponse,
      metByMe: iMet !== null,
      // A word given once this member had blocked the other never reaches them (see `mayMarkMetOn`).
      metByOther: herSideShown && otherMet !== null && (between.byMe === null || otherMet < between.byMe),
      mayMarkMet: mayMarkMetOn(row, between),
    });
  }
  return summaries;
}

/** Every introduction this member is part of, on either side, newest first. */
export async function myIntroductions(db: Db, userId: string, now: Date): Promise<IntroductionSummary[]> {
  return summarise(db, userId, now);
}

/** One introduction, for one of the two people in it. Null for anyone else. */
export async function getIntroductionFor(
  db: Db,
  userId: string,
  introductionId: string,
  now: Date,
): Promise<IntroductionDetail | null> {
  if (!isId(introductionId)) return null;
  const [summary] = await summarise(db, userId, now, introductionId);
  if (!summary) return null;
  // He is shown the price beside the yes button, before he presses it.
  const awaitingHim = summary.myRole === "answerer" && summary.status === "offered";
  return { ...summary, fee: awaitingHim ? await feeFor(db, userId, now) : null };
}
