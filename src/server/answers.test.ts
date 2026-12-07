import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  ALLOWANCE_MAX,
  ANSWERS_PER_QUESTION,
  ANSWER_MAX_CHARS,
  ANSWER_MIN_CHARS,
  FAIR_DRAW_HOURS,
  FOLLOWUP_MAX_CHARS,
  FOLLOWUP_REPLY_HOURS,
  KEEP_DAYS,
  UNREAD_RETURN_DAYS,
} from "@/config/rules";
import type { Db } from "@/db";
import { answers, blocks, events, members, outbox } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import {
  askFollowup,
  cannotAnswerMessage,
  decideAnswer,
  decisionCanChange,
  myAnswers,
  passTheRest,
  questionFullNotice,
  replyToFollowup,
  returnUnreadSlots,
  submitAnswer,
  tagAnswer,
} from "./answers";
import { CANNOT_ANSWER_CODES } from "./eligibility";
import { CANNOT_MEET_MESSAGE } from "./introductions";
import { answersUsedThisWeek } from "./places";
import { getQuestionForAsker } from "./questions";
import { whoCanSeeMe } from "./visibility";

/** A question old enough that the fair draw is over and anyone eligible may answer. */
const AFTER_THE_DRAW = { openedAt: addHours(NOW, -(FAIR_DRAW_HOURS + 1)) };

const A_GOOD_ANSWER = "My mother ran the house on a diary of every rupee. I still write mine down each Sunday night.";

/** Ananya has asked, Rohit may answer. */
async function asked() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
  return { db, ananya, rohit, question };
}

/** Ananya has asked and Rohit has answered. */
async function askedAndAnswered() {
  const situation = await asked();
  const answer = await makeAnswer(situation.db, situation.question.id, situation.rohit.id);
  return { ...situation, answer };
}

/** Ananya is keeping Rohit's answer. */
async function kept() {
  const situation = await askedAndAnswered();
  await decideAnswer(situation.db, situation.ananya.id, situation.answer.id, { decision: "keep" }, NOW);
  return situation;
}

async function findAnswer(db: Db, answerId: string) {
  const rows = await db.select().from(answers).where(eq(answers.id, answerId));
  return rows[0];
}

async function noticesTo(db: Db, userId: string) {
  return db.select().from(outbox).where(eq(outbox.toUserId, userId)).orderBy(outbox.id);
}

async function eventsOfType(db: Db, type: string) {
  return db.select().from(events).where(eq(events.type, type));
}

