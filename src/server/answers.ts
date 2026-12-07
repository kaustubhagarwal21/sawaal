import "server-only";

import { and, count, desc, eq, isNull, lte } from "drizzle-orm";

import { ANSWER_TAGS, type AnswerTag, type Decision } from "@/config/options";
import {
  ANSWERS_PER_QUESTION,
  ANSWER_MAX_CHARS,
  FOLLOWUP_MAX_CHARS,
  FOLLOWUP_MIN_CHARS,
  FOLLOWUP_REPLY_HOURS,
  KEEP_DAYS,
  NO_RESPONSE_LOCKOUT_DAYS,
  UNREAD_RETURN_DAYS,
  WEEK_DAYS,
} from "@/config/rules";
import type { Db } from "@/db";
import { answers, introductions, members, questions } from "@/db/schema";
import { wasTakenBack } from "@/lib/answer-return";
import { checkAnswerText, findContactDetails, tidy } from "@/lib/text-checks";
import { addDays, addHours } from "@/lib/time";

import { findQuestion, isId, whyCannotAnswer, type CannotAnswer } from "./eligibility";
import { findMember } from "./facts";
import { CANNOT_MEET_MESSAGE } from "./introductions";
import { notify, recordEvent } from "./notices";
import { fail, type Result } from "./result";
import { isBlockedEitherWay, outOfHerHands, profileAccess, wentBackUnread } from "./visibility";

/**
 * Answers: writing one, and what the asker then does with it.
 *
 * Two promises shape this file. To the answerer: he will learn that his
 * answer was read, and never whether it was kept or passed. To the asker: she
 * is not timed, and an answerer learns nothing about her from anything here.
 */

// ---------------------------------------------------------- writing an answer

/** What an answerer is told when he may not answer. Kind, specific, and silent about anyone else. */
export function cannotAnswerMessage(code: CannotAnswer): string {
  switch (code) {
    case "not_an_answerer":
      return "Answering questions is not open to you at the moment.";
    case "waiting_for_place":
      return "You are still waiting for a place. You will be able to answer as soon as one opens.";
    case "locked_out":
      return `An introduction to you ran out without a reply, so answering is paused for ${NO_RESPONSE_LOCKOUT_DAYS} days from then.`;
    case "owes_response":
      return "Someone has introduced themselves to you. Please say yes or step back before you write another answer.";
    case "question_closed":
      return "This question is no longer taking answers.";
    case "question_full":
      return `This question already has ${ANSWERS_PER_QUESTION} answers.`;
    case "already_answered":
      return "You have already answered this question.";
    // Deliberately vague: the reason may be a block or an avoid list, and
    // saying so would tell him something about the person who asked.
    case "not_eligible":
      return "This question is not open to you.";
    case "no_allowance":
      return `You have used all your answers for this week. Each one comes back ${WEEK_DAYS} days after you wrote it.`;
  }
}

/**
 * Saves an answer.
 *
 * The question's row is locked first, so that two people sending the eighth
 * answer at the same moment cannot both get in. His own row is locked too, so
 * that two answers sent at once cannot both use his last one of the week.
 * Every check is made after the locks are held.
 */