describe("writing an answer", () => {
  it("saves it tidied, dated by the app's clock, and notes whether it was pasted", async () => {
    const { db, rohit, question } = await asked();

    const result = await submitAnswer(db, rohit.id, question.id, { text: `  ${A_GOOD_ANSWER}  `, pasted: true }, NOW);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const saved = await findAnswer(db, result.answerId);
    expect(saved).toMatchObject({
      questionId: question.id,
      answererId: rohit.id,
      text: A_GOOD_ANSWER,
      pasted: true,
      readAt: null,
      decision: null,
      slotReturnedAt: null,
    });
    expect(saved.createdAt.getTime()).toBe(NOW.getTime());

    const written = await eventsOfType(db, "answer_written");
    expect(written).toHaveLength(1);
    expect(written[0].userId).toBe(rohit.id);
    expect(written[0].at.getTime()).toBe(NOW.getTime());
  });

  it("refuses with the reason he may not answer, and saves nothing", async () => {
    const { db, ananya, rohit, question } = await asked();
    await makeAnswer(db, question.id, rohit.id);

    const twice = await submitAnswer(db, rohit.id, question.id, { text: A_GOOD_ANSWER, pasted: false }, NOW);
    expect(twice).toEqual({ ok: false, error: "already_answered", message: cannotAnswerMessage("already_answered") });

    const notAnAnswerer = await submitAnswer(db, ananya.id, question.id, { text: A_GOOD_ANSWER, pasted: false }, NOW);
    expect(notAnAnswerer).toMatchObject({ ok: false, error: "not_an_answerer" });

    for (const noSuchQuestion of [randomUUID(), "not-an-id"]) {
      const refused = await submitAnswer(db, rohit.id, noSuchQuestion, { text: A_GOOD_ANSWER, pasted: false }, NOW);
      expect(refused).toMatchObject({ ok: false, error: "question_closed" });
    }

    expect(await db.select().from(answers)).toHaveLength(1);
  });

  it("has a plain, kind sentence for every reason", () => {
    for (const code of CANNOT_ANSWER_CODES) {
      const message = cannotAnswerMessage(code);
      expect(message.length).toBeGreaterThan(20);
      expect(message).not.toContain("!");
      expect(message.endsWith(".")).toBe(true);
    }
  });

  it("bad_text: too short, too long, or carrying contact details", async () => {
    const { db, rohit, question } = await asked();

    const tooShort = await submitAnswer(db, rohit.id, question.id, { text: "Not much, really.", pasted: false }, NOW);
    expect(tooShort).toMatchObject({ ok: false, error: "bad_text" });
    expect(tooShort.ok ? "" : tooShort.message).toContain(String(ANSWER_MIN_CHARS));

    const tooLong = await submitAnswer(
      db,
      rohit.id,
      question.id,
      { text: "word ".repeat(ANSWER_MAX_CHARS), pasted: false },
      NOW,
    );
    expect(tooLong).toMatchObject({ ok: false, error: "bad_text" });

    const withContact = await submitAnswer(
      db,
      rohit.id,
      question.id,
      { text: `${A_GOOD_ANSWER} Write to me at rohit@example.com`, pasted: false },
      NOW,
    );
    expect(withContact).toMatchObject({ ok: false, error: "bad_text" });

    expect(await db.select().from(answers)).toHaveLength(0);
  });

  it("closes the question to a ninth answer once the eighth is in, and tells the asker without hurrying her", async () => {
    const { db, ananya, rohit, question } = await asked();
    for (let index = 0; index < ANSWERS_PER_QUESTION - 2; index += 1) {
      const someone = await makeAnswerer(db);
      await makeAnswer(db, question.id, someone.id);
    }
    const seventh = await makeAnswerer(db);
    const ninth = await makeAnswerer(db);

    expect((await submitAnswer(db, seventh.id, question.id, { text: A_GOOD_ANSWER, pasted: false }, NOW)).ok).toBe(true);
    expect(await noticesTo(db, ananya.id)).toHaveLength(0);

    expect((await submitAnswer(db, rohit.id, question.id, { text: A_GOOD_ANSWER, pasted: false }, NOW)).ok).toBe(true);
    const notices = await noticesTo(db, ananya.id);
    expect(notices).toHaveLength(1);
    expect(notices[0].subject).toContain(String(ANSWERS_PER_QUESTION));
    expect(notices[0].body).toContain("whenever it suits you");
    expect(notices[0]).toMatchObject(questionFullNotice(question.id));
    // Shown as it is written, so it keeps to the house style: no "simply" and no "just".
    expect(notices[0].body).not.toMatch(/\b(simply|just)\b/i);
    expect(notices[0].createdAt.getTime()).toBe(NOW.getTime());

    const refused = await submitAnswer(db, ninth.id, question.id, { text: A_GOOD_ANSWER, pasted: false }, NOW);
    expect(refused).toMatchObject({ ok: false, error: "question_full" });
    expect(await db.select().from(answers).where(eq(answers.questionId, question.id))).toHaveLength(ANSWERS_PER_QUESTION);
  });

  it("stops when his weekly allowance runs out, and lets him write again when a slot comes back", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    // One answerer and plenty of questions: his allowance is the most anyone can have.
    const written: string[] = [];
    for (let index = 0; index < ALLOWANCE_MAX; index += 1) {
      const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
      const result = await submitAnswer(db, rohit.id, question.id, { text: A_GOOD_ANSWER, pasted: false }, NOW);
      expect(result.ok).toBe(true);
      if (result.ok) written.push(result.answerId);
    }
    const oneMore = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);

    const refused = await submitAnswer(db, rohit.id, oneMore.id, { text: A_GOOD_ANSWER, pasted: false }, NOW);
    expect(refused).toMatchObject({ ok: false, error: "no_allowance" });

    // Taking an answer back gives no slot back: the writer stopped showing his profile through it.
    await db.update(answers).set({ slotReturnedAt: NOW }).where(eq(answers.id, written[1]));
    expect(await submitAnswer(db, rohit.id, oneMore.id, { text: A_GOOD_ANSWER, pasted: false }, NOW)).toMatchObject({
      ok: false,
      error: "no_allowance",
    });

    // Marked as the job marks an answer nobody read in time: at the end of its days.
    await db.update(answers).set({ slotReturnedAt: addDays(NOW, UNREAD_RETURN_DAYS) }).where(eq(answers.id, written[0]));
    expect((await submitAnswer(db, rohit.id, oneMore.id, { text: A_GOOD_ANSWER, pasted: false }, NOW)).ok).toBe(true);
  });

  it("refuses someone who owes a reply to an introduction, or is locked out, or has no place", async () => {
    const { db, ananya, rohit, question } = await asked();
    const send = (memberId: string) =>
      submitAnswer(db, memberId, question.id, { text: A_GOOD_ANSWER, pasted: false }, NOW);

    const waiting = await makeAnswerer(db, { admittedAt: null });
    expect(await send(waiting.id)).toMatchObject({ ok: false, error: "waiting_for_place" });

    const lockedOut = await makeAnswerer(db, { lockedOutUntil: addDays(NOW, 1) });
    expect(await send(lockedOut.id)).toMatchObject({ ok: false, error: "locked_out" });

    const tooOld = await makeAnswerer(db, { birthYear: 1980 });
    expect(await send(tooOld.id)).toMatchObject({ ok: false, error: "not_eligible" });

    const meera = await makeAsker(db, { name: "Meera" });
    const earlier = await makeQuestion(db, meera.id, AFTER_THE_DRAW);
    const chosen = await makeAnswer(db, earlier.id, rohit.id, { decision: "introduce", decidedAt: NOW, readAt: NOW });
    await makeIntroduction(db, chosen, meera.id);
    expect(await send(rohit.id)).toMatchObject({ ok: false, error: "owes_response" });

    expect(await db.select().from(answers).where(eq(answers.questionId, question.id))).toHaveLength(0);
    expect(await noticesTo(db, ananya.id)).toHaveLength(0);
  });
});

describe("deciding on an answer", () => {
  it("keeps it: marks it read, records the decision and the tags", async () => {
    const { db, ananya, answer } = await askedAndAnswered();
    const later = addHours(NOW, 5);

    const result = await decideAnswer(db, ananya.id, answer.id, { decision: "keep", tags: ["funny", "specific"] }, later);

    expect(result).toEqual({ ok: true });
    const saved = await findAnswer(db, answer.id);
    expect(saved.decision).toBe("keep");
    expect(saved.tags).toEqual(["specific", "funny"]);
    expect(saved.readAt?.getTime()).toBe(later.getTime());
    expect(saved.decidedAt?.getTime()).toBe(later.getTime());
  });

  it("tells the writer once that his answer was read, in words that are the same for a keep and a pass", async () => {
    const { db, ananya, rohit, question, answer } = await askedAndAnswered();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const other = await makeAnswer(db, question.id, imran.id);

    await decideAnswer(db, ananya.id, answer.id, { decision: "keep" }, NOW);
    await decideAnswer(db, ananya.id, other.id, { decision: "pass" }, NOW);

    const [toRohit] = await noticesTo(db, rohit.id);
    const [toImran] = await noticesTo(db, imran.id);
    expect(toRohit.subject).toBe("Your answer was read");
    expect({ subject: toImran.subject, body: toImran.body, link: toImran.link }).toEqual({
      subject: toRohit.subject,
      body: toRohit.body,
      link: toRohit.link,
    });
    for (const word of ["Ananya", "kept", "keep", "pass", ananya.id]) {
      expect(toRohit.body).not.toContain(word);
    }
    expect(await eventsOfType(db, "answer_read")).toHaveLength(2);
  });

  it("lets a keep become a pass later, without a second notice and without moving the time it was read", async () => {
    const { db, ananya, rohit, answer } = await kept();
    const later = addDays(NOW, 2);

    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "pass" }, later)).toEqual({ ok: true });

    const saved = await findAnswer(db, answer.id);
    expect(saved.decision).toBe("pass");
    expect(saved.readAt?.getTime()).toBe(NOW.getTime());
    // Only the first decision is dated, so the change moves nothing he can see.
    expect(saved.decidedAt?.getTime()).toBe(NOW.getTime());
    expect(await noticesTo(db, rohit.id)).toHaveLength(1);
    expect(await eventsOfType(db, "answer_read")).toHaveLength(1);
  });

  it("leaves the end date on his Seen-by line where it was when a keep becomes a pass", async () => {
    const { db, ananya, rohit, answer } = await kept();
    const seenBy = async (at: Date) => (await whoCanSeeMe(db, rohit.id, at)).map((line) => line.until?.getTime());
    const before = await seenBy(addDays(NOW, 1));

    await decideAnswer(db, ananya.id, answer.id, { decision: "pass" }, addDays(NOW, 3));

    expect(before).toEqual([addDays(NOW, KEEP_DAYS).getTime()]);
    expect(await seenBy(addDays(NOW, 4))).toEqual(before);
    // And it ends on the same day it always would have.
    expect(await whoCanSeeMe(db, rohit.id, addDays(NOW, KEEP_DAYS))).toEqual([]);
  });

  it("keep_expired: refuses to change a keep once its days have passed, and changes nothing", async () => {
    const { db, ananya, answer } = await kept();

    const refused = await decideAnswer(db, ananya.id, answer.id, { decision: "pass" }, addDays(NOW, KEEP_DAYS));
    expect(refused).toMatchObject({ ok: false, error: "keep_expired" });
    expect(refused.ok ? "" : refused.message).toContain(String(KEEP_DAYS));
    expect(refused.ok ? "" : refused.message).not.toContain("!");
    expect(
      await decideAnswer(db, ananya.id, answer.id, { decision: "keep", tags: ["funny"] }, addDays(NOW, KEEP_DAYS + 1)),
    ).toMatchObject({ ok: false, error: "keep_expired" });

    const saved = await findAnswer(db, answer.id);
    expect(saved.decision).toBe("keep");
    expect(saved.decidedAt?.getTime()).toBe(NOW.getTime());
    expect(saved.tags).toEqual([]);
  });

  it("says a decision may change before the first one and for the days a keep lasts, and not after", () => {
    expect(decisionCanChange(null, NOW)).toBe(true);
    expect(decisionCanChange(NOW, addDays(NOW, KEEP_DAYS - 1))).toBe(true);
    expect(decisionCanChange(NOW, addDays(NOW, KEEP_DAYS))).toBe(false);
  });

  it("does not restart the keeping period when she keeps the same answer again", async () => {
    const { db, ananya, answer } = await kept();

    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "keep" }, addDays(NOW, KEEP_DAYS - 1))).toEqual({
      ok: true,
    });

    const saved = await findAnswer(db, answer.id);
    expect(saved.decidedAt?.getTime()).toBe(NOW.getTime());
    expect(saved.tags).toEqual([]);
  });

  it("leaves the tags alone when a decision arrives without any", async () => {
    const { db, ananya, answer } = await askedAndAnswered();
    await decideAnswer(db, ananya.id, answer.id, { decision: "keep", tags: ["specific"] }, NOW);

    await decideAnswer(db, ananya.id, answer.id, { decision: "pass" }, NOW);

    expect((await findAnswer(db, answer.id)).tags).toEqual(["specific"]);
  });

  it("not_yours: only the person who asked the question may decide", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    const meera = await makeAsker(db, { name: "Meera" });

    expect(await decideAnswer(db, meera.id, answer.id, { decision: "pass" }, NOW)).toMatchObject({
      ok: false,
      error: "not_yours",
    });
    expect(await decideAnswer(db, rohit.id, answer.id, { decision: "keep" }, NOW)).toMatchObject({
      ok: false,
      error: "not_yours",
    });
    for (const noSuchAnswer of [randomUUID(), "not-an-id"]) {
      expect(await decideAnswer(db, ananya.id, noSuchAnswer, { decision: "keep" }, NOW)).toMatchObject({
        ok: false,
        error: "not_yours",
      });
    }
    expect((await findAnswer(db, answer.id)).decision).toBeNull();
    expect(await noticesTo(db, rohit.id)).toHaveLength(0);
  });

  it("already_decided: a pass is final, and so is an introduction", async () => {
    const { db, ananya, question, answer } = await askedAndAnswered();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const introduced = await makeAnswer(db, question.id, imran.id, {
      decision: "introduce",
      decidedAt: NOW,
      readAt: NOW,
    });
    await decideAnswer(db, ananya.id, answer.id, { decision: "pass" }, NOW);

    for (const answerId of [answer.id, introduced.id]) {
      for (const decision of ["keep", "pass"] as const) {
        expect(await decideAnswer(db, ananya.id, answerId, { decision }, NOW)).toMatchObject({
          ok: false,
          error: "already_decided",
        });
      }
    }
    expect((await findAnswer(db, introduced.id)).decision).toBe("introduce");
  });

  it("timed_out: the slot has already gone back to its writer", async () => {
    const { db, ananya, answer } = await askedAndAnswered();
    await db
      .update(answers)
      .set({ createdAt: addDays(NOW, -UNREAD_RETURN_DAYS), slotReturnedAt: NOW })
      .where(eq(answers.id, answer.id));

    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "keep" }, NOW)).toMatchObject({
      ok: false,
      error: "timed_out",
    });
    expect((await findAnswer(db, answer.id)).decision).toBeNull();
  });

  it("bad_decision: introducing herself cannot be done through this door", async () => {
    const { db, ananya, answer } = await askedAndAnswered();

    const sneaky = { decision: "introduce" } as unknown as { decision: "keep" };
    expect(await decideAnswer(db, ananya.id, answer.id, sneaky, NOW)).toMatchObject({
      ok: false,
      error: "bad_decision",
    });
    expect((await findAnswer(db, answer.id)).decision).toBeNull();
  });

  it("bad_tags: only the fixed tags are accepted", async () => {
    const { db, ananya, answer } = await askedAndAnswered();

    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "keep", tags: ["handsome"] }, NOW)).toMatchObject({
      ok: false,
      error: "bad_tags",
    });
    expect((await findAnswer(db, answer.id)).decision).toBeNull();
  });
});