export async function submitAnswer(
  db: Db,
  answererId: string,
  questionId: string,
  input: { text: string; pasted: boolean },
  now: Date,
): Promise<Result<{ answerId: string }, CannotAnswer | "bad_text">> {
  if (!isId(questionId)) return fail("question_closed", cannotAnswerMessage("question_closed"));

  return db.transaction(async (tx) => {
    const lockedQuestion = await tx
      .select({ askerId: questions.askerId })
      .from(questions)
      .where(eq(questions.id, questionId))
      .for("update");
    await tx.select({ userId: members.userId }).from(members).where(eq(members.userId, answererId)).for("update");

    const refusal = await whyCannotAnswer(tx, answererId, questionId, now);
    if (refusal !== null) return fail(refusal, cannotAnswerMessage(refusal));

    const checked = checkAnswerText(input.text);
    if (!checked.ok) return fail("bad_text", checked.error);

    const [answer] = await tx
      .insert(answers)
      // Pasting is not blocked (that would be trivial to get round and would
      // punish honest drafts); it is recorded, and the reader sees a small note.
      .values({ questionId, answererId, text: checked.text, pasted: input.pasted === true, createdAt: now })
      .returning({ id: answers.id });

    await recordEvent(tx, {
      type: "answer_written",
      userId: answererId,
      meta: { questionId, answerId: answer.id, pasted: input.pasted === true },
      now,
    });

    const [total] = await tx.select({ n: count() }).from(answers).where(eq(answers.questionId, questionId));
    if (total.n === ANSWERS_PER_QUESTION) {
      await notify(tx, { toUserId: lockedQuestion[0].askerId, ...questionFullNotice(questionId), now });
    }

    return { ok: true, answerId: answer.id };
  });
}

/**
 * What the asker is told when the last place on her question is taken. The
 * demo engine sends the same notice when a persona's answer takes that place.
 */
export function questionFullNotice(questionId: string): { subject: string; body: string; link: string } {
  return {
    subject: `Your question has all ${ANSWERS_PER_QUESTION} answers`,
    body:
      `Your question now has ${ANSWERS_PER_QUESTION} answers and is closed to new ones. ` +
      "Read them whenever it suits you. Nothing is held against you if you wait: " +
      `an answer you have not decided on after ${UNREAD_RETURN_DAYS} days goes back to its writer, and nothing else happens.`,
    link: `/question/${questionId}`,
  };
}

// -------------------------------------------------------- deciding on answers

type AnswerRow = typeof answers.$inferSelect;

/** An answer with what is needed from the question it belongs to. */
type AnswerInHand = { answer: AnswerRow; askerId: string; questionText: string };

/**
 * Fetches an answer and holds its row until the surrounding transaction ends.
 *
 * Everything that changes an answer starts here: hold the row, look at it,
 * then write. Two requests about the same answer arriving together (a pass
 * and a keep, or the same reply sent twice) are thereby taken one at a time,
 * and the second one sees what the first one did.
 */
async function holdAnswer(tx: Db, answerId: string): Promise<AnswerInHand | null> {
  if (!isId(answerId)) return null;
  const rows = await tx
    .select({ answer: answers, askerId: questions.askerId, questionText: questions.text })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .where(eq(answers.id, answerId))
    .for("update", { of: answers });
  return rows[0] ?? null;
}

/** The same, but null unless the answer is to one of this asker's questions. */
async function holdAnswerToMyQuestion(tx: Db, askerId: string, answerId: string): Promise<AnswerInHand | null> {
  const held = await holdAnswer(tx, answerId);
  return held !== null && held.askerId === askerId ? held : null;
}

const NOT_YOURS = "That is not an answer to one of your questions.";

const SUSPENDED = "Your account is suspended, so this cannot be done at the moment.";

/**
 * A suspended member's acts are stopped until the suspension is lifted: they
 * would reach someone who is meant to be safe from them. Pausing stops
 * nothing a member does with their own question or answers, because it is a
 * choice not to be seen, not a sanction.
 */
async function isSuspended(db: Db, memberId: string): Promise<boolean> {
  const member = await findMember(db, memberId);
  return member === null || member.status === "suspended";
}

const NOT_READ_IN_TIME = "This answer was not read in time and has gone back to its writer.";

/**
 * Her refusal for an answer its writer took back ("Stop showing my profile to
 * this person"). She may still read it, and nothing more: no keep, pass, tag
 * or follow-up, and no introduction (introductions.ts says the same in its
 * own words). The words are the same whoever she is.
 */
const TAKEN_BACK = "Its writer took this answer back, so nothing more can be done with it.";

/**
 * Her tags on an answer are fixed when she first decides on it. The Readout
 * counts tags only from decided answers, a whole block of readers at a time,
 * and a block once shown must never change (readout.ts): a tag changed after
 * the decision would change a block he has already seen, and the difference
 * would be that one reader's tags.
 */