describe("tagging an answer", () => {
  it("turns the tapped tag on, keeps the tags in the list's order, and changes nothing else", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();

    expect(await tagAnswer(db, ananya.id, answer.id, "too_long", NOW)).toEqual({ ok: true, tags: ["too_long"] });
    expect(await tagAnswer(db, ananya.id, answer.id, "generic", NOW)).toEqual({ ok: true, tags: ["generic", "too_long"] });

    const saved = await findAnswer(db, answer.id);
    expect(saved.tags).toEqual(["generic", "too_long"]);
    expect(saved.decision).toBeNull();
    expect(saved.readAt).toBeNull();
    expect(await noticesTo(db, rohit.id)).toHaveLength(0);
  });

  it("turns a tag off when it is tapped again, and leaves the others alone", async () => {
    const { db, ananya, answer } = await askedAndAnswered();
    await tagAnswer(db, ananya.id, answer.id, "specific", NOW);
    await tagAnswer(db, ananya.id, answer.id, "funny", NOW);

    expect(await tagAnswer(db, ananya.id, answer.id, "specific", addDays(NOW, 1))).toEqual({ ok: true, tags: ["funny"] });

    const after = await findAnswer(db, answer.id);
    expect(after.tags).toEqual(["funny"]);
    expect(after.decision).toBeNull();
  });

  it("tags_fixed: once she has kept, passed or introduced herself, a tap changes nothing and says why", async () => {
    const { db, ananya, question, answer } = await askedAndAnswered();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const sameer = await makeAnswerer(db, { name: "Sameer" });
    const passed = await makeAnswer(db, question.id, imran.id);
    const introduced = await makeAnswer(db, question.id, sameer.id, {
      decision: "introduce",
      decidedAt: NOW,
      readAt: NOW,
      tags: ["thoughtful"],
    });
    await decideAnswer(db, ananya.id, answer.id, { decision: "keep", tags: ["specific", "funny"] }, NOW);
    await decideAnswer(db, ananya.id, passed.id, { decision: "pass" }, NOW);

    for (const [answerId, tags] of [
      [answer.id, ["specific", "funny"]],
      [passed.id, []],
      [introduced.id, ["thoughtful"]],
    ] as const) {
      const refused = await tagAnswer(db, ananya.id, answerId, "specific", addDays(NOW, 1));
      expect(refused).toEqual({
        ok: false,
        error: "tags_fixed",
        message: "Your tags on this answer were fixed when you decided on it, so they can no longer change.",
      });
      expect((await findAnswer(db, answerId)).tags).toEqual(tags);
    }
    expect(await eventsOfType(db, "answer_tagged")).toHaveLength(0);
  });

  it("holds the tags she gave before deciding, and fixes them when she decides", async () => {
    const { db, ananya, answer } = await askedAndAnswered();
    await tagAnswer(db, ananya.id, answer.id, "too_long", NOW);

    await decideAnswer(db, ananya.id, answer.id, { decision: "keep" }, addHours(NOW, 1));

    expect((await findAnswer(db, answer.id)).tags).toEqual(["too_long"]);
    expect(await tagAnswer(db, ananya.id, answer.id, "too_long", addHours(NOW, 2))).toMatchObject({
      ok: false,
      error: "tags_fixed",
    });
    expect((await findAnswer(db, answer.id)).tags).toEqual(["too_long"]);
  });

  it("tags_fixed: tags go with her first decision; a later decision may repeat them but not change them", async () => {
    const { db, ananya, answer } = await askedAndAnswered();
    await decideAnswer(db, ananya.id, answer.id, { decision: "keep", tags: ["specific"] }, NOW);

    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "pass", tags: ["funny"] }, addDays(NOW, 1))).toMatchObject({
      ok: false,
      error: "tags_fixed",
    });
    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "keep", tags: [] }, addDays(NOW, 1))).toMatchObject({
      ok: false,
      error: "tags_fixed",
    });
    expect(await findAnswer(db, answer.id)).toMatchObject({ decision: "keep", tags: ["specific"] });

    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "pass", tags: ["specific"] }, addDays(NOW, 1))).toEqual({
      ok: true,
    });
    expect(await findAnswer(db, answer.id)).toMatchObject({ decision: "pass", tags: ["specific"] });
  });

  it("keeps both of two taps sent together, each against the tags as stored", async () => {
    const { db, ananya, answer } = await askedAndAnswered();

    await Promise.all([
      tagAnswer(db, ananya.id, answer.id, "funny", NOW),
      tagAnswer(db, ananya.id, answer.id, "thoughtful", NOW),
    ]);

    expect((await findAnswer(db, answer.id)).tags).toEqual(["funny", "thoughtful"]);
  });

  it("not_yours and bad_tags", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();

    expect(await tagAnswer(db, rohit.id, answer.id, "funny", NOW)).toMatchObject({ ok: false, error: "not_yours" });
    for (const tag of ["rich", "", "funny,specific"]) {
      expect(await tagAnswer(db, ananya.id, answer.id, tag, NOW)).toMatchObject({ ok: false, error: "bad_tags" });
    }
    expect((await findAnswer(db, answer.id)).tags).toEqual([]);
  });
});