const TAGS_FIXED = "Your tags on this answer were fixed when you decided on it, so they can no longer change.";

/** Returns the tags if every one is from the fixed list, otherwise null. */
function knownTags(tags: readonly string[]): AnswerTag[] | null {
  if (tags.some((tag) => !(ANSWER_TAGS as readonly string[]).includes(tag))) return null;
  return ANSWER_TAGS.filter((tag) => tags.includes(tag));
}

function sameTags(a: readonly AnswerTag[], b: readonly AnswerTag[]): boolean {
  return a.length === b.length && a.every((tag) => b.includes(tag));
}

/**
 * Whether her decision on an answer may still change: always before her
 * first decision, and for `KEEP_DAYS` after it. That is exactly as long as
 * the answer lets her see its writer, and as long as his Seen-by list shows
 * her. After it the decision is settled, so nothing she does later can touch
 * anything he sees.
 */
export function decisionCanChange(decidedAt: Date | null, now: Date): boolean {
  return decidedAt === null || addDays(decidedAt, KEEP_DAYS) > now;
}

/**
 * Writes a keep or a pass, and tells the writer his answer was read if this
 * is the first decision on it.
 *
 * The notice is the same whichever way she decided, and it is sent only once:
 * a keep that later becomes a pass sends nothing more. Otherwise the second
 * notice would itself be the news that he had been passed.
 */
async function settle(
  db: Db,
  held: AnswerInHand,
  change: { decision: "keep" | "pass"; tags?: AnswerTag[] },
  now: Date,
): Promise<void> {
  const { answer, askerId, questionText } = held;
  const firstRead = answer.readAt === null;

  await db
    .update(answers)
    .set({
      readAt: answer.readAt ?? now,
      decision: change.decision,
      // Only her first decision is dated. His Seen-by list shows her view
      // ending `KEEP_DAYS` after this date, keep or pass alike: if a later
      // change moved the date, the line would move with it and tell him she
      // had changed her mind. It also stops "keep" from holding on to
      // someone's profile for ever by keeping it again.
      decidedAt: answer.decidedAt ?? now,
      // Tags go with her first decision only (see `TAGS_FIXED`).
      ...(change.tags && answer.decision === null ? { tags: change.tags } : {}),
    })
    .where(eq(answers.id, answer.id));

  if (!firstRead) return;
  await notify(db, {
    toUserId: answer.answererId,
    subject: "Your answer was read",
    body:
      `Your answer to "${questionText}" has been read. ` +
      "That is all this notice says about it: what a reader decides is never shown. " +
      "If they introduce themselves you will hear from us at once.",
    link: `/answer/${answer.questionId}`,
    now,
  });
  await recordEvent(db, {
    type: "answer_read",
    userId: askerId,
    meta: { answerId: answer.id, questionId: answer.questionId },
    now,
  });
}

/**
 * The asker keeps or passes an answer. (Introducing herself is a separate
 * act with its own checks and is not done here.) A keep may later become a
 * pass, within `KEEP_DAYS` of keeping it; a pass is final, and so is an
 * introduction.
 *
 * Leave `tags` out to keep whatever tags the answer already has. Tags can be
 * given only with her first decision: from then on they are fixed, and a
 * later decision may repeat them but not change them.
 */
export async function decideAnswer(
  db: Db,
  askerId: string,
  answerId: string,
  input: { decision: "keep" | "pass"; tags?: readonly string[] },
  now: Date,
): Promise<
  Result<
    object,
    | "not_yours"
    | "suspended"
    | "bad_decision"
    | "bad_tags"
    | "already_decided"
    | "taken_back"
    | "timed_out"
    | "keep_expired"
    | "tags_fixed"
  >
> {
  return db.transaction(async (tx) => {
    const held = await holdAnswerToMyQuestion(tx, askerId, answerId);
    if (!held) return fail("not_yours", NOT_YOURS);
    if (await isSuspended(tx, askerId)) return fail("suspended", SUSPENDED);

    // The types say "keep" or "pass", but the value arrives from a form.
    // An "introduce" let through here would skip the limit on introductions.
    const decision: string = input.decision;
    if (decision !== "keep" && decision !== "pass") {
      return fail("bad_decision", "Please choose to keep the answer or to pass.");
    }
    const tags = input.tags === undefined ? undefined : knownTags(input.tags);
    if (tags === null) return fail("bad_tags", "One of those tags is not one we know.");

    if (held.answer.decision === "introduce" || held.answer.decision === "pass") {
      return fail("already_decided", "You have already decided on this answer.");
    }
    if (wasTakenBack(held.answer)) return fail("taken_back", TAKEN_BACK);
    if (wentBackUnread(held.answer, now)) return fail("timed_out", NOT_READ_IN_TIME);
    if (!decisionCanChange(held.answer.decidedAt, now)) {
      return fail(
        "keep_expired",
        `You kept this answer more than ${KEEP_DAYS} days ago, so your decision on it can no longer change.`,
      );
    }
    if (tags !== undefined && held.answer.decision !== null && !sameTags(tags, held.answer.tags)) {
      return fail("tags_fixed", TAGS_FIXED);
    }

    await settle(tx, held, { decision, tags }, now);
    return { ok: true };
  });
}

/**
 * One tap on a tag: turns it on if it was off, off if it was on, and changes
 * nothing else. Tags reach the writer only in his Readout, added up across
 * several readers, and only once she has decided on the answer.
 *
 * Tagging is open until her first decision on the answer (keep, pass or
 * introducing herself) and closed from then on: see `TAGS_FIXED`.
 *
 * Only the tapped tag comes from the screen. It is turned on or off against
 * the tags as stored, with the answer's row held, so two taps in quick
 * succession (or in two tabs) each change their own tag and never undo the
 * other's, as they could if the screen sent the whole list it last saw.
 */
export async function tagAnswer(
  db: Db,
  askerId: string,
  answerId: string,
  tag: string,
  now: Date,
): Promise<
  Result<{ tags: AnswerTag[] }, "not_yours" | "suspended" | "bad_tags" | "taken_back" | "timed_out" | "tags_fixed">
> {
  return db.transaction(async (tx) => {
    const held = await holdAnswerToMyQuestion(tx, askerId, answerId);
    if (!held) return fail("not_yours", NOT_YOURS);
    if (await isSuspended(tx, askerId)) return fail("suspended", SUSPENDED);
    const known = knownTags([tag]);
    if (known === null || known.length !== 1) return fail("bad_tags", "That tag is not one we know.");
    if (wasTakenBack(held.answer)) return fail("taken_back", TAKEN_BACK);
    // Like a decision, a tag is a reading of the answer, and this one went unread.
    if (wentBackUnread(held.answer, now)) return fail("timed_out", NOT_READ_IN_TIME);
    if (held.answer.decision !== null) return fail("tags_fixed", TAGS_FIXED);
    const [tapped] = known;

    const stored = held.answer.tags;
    const toggled = stored.includes(tapped) ? stored.filter((each) => each !== tapped) : [...stored, tapped];
    // In the fixed order of the list, whatever order they were tapped in.
    const tags = ANSWER_TAGS.filter((each) => toggled.includes(each));

    await tx.update(answers).set({ tags }).where(eq(answers.id, answerId));
    await recordEvent(tx, { type: "answer_tagged", userId: askerId, meta: { answerId, tags }, now });
    return { ok: true, tags };
  });
}

/**
 * "Pass the rest": one tap decides every answer she has not decided on, so
 * that reading all eight is never what stands between her and her next question.
 */