describe("pass the rest", () => {
  it("passes every answer she has not decided on, tells each writer it was read, and says how many", async () => {
    const { db, ananya, rohit, question, answer } = await askedAndAnswered();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const sameer = await makeAnswerer(db, { name: "Sameer" });
    const arjun = await makeAnswerer(db, { name: "Arjun" });
    const dev = await makeAnswerer(db, { name: "Dev" });
    const undecided = await makeAnswer(db, question.id, imran.id);
    const keptOne = await makeAnswer(db, question.id, sameer.id, { decision: "keep", decidedAt: NOW, readAt: NOW });
    const introduced = await makeAnswer(db, question.id, arjun.id, {
      decision: "introduce",
      decidedAt: NOW,
      readAt: NOW,
    });
    const timedOut = await makeAnswer(db, question.id, dev.id, {
      createdAt: addDays(NOW, -UNREAD_RETURN_DAYS),
      slotReturnedAt: NOW,
    });
    const later = addHours(NOW, 2);

    expect(await passTheRest(db, ananya.id, question.id, later)).toEqual({ ok: true, passed: 2 });

    expect((await findAnswer(db, answer.id)).decision).toBe("pass");
    expect((await findAnswer(db, undecided.id)).decision).toBe("pass");
    expect((await findAnswer(db, undecided.id)).readAt?.getTime()).toBe(later.getTime());
    expect((await findAnswer(db, keptOne.id)).decision).toBe("keep");
    expect((await findAnswer(db, introduced.id)).decision).toBe("introduce");
    expect((await findAnswer(db, timedOut.id)).decision).toBeNull();

    expect((await noticesTo(db, rohit.id)).map((notice) => notice.subject)).toEqual(["Your answer was read"]);
    expect((await noticesTo(db, imran.id)).map((notice) => notice.subject)).toEqual(["Your answer was read"]);
    expect(await noticesTo(db, sameer.id)).toHaveLength(0);
    expect(await noticesTo(db, dev.id)).toHaveLength(0);

    // Nothing is left to pass.
    expect(await passTheRest(db, ananya.id, question.id, later)).toEqual({ ok: true, passed: 0 });
  });

  it("not_yours: it works only on her own question", async () => {
    const { db, rohit, question, answer } = await askedAndAnswered();
    const meera = await makeAsker(db, { name: "Meera" });

    expect(await passTheRest(db, meera.id, question.id, NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect(await passTheRest(db, rohit.id, question.id, NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect(await passTheRest(db, meera.id, "not-an-id", NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect((await findAnswer(db, answer.id)).decision).toBeNull();
  });
});

describe("the one follow-up question", () => {
  it("can be asked on an answer she is keeping, and tells the writer without saying who asked", async () => {
    const { db, ananya, rohit, answer } = await kept();
    const later = addDays(NOW, 1);

    expect(await askFollowup(db, ananya.id, answer.id, "  What happened   next? ", later)).toEqual({ ok: true });

    const saved = await findAnswer(db, answer.id);
    expect(saved.followupText).toBe("What happened next?");
    expect(saved.followupAskedAt?.getTime()).toBe(later.getTime());
    const notices = await noticesTo(db, rohit.id);
    expect(notices.map((notice) => notice.subject)).toEqual([
      "Your answer was read",
      "A follow-up question on your answer",
    ]);
    expect(notices[1].body).toContain(String(FOLLOWUP_REPLY_HOURS));
    expect(notices[1].body).not.toContain("Ananya");
    expect(notices[1].body).not.toContain(ananya.id);
  });

  it("not_yours: only the asker of that question", async () => {
    const { db, rohit, answer } = await kept();
    const meera = await makeAsker(db, { name: "Meera" });

    expect(await askFollowup(db, meera.id, answer.id, "What happened next?", NOW)).toMatchObject({
      ok: false,
      error: "not_yours",
    });
    expect(await askFollowup(db, rohit.id, answer.id, "What happened next?", NOW)).toMatchObject({
      ok: false,
      error: "not_yours",
    });
  });

  it("not_kept: the answer is undecided, passed, or was kept too long ago", async () => {
    const { db, ananya, question, answer } = await askedAndAnswered();
    expect(await askFollowup(db, ananya.id, answer.id, "What happened next?", NOW)).toMatchObject({
      ok: false,
      error: "not_kept",
    });

    await decideAnswer(db, ananya.id, answer.id, { decision: "keep" }, NOW);
    expect(await askFollowup(db, ananya.id, answer.id, "What happened next?", addDays(NOW, KEEP_DAYS))).toMatchObject({
      ok: false,
      error: "not_kept",
    });

    const imran = await makeAnswerer(db, { name: "Imran" });
    const passed = await makeAnswer(db, question.id, imran.id, { decision: "pass", decidedAt: NOW, readAt: NOW });
    expect(await askFollowup(db, ananya.id, passed.id, "What happened next?", NOW)).toMatchObject({
      ok: false,
      error: "not_kept",
    });
  });

  it("blocked: refused with the one vague sentence an introduction gets, after a block either way or once he is away", async () => {
    const refusals: unknown[] = [];
    for (const what of ["she blocked him", "he blocked her", "he is suspended"] as const) {
      const { db, ananya, rohit, answer } = await kept();
      if (what === "she blocked him") await db.insert(blocks).values({ blockerId: ananya.id, blockedId: rohit.id, at: NOW });
      if (what === "he blocked her") await db.insert(blocks).values({ blockerId: rohit.id, blockedId: ananya.id, at: NOW });
      if (what === "he is suspended") await db.update(members).set({ status: "suspended" }).where(eq(members.userId, rohit.id));

      const refused = await askFollowup(db, ananya.id, answer.id, "What happened next?", NOW);
      expect(refused).toEqual({ ok: false, error: "blocked", message: CANNOT_MEET_MESSAGE });
      refusals.push(refused);
      expect((await findAnswer(db, answer.id)).followupText).toBeNull();
      expect((await noticesTo(db, rohit.id)).map((notice) => notice.subject)).toEqual(["Your answer was read"]);
    }
    // The same words whichever it was.
    expect(new Set(refusals.map((refusal) => JSON.stringify(refusal))).size).toBe(1);
  });

  it("already_asked: one follow-up per answer", async () => {
    const { db, ananya, answer } = await kept();
    await askFollowup(db, ananya.id, answer.id, "What happened next?", NOW);

    expect(await askFollowup(db, ananya.id, answer.id, "And after that?", NOW)).toMatchObject({
      ok: false,
      error: "already_asked",
    });
    expect((await findAnswer(db, answer.id)).followupText).toBe("What happened next?");
  });

  it("bad_text: too short, too long, or carrying contact details", async () => {
    const { db, ananya, answer } = await kept();

    for (const text of ["Why?", "why ".repeat(FOLLOWUP_MAX_CHARS), "Shall we talk on 98765 43210 instead?"]) {
      expect(await askFollowup(db, ananya.id, answer.id, text, NOW)).toMatchObject({ ok: false, error: "bad_text" });
    }
    expect((await findAnswer(db, answer.id)).followupText).toBeNull();
  });
});

describe("replying to a follow-up", () => {
  async function followedUp() {
    const situation = await kept();
    await askFollowup(situation.db, situation.ananya.id, situation.answer.id, "What happened next?", NOW);
    return situation;
  }

  it("saves his reply, tells the asker, and uses none of his allowance", async () => {
    const { db, ananya, rohit, answer } = await followedUp();
    const usedBefore = await answersUsedThisWeek(db, rohit.id, NOW);
    const later = addHours(NOW, FOLLOWUP_REPLY_HOURS);

    expect(await replyToFollowup(db, rohit.id, answer.id, "  I kept the diary.  ", later)).toEqual({ ok: true });

    const saved = await findAnswer(db, answer.id);
    expect(saved.followupReply).toBe("I kept the diary.");
    expect(saved.followupRepliedAt?.getTime()).toBe(later.getTime());
    expect(await answersUsedThisWeek(db, rohit.id, later)).toBe(usedBefore);
    expect(await db.select().from(answers)).toHaveLength(1);
    expect((await noticesTo(db, ananya.id)).map((notice) => notice.subject)).toEqual(["A reply to your follow-up"]);
  });

  it("not_yours: only the writer of the answer", async () => {
    const { db, ananya, answer } = await followedUp();
    const imran = await makeAnswerer(db, { name: "Imran" });

    expect(await replyToFollowup(db, imran.id, answer.id, "Let me answer that.", NOW)).toMatchObject({
      ok: false,
      error: "not_yours",
    });
    expect(await replyToFollowup(db, ananya.id, answer.id, "Let me answer that.", NOW)).toMatchObject({
      ok: false,
      error: "not_yours",
    });
    expect(await replyToFollowup(db, imran.id, randomUUID(), "Let me answer that.", NOW)).toMatchObject({
      ok: false,
      error: "not_yours",
    });
  });

  it("nothing_to_reply_to: no follow-up was asked, or he has already replied", async () => {
    const { db, rohit, answer } = await kept();
    expect(await replyToFollowup(db, rohit.id, answer.id, "I kept the diary.", NOW)).toMatchObject({
      ok: false,
      error: "nothing_to_reply_to",
    });

    const second = await followedUp();
    await replyToFollowup(second.db, second.rohit.id, second.answer.id, "I kept the diary.", NOW);
    expect(await replyToFollowup(second.db, second.rohit.id, second.answer.id, "And one more thing.", NOW)).toMatchObject(
      { ok: false, error: "nothing_to_reply_to" },
    );
    expect((await findAnswer(second.db, second.answer.id)).followupReply).toBe("I kept the diary.");
  });

  it("too_late: the time for replying has passed", async () => {
    const { db, rohit, answer } = await followedUp();

    expect(
      await replyToFollowup(db, rohit.id, answer.id, "I kept the diary.", addHours(NOW, FOLLOWUP_REPLY_HOURS + 1)),
    ).toMatchObject({ ok: false, error: "too_late" });
    expect((await findAnswer(db, answer.id)).followupReply).toBeNull();
  });

  it("bad_text: empty, too long, or carrying contact details", async () => {
    const { db, rohit, answer } = await followedUp();

    for (const text of ["   ", "word ".repeat(ANSWER_MAX_CHARS), "Call me on 98765 43210 and I will tell you."]) {
      expect(await replyToFollowup(db, rohit.id, answer.id, text, NOW)).toMatchObject({ ok: false, error: "bad_text" });
    }
    expect((await findAnswer(db, answer.id)).followupReply).toBeNull();
  });

  it.each(["she blocked him", "he blocked her"] as const)(
    "is still accepted after %s, but she is not told and is never shown it",
    async (what) => {
      const { db, ananya, rohit, question, answer } = await followedUp();
      const [blockerId, blockedId] = what === "she blocked him" ? [ananya.id, rohit.id] : [rohit.id, ananya.id];
      await db.insert(blocks).values({ blockerId, blockedId, at: NOW });

      expect(await replyToFollowup(db, rohit.id, answer.id, "I kept the diary.", addHours(NOW, 1))).toEqual({ ok: true });
      expect((await findAnswer(db, answer.id)).followupReply).toBe("I kept the diary.");

      expect(await noticesTo(db, ananya.id)).toHaveLength(0);
      const view = await getQuestionForAsker(db, ananya.id, question.id, addHours(NOW, 2));
      const shown = view!.answers.find((item) => item.answerId === answer.id)!;
      expect(shown.followup).toMatchObject({ text: "What happened next?", reply: null, repliedAt: null });
      expect(JSON.stringify(view)).not.toContain("I kept the diary.");
    },
  );

  it("is shown to her when nobody has blocked anybody", async () => {
    const { db, ananya, rohit, question, answer } = await followedUp();
    await replyToFollowup(db, rohit.id, answer.id, "I kept the diary.", addHours(NOW, 1));

    const view = await getQuestionForAsker(db, ananya.id, question.id, addHours(NOW, 2));
    expect(view!.answers.find((item) => item.answerId === answer.id)!.followup).toMatchObject({
      reply: "I kept the diary.",
      repliedAt: addHours(NOW, 1),
    });
  });

  it("is still accepted after she has passed, so that a refusal cannot tell him he was passed", async () => {
    const { db, ananya, rohit, answer } = await followedUp();
    await decideAnswer(db, ananya.id, answer.id, { decision: "pass" }, addHours(NOW, 1));

    expect(await replyToFollowup(db, rohit.id, answer.id, "I kept the diary.", addHours(NOW, 2))).toEqual({ ok: true });
    // She has moved on, so she is not sent a notice about it.
    expect(await noticesTo(db, ananya.id)).toHaveLength(0);
  });
});

describe("his own answers", () => {
  it("are newest first, each in one of its states", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const ask = () => makeQuestion(db, ananya.id, AFTER_THE_DRAW);

    const waiting = await makeAnswer(db, (await ask()).id, rohit.id, { createdAt: addHours(NOW, -1) });
    const read = await makeAnswer(db, (await ask()).id, rohit.id, {
      createdAt: addHours(NOW, -2),
      decision: "pass",
      decidedAt: NOW,
      readAt: NOW,
    });
    const notReadInTime = await makeAnswer(db, (await ask()).id, rohit.id, {
      createdAt: addDays(NOW, -8),
      slotReturnedAt: NOW,
    });
    const introduced = await makeAnswer(db, (await ask()).id, rohit.id, {
      createdAt: addDays(NOW, -9),
      decision: "introduce",
      decidedAt: NOW,
      readAt: NOW,
    });
    const introduction = await makeIntroduction(db, introduced, ananya.id, { status: "open" });
    // He took this one back, after she had kept it.
    const takenBack = await makeAnswer(db, (await ask()).id, rohit.id, {
      createdAt: addDays(NOW, -10),
      decision: "keep",
      decidedAt: addDays(NOW, -9),
      readAt: addDays(NOW, -9),
      slotReturnedAt: NOW,
    });

    const list = await myAnswers(db, rohit.id, NOW);

    expect(list.map((item) => [item.answerId, item.state, item.introductionId])).toEqual([
      [waiting.id, "waiting", null],
      [read.id, "read", null],
      [notReadInTime.id, "not_read_in_time", null],
      [introduced.id, "introduced", introduction.id],
      [takenBack.id, "taken_back", null],
    ]);
    expect(list[0]).toStrictEqual({
      answerId: waiting.id,
      questionText: "What did you learn about money from the home you grew up in?",
      text: waiting.text,
      createdAt: waiting.createdAt,
      state: "waiting",
      followup: null,
      introductionId: null,
    });
    expect(await myAnswers(db, ananya.id, NOW)).toEqual([]);
  });

  it("look exactly the same whether she kept or passed, and say nothing about her", async () => {
    const { db, ananya, rohit, question, answer } = await askedAndAnswered();
    const second = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
    const other = await makeAnswer(db, second.id, rohit.id);
    await decideAnswer(db, ananya.id, answer.id, { decision: "keep", tags: ["specific"] }, NOW);
    await decideAnswer(db, ananya.id, other.id, { decision: "pass", tags: ["generic"] }, NOW);

    const list = await myAnswers(db, rohit.id, addDays(NOW, 1));
    const keptOne = list.find((item) => item.answerId === answer.id)!;
    const passedOne = list.find((item) => item.answerId === other.id)!;

    expect(keptOne.state).toBe("read");
    expect({ ...passedOne, answerId: keptOne.answerId }).toStrictEqual(keptOne);
    expect(Object.keys(keptOne).sort()).toEqual(
      ["answerId", "createdAt", "followup", "introductionId", "questionText", "state", "text"].sort(),
    );
    const everything = JSON.stringify(list);
    for (const secret of [
      ananya.id,
      ananya.name,
      ananya.email,
      ananya.memberCode,
      question.id,
      "keep",
      "pass",
      "decision",
      "specific",
      "generic",
      "decidedAt",
      "readAt",
    ]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("show a follow-up with the time by which he must reply", async () => {
    const { db, ananya, rohit, answer } = await kept();
    await askFollowup(db, ananya.id, answer.id, "What happened next?", NOW);

    const [mine] = await myAnswers(db, rohit.id, NOW);
    expect(mine.followup).toStrictEqual({
      text: "What happened next?",
      askedAt: NOW,
      reply: null,
      repliedAt: null,
      replyDueAt: addHours(NOW, FOLLOWUP_REPLY_HOURS),
    });

    await replyToFollowup(db, rohit.id, answer.id, "I kept the diary.", addHours(NOW, 3));
    const [after] = await myAnswers(db, rohit.id, addHours(NOW, 4));
    expect(after.followup).toMatchObject({ reply: "I kept the diary.", repliedAt: addHours(NOW, 3) });
    expect(after.state).toBe("read");
  });
});

describe("returning the slot of an answer that was not read in time", () => {
  it("returns only answers that have waited too long without a decision, and tells their writers", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const imran = await makeAnswerer(db, { name: "Imran" });
    const sameer = await makeAnswerer(db, { name: "Sameer" });
    const arjun = await makeAnswerer(db, { name: "Arjun" });
    const question = await makeQuestion(db, ananya.id);
    const overdue = await makeAnswer(db, question.id, rohit.id);
    const keptOne = await makeAnswer(db, question.id, imran.id, { decision: "keep", decidedAt: NOW, readAt: NOW });
    const recent = await makeAnswer(db, question.id, sameer.id, { createdAt: addDays(NOW, 3) });
    const alreadyBack = await makeAnswer(db, question.id, arjun.id, { slotReturnedAt: addDays(NOW, 1) });

    expect(await returnUnreadSlots(db, addDays(NOW, UNREAD_RETURN_DAYS - 1))).toBe(0);

    const later = addDays(NOW, UNREAD_RETURN_DAYS);
    expect(await returnUnreadSlots(db, later)).toBe(1);

    expect((await findAnswer(db, overdue.id)).slotReturnedAt?.getTime()).toBe(later.getTime());
    expect((await findAnswer(db, keptOne.id)).slotReturnedAt).toBeNull();
    expect((await findAnswer(db, recent.id)).slotReturnedAt).toBeNull();
    expect((await findAnswer(db, alreadyBack.id)).slotReturnedAt?.getTime()).toBe(addDays(NOW, 1).getTime());

    const notices = await noticesTo(db, rohit.id);
    expect(notices.map((notice) => notice.subject)).toEqual(["Your answer was not read in time"]);
    expect(notices[0].body).not.toContain("Ananya");
    expect(notices[0].createdAt.getTime()).toBe(later.getTime());
    expect(await noticesTo(db, arjun.id)).toHaveLength(0);

    // His own list says so, and she can no longer decide on it.
    expect((await myAnswers(db, rohit.id, later))[0].state).toBe("not_read_in_time");
    expect(await decideAnswer(db, ananya.id, overdue.id, { decision: "keep" }, later)).toMatchObject({
      ok: false,
      error: "timed_out",
    });

    // Running it again finds nothing new.
    expect(await returnUnreadSlots(db, later)).toBe(0);
  });
});

describe("an answer whose days are up, before the job has written its slot back", () => {
  async function waitedTooLong() {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const question = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -UNREAD_RETURN_DAYS - 1) });
    const answer = await makeAnswer(db, question.id, rohit.id, { createdAt: addDays(NOW, -UNREAD_RETURN_DAYS) });
    return { db, ananya, rohit, question, answer };
  }

  it("is not read in time for both of them: she can no longer decide on it, tag it or pass it", async () => {
    const { db, ananya, rohit, question, answer } = await waitedTooLong();
    expect((await findAnswer(db, answer.id)).slotReturnedAt).toBeNull();

    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "keep" }, NOW)).toMatchObject({
      ok: false,
      error: "timed_out",
      message: expect.stringContaining("not read in time"),
    });
    expect(await tagAnswer(db, ananya.id, answer.id, "funny", NOW)).toMatchObject({ ok: false, error: "timed_out" });
    expect(await passTheRest(db, ananya.id, question.id, NOW)).toEqual({ ok: true, passed: 0 });
    expect(await findAnswer(db, answer.id)).toMatchObject({ decision: null, readAt: null, tags: [] });
    expect(await noticesTo(db, rohit.id)).toHaveLength(0);

    expect((await myAnswers(db, rohit.id, NOW))[0].state).toBe("not_read_in_time");
    // An hour earlier it was still waiting to be read.
    expect((await myAnswers(db, rohit.id, addHours(NOW, -1)))[0].state).toBe("waiting");
  });
});

describe("a suspended member", () => {
  it("cannot decide, tag, pass the rest or ask a follow-up as an asker, and nobody is told anything", async () => {
    const { db, ananya, rohit, question, answer } = await kept();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const other = await makeAnswer(db, question.id, imran.id);
    await db.update(members).set({ status: "suspended" }).where(eq(members.userId, ananya.id));

    const results = [
      await decideAnswer(db, ananya.id, other.id, { decision: "pass" }, NOW),
      await tagAnswer(db, ananya.id, other.id, "funny", NOW),
      await passTheRest(db, ananya.id, question.id, NOW),
      await askFollowup(db, ananya.id, answer.id, "What happened next?", NOW),
    ];
    for (const result of results) expect(result).toMatchObject({ ok: false, error: "suspended" });

    expect(await findAnswer(db, other.id)).toMatchObject({ decision: null, tags: [] });
    expect((await findAnswer(db, answer.id)).followupText).toBeNull();
    expect(await noticesTo(db, imran.id)).toHaveLength(0);
    expect((await noticesTo(db, rohit.id)).map((notice) => notice.subject)).toEqual(["Your answer was read"]);
  });

  it("cannot reply to a follow-up as an answerer, and she is told nothing", async () => {
    const { db, ananya, rohit, answer } = await kept();
    await askFollowup(db, ananya.id, answer.id, "What happened next?", NOW);
    await db.update(members).set({ status: "suspended" }).where(eq(members.userId, rohit.id));

    expect(await replyToFollowup(db, rohit.id, answer.id, "I kept the diary.", addHours(NOW, 1))).toMatchObject({
      ok: false,
      error: "suspended",
    });
    expect((await findAnswer(db, answer.id)).followupReply).toBeNull();
    expect(await noticesTo(db, ananya.id)).toHaveLength(0);
  });

  it("is not a paused one: pausing is a choice not to be seen, not a sanction, so she can still pass the rest", async () => {
    const { db, ananya, question } = await askedAndAnswered();
    await db.update(members).set({ status: "paused" }).where(eq(members.userId, ananya.id));

    expect(await passTheRest(db, ananya.id, question.id, NOW)).toEqual({ ok: true, passed: 1 });
  });
});

describe("a follow-up and the time left on a keep", () => {
  it("too_late: is no longer offered once less time is left to introduce herself than a reply may take", async () => {
    const { db, ananya, answer } = await kept();
    const keptUntil = addDays(NOW, KEEP_DAYS);

    const tooLate = addHours(keptUntil, -FOLLOWUP_REPLY_HOURS);
    expect(await askFollowup(db, ananya.id, answer.id, "What happened next?", tooLate)).toMatchObject({
      ok: false,
      error: "too_late",
    });
    expect((await findAnswer(db, answer.id)).followupText).toBeNull();

    const justInTime = addHours(keptUntil, -FOLLOWUP_REPLY_HOURS - 1);
    expect(await askFollowup(db, ananya.id, answer.id, "What happened next?", justInTime)).toEqual({ ok: true });
  });
});