export async function passTheRest(
  db: Db,
  askerId: string,
  questionId: string,
  now: Date,
): Promise<Result<{ passed: number }, "not_yours" | "suspended">> {
  const question = await findQuestion(db, questionId);
  if (!question || question.askerId !== askerId) return fail("not_yours", "That is not one of your questions.");
  if (await isSuspended(db, askerId)) return fail("suspended", SUSPENDED);

  return db.transaction(async (tx) => {
    const undecided = await tx
      .select()
      .from(answers)
      .where(and(eq(answers.questionId, questionId), isNull(answers.decision), isNull(answers.slotReturnedAt)))
      .for("update");
    // An answer that has waited too long has gone back to its writer, even
    // before the job has written it down: it was not read, so it is not passed.
    // (One its writer took back carries the mark, and is not even selected.)
    const stillHers = undecided.filter((answer) => !outOfHerHands(answer, now));
    for (const answer of stillHers) {
      await settle(tx, { answer, askerId, questionText: question.text }, { decision: "pass" }, now);
    }
    return { ok: true, passed: stillHers.length };
  });
}

// ------------------------------------------------------------ the one follow-up

/** Tidies a short piece of text and checks its length and that it carries no contact details. */
function checkShortText(raw: string, min: number, max: number, what: string): Result<{ text: string }, "bad_text"> {
  const text = tidy(raw);
  if (text.length < min) {
    return fail("bad_text", min === 1 ? `${what} cannot be empty.` : `${what} needs at least ${min} characters.`);
  }
  if (text.length > max) return fail("bad_text", `${what} can be at most ${max} characters.`);
  if (findContactDetails(text).length > 0) {
    return fail("bad_text", `${what} cannot include a phone number, email, payment id or link.`);
  }
  return { ok: true, text };
}

/**
 * On an answer she is keeping, the asker may ask one follow-up question while
 * still unseen. Whether he can carry on in his own words is a better test
 * than a first answer alone, which could have been borrowed.
 */
export async function askFollowup(
  db: Db,
  askerId: string,
  answerId: string,
  text: string,
  now: Date,
): Promise<
  Result<
    object,
    "not_yours" | "suspended" | "taken_back" | "not_kept" | "already_asked" | "too_late" | "blocked" | "bad_text"
  >
> {
  return db.transaction(async (tx) => {
    const held = await holdAnswerToMyQuestion(tx, askerId, answerId);
    if (!held) return fail("not_yours", NOT_YOURS);
    if (await isSuspended(tx, askerId)) return fail("suspended", SUSPENDED);
    const { answer, questionText } = held;
    // Refused by name, not left to the check on seeing him below: she may
    // still see him through something else between them (another of his
    // answers, an introduction), and this answer must reach him no more.
    if (wasTakenBack(answer)) return fail("taken_back", TAKEN_BACK);

    const keptUntil = answer.decidedAt === null ? null : addDays(answer.decidedAt, KEEP_DAYS);
    if (answer.decision !== "keep" || keptUntil === null || keptUntil <= now) {
      return fail("not_kept", `A follow-up can be asked only on an answer you kept in the last ${KEEP_DAYS} days.`);
    }
    if (answer.followupText !== null) {
      return fail("already_asked", "You have already asked your one follow-up on this answer.");
    }
    // The reply must be able to arrive while the keep can still become an
    // introduction. Otherwise the only thing left to do after reading it
    // would be to pass, and asking would have cost him his time for nothing.
    if (keptUntil <= addHours(now, FOLLOWUP_REPLY_HOURS)) {
      return fail(
        "too_late",
        `A reply can take up to ${FOLLOWUP_REPLY_HOURS} hours, and this answer can lead to an introduction for less time than that now, so a follow-up is no longer offered on it.`,
      );
    }
    // A follow-up reaches him, so it needs what an introduction needs: that
    // she may still see him. A block either way, or his account being paused
    // or taken down, gets the one vague refusal `introduce` gives, so that it
    // cannot tell her that he blocked her.
    if ((await profileAccess(tx, askerId, answer.answererId, now)) === "none") {
      return fail("blocked", CANNOT_MEET_MESSAGE);
    }
    const checked = checkShortText(text, FOLLOWUP_MIN_CHARS, FOLLOWUP_MAX_CHARS, "A follow-up");
    if (!checked.ok) return checked;

    await tx.update(answers).set({ followupText: checked.text, followupAskedAt: now }).where(eq(answers.id, answerId));
    // The notice says which question, never who asked it.
    await notify(tx, {
      toUserId: answer.answererId,
      subject: "A follow-up question on your answer",
      body:
        `The person who asked "${questionText}" has a follow-up question for you. ` +
        `You have ${FOLLOWUP_REPLY_HOURS} hours to reply, and replying does not use one of your answers.`,
      link: `/answer/${answer.questionId}`,
      now,
    });
    await recordEvent(tx, { type: "followup_asked", userId: askerId, meta: { answerId }, now });
    return { ok: true };
  });
}

/**
 * The answerer replies to the follow-up on his own answer. It costs him
 * nothing from his allowance: she asked, so the turn is hers.
 *
 * Once he has taken the answer back, its follow-up no longer waits for him:
 * that answer is not to reach her again. Refusing him for it tells him
 * nothing, since he did it himself.
 */
export async function replyToFollowup(
  db: Db,
  answererId: string,
  answerId: string,
  text: string,
  now: Date,
): Promise<Result<object, "not_yours" | "suspended" | "taken_back" | "nothing_to_reply_to" | "too_late" | "bad_text">> {
  return db.transaction(async (tx) => {
    const held = await holdAnswer(tx, answerId);
    if (!held || held.answer.answererId !== answererId) return fail("not_yours", "That is not one of your answers.");
    // Refusing him for his own suspension tells him nothing about her.
    if (await isSuspended(tx, answererId)) return fail("suspended", SUSPENDED);
    const { answer } = held;
    if (wasTakenBack(answer)) {
      return fail("taken_back", "You took this answer back, so its follow-up no longer waits for your reply.");
    }

    if (answer.followupText === null || answer.followupAskedAt === null || answer.followupReply !== null) {
      return fail("nothing_to_reply_to", "There is no follow-up question waiting for a reply on this answer.");
    }
    if (addHours(answer.followupAskedAt, FOLLOWUP_REPLY_HOURS) < now) {
      return fail("too_late", `The ${FOLLOWUP_REPLY_HOURS} hours for replying to this follow-up have passed.`);
    }
    const checked = checkShortText(text, 1, ANSWER_MAX_CHARS, "A reply");
    if (!checked.ok) return checked;

    await tx.update(answers).set({ followupReply: checked.text, followupRepliedAt: now }).where(eq(answers.id, answerId));
    // His reply is accepted whatever has happened since, because refusing it
    // would tell him he had been passed, or blocked. She is told only if she
    // is still keeping the answer and neither has blocked the other; after a
    // block she is never shown the reply at all.
    if (answer.decision === "keep" && !(await isBlockedEitherWay(tx, held.askerId, answererId))) {
      await notify(tx, {
        toUserId: held.askerId,
        subject: "A reply to your follow-up",
        body: "The answer you kept now has a reply to your follow-up question. There is no hurry: read it when it suits you.",
        link: `/question/${answer.questionId}`,
        now,
      });
    }
    await recordEvent(tx, { type: "followup_replied", userId: answererId, meta: { answerId }, now });
    return { ok: true };
  });
}

// ------------------------------------------------------- his answers, and time

/**
 * One of an answerer's own answers as he may see it.
 *
 * waiting           not yet read
 * read              she has decided, and that is all he is told
 * not_read_in_time  she did not get to it; the slot went back to him
 * introduced        she introduced herself
 * taken_back        he took it back ("Stop showing my profile to this
 *                   person"); it still counts against his week
 *
 * There is nothing here about the asker, and no trace of keep or pass:
 * a kept answer and a passed one look exactly the same.
 */
export type MyAnswer = {
  answerId: string;
  questionText: string;
  text: string;
  createdAt: Date;
  state: "waiting" | "read" | "not_read_in_time" | "introduced" | "taken_back";
  followup: { text: string; askedAt: Date; reply: string | null; repliedAt: Date | null; replyDueAt: Date } | null;
  introductionId: string | null;
};

function stateOf(
  answer: { readAt: Date | null; decision: Decision | null; slotReturnedAt: Date | null; createdAt: Date },
  introductionId: string | null,
  now: Date,
): MyAnswer["state"] {
  // His own last act on it comes first. (An answer is taken back only when no
  // introduction through it names her, so one with an introduction here is
  // one that ended before he replied.)
  if (wasTakenBack(answer)) return "taken_back";
  if (introductionId !== null) return "introduced";
  if (wentBackUnread(answer, now)) return "not_read_in_time";
  if (answer.readAt !== null || answer.decision !== null) return "read";
  return "waiting";
}

/** His answers, newest first. */
export async function myAnswers(db: Db, answererId: string, now: Date): Promise<MyAnswer[]> {
  const rows = await db
    .select({
      answerId: answers.id,
      questionText: questions.text,
      text: answers.text,
      createdAt: answers.createdAt,
      readAt: answers.readAt,
      decision: answers.decision,
      slotReturnedAt: answers.slotReturnedAt,
      followupText: answers.followupText,
      followupAskedAt: answers.followupAskedAt,
      followupReply: answers.followupReply,
      followupRepliedAt: answers.followupRepliedAt,
      introductionId: introductions.id,
    })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .leftJoin(introductions, eq(introductions.answerId, answers.id))
    .where(eq(answers.answererId, answererId))
    .orderBy(desc(answers.createdAt));

  return rows.map((row) => ({
    answerId: row.answerId,
    questionText: row.questionText,
    text: row.text,
    createdAt: row.createdAt,
    state: stateOf(row, row.introductionId, now),
    followup:
      row.followupText !== null && row.followupAskedAt !== null
        ? {
            text: row.followupText,
            askedAt: row.followupAskedAt,
            reply: row.followupReply,
            repliedAt: row.followupRepliedAt,
            replyDueAt: addHours(row.followupAskedAt, FOLLOWUP_REPLY_HOURS),
          }
        : null,
    introductionId: row.introductionId,
  }));
}

/**
 * Gives back the slot of every answer that has waited too long for a
 * decision, and tells its writer. The asker is never chased or penalised:
 * the cost of her not reading falls on nobody, because his turn returns.
 * Run by the clock. Returns how many slots went back.
 */
export async function returnUnreadSlots(db: Db, now: Date): Promise<number> {
  const overdue = await db
    .select({
      id: answers.id,
      answererId: answers.answererId,
      questionId: answers.questionId,
      questionText: questions.text,
    })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .where(
      and(
        isNull(answers.decision),
        isNull(answers.slotReturnedAt),
        lte(answers.createdAt, addDays(now, -UNREAD_RETURN_DAYS)),
      ),
    );

  let returned = 0;
  for (const answer of overdue) {
    await db.transaction(async (tx) => {
      // The conditions are repeated in the update itself: if she decided on
      // this answer a moment ago, her decision stands and nothing is returned.
      const changed = await tx
        .update(answers)
        .set({ slotReturnedAt: now })
        .where(and(eq(answers.id, answer.id), isNull(answers.decision), isNull(answers.slotReturnedAt)))
        .returning({ id: answers.id });
      if (changed.length === 0) return;
      returned += 1;
      await notify(tx, {
        toUserId: answer.answererId,
        subject: "Your answer was not read in time",
        body:
          `Your answer to "${answer.questionText}" was not read within ${UNREAD_RETURN_DAYS} days. ` +
          "That says nothing about the answer. It no longer counts against your weekly allowance.",
        link: `/answer/${answer.questionId}`,
        now,
      });
      await recordEvent(tx, { type: "slot_returned", userId: answer.answererId, meta: { answerId: answer.id }, now });
    });
  }
  return returned;
}
