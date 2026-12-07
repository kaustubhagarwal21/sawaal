import { randomUUID } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { describe, expect, it } from "vitest";

import {
  INTRODUCTION_FEE_INR,
  KEEP_DAYS,
  MAX_INTRODUCTIONS_PER_QUESTION,
  NO_RESPONSE_LOCKOUT_DAYS,
  OPENING_LINE_MAX_CHARS,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  RESPONSE_WINDOW_HOURS,
  UNREAD_RETURN_DAYS,
} from "@/config/rules";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { answers, blocks, events, introductions, members, messages, orders, outbox } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { inBothWorlds, whatImranSees } from "../../test/two-worlds";
import { decideAnswer } from "./answers";
import { addToAvoidList } from "./avoid";
import { sendMessage } from "./chat";
import {
  DEFAULT_OPENING_LINE,
  END_REASON_MAX_CHARS,
  closeIntroduction,
  getIntroductionFor,
  introduce,
  markMet,
  myIntroductions,
  respondYes,
  settleLapses,
  stepBack,
  withdraw,
} from "./introductions";
import { settleRefunds } from "./payments";
import { REFUND_REASONS } from "./refunds";
import { blockMember } from "./safety";

const FREE_OR_PAID = { useWaiver: false, simulatePayment: "success" } as const;

/** Ananya asks, Rohit answers. Nothing has been decided. */
async function askedAndAnswered() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya", email: "ananya@example.com" });
  const rohit = await makeAnswerer(db, { name: "Rohit", email: "rohit@example.com" });
  const question = await makeQuestion(db, ananya.id);
  const answer = await makeAnswer(db, question.id, rohit.id);
  return { db, ananya, rohit, question, answer };
}

/** The same, and she has introduced herself to him at NOW. */
async function introduced(openingLine = "") {
  const world = await askedAndAnswered();
  const result = await introduce(world.db, world.ananya.id, world.answer.id, openingLine, NOW);
  if (!result.ok) throw new Error(result.message);
  return { ...world, introductionId: result.introductionId };
}

/** The same, and he has said yes at NOW (his first, so it cost nothing). */
async function talking() {
  const world = await introduced();
  const yes = await respondYes(world.db, world.rohit.id, world.introductionId, FREE_OR_PAID, NOW);
  if (!yes.ok) throw new Error(yes.message);
  return world;
}

/** A different asker introduces herself to the same man. Returns the new introduction's id. */
async function anotherIntroductionTo(db: Db, answererId: string, at: Date): Promise<{ id: string; askerId: string }> {
  const asker = await makeAsker(db);
  const question = await makeQuestion(db, asker.id);
  const answer = await makeAnswer(db, question.id, answererId);
  const result = await introduce(db, asker.id, answer.id, "", at);
  if (!result.ok) throw new Error(result.message);
  return { id: result.introductionId, askerId: asker.id };
}

/**
 * A second introduction to the same man, after his free first: he says yes at
 * NOW and pays. `sheWritesAt` is when she writes after his yes, or null if
 * she never does.
 */
async function paidSecondIntroduction(db: Db, answererId: string, options: { sheWritesAt: Date | null }) {
  const second = await anotherIntroductionTo(db, answererId, NOW);
  const yes = await respondYes(db, answererId, second.id, FREE_OR_PAID, NOW);
  if (!yes.ok || yes.feeBasis !== "paid") throw new Error("Expected a paid yes.");
  if (options.sheWritesAt !== null) {
    await db
      .insert(messages)
      .values({ introductionId: second.id, senderId: second.askerId, body: "Hello.", createdAt: options.sheWritesAt });
  }
  return second;
}

async function introductionRow(db: Db, id: string) {
  const [row] = await db.select().from(introductions).where(eq(introductions.id, id));
  return row;
}

/** The notices one member has been sent, oldest first. */
async function noticesTo(db: Db, userId: string) {
  return db.select().from(outbox).where(eq(outbox.toUserId, userId)).orderBy(asc(outbox.id));
}

describe("introducing yourself", () => {
  it("offers the introduction, decides the answer and starts the conversation with her line", async () => {
    const { db, ananya, rohit, question, answer } = await askedAndAnswered();

    const result = await introduce(db, ananya.id, answer.id, "  Your steel box made me   laugh. ", NOW);
    if (!result.ok) throw new Error(result.message);

    const row = await introductionRow(db, result.introductionId);
    expect(row).toMatchObject({
      answerId: answer.id,
      questionId: question.id,
      askerId: ananya.id,
      answererId: rohit.id,
      openingLine: "Your steel box made me laugh.",
      status: "offered",
      respondedAt: null,
      feeBasis: null,
    });
    expect(row.createdAt.getTime()).toBe(NOW.getTime());

    const [decided] = await db.select().from(answers).where(eq(answers.id, answer.id));
    expect(decided.decision).toBe("introduce");
    expect(decided.decidedAt?.getTime()).toBe(NOW.getTime());
    expect(decided.readAt?.getTime()).toBe(NOW.getTime());

    const thread = await db.select().from(messages);
    expect(thread).toHaveLength(1);
    expect(thread[0]).toMatchObject({ senderId: ananya.id, body: "Your steel box made me laugh." });
    expect(thread[0].createdAt.getTime()).toBe(NOW.getTime());
  });

  it("tells him his answer was read and how long he has, without naming her, and counts both", async () => {
    const { db, ananya, rohit, answer, introductionId } = await introduced();

    const notices = await noticesTo(db, rohit.id);
    expect(notices.map((notice) => notice.subject)).toEqual([
      "Your answer was read",
      "Someone has introduced themselves to you",
    ]);
    // The read notice is word for word the one a keep or a pass sends.
    expect(notices[0].body).toContain("what a reader decides is never shown");
    expect(notices[1].body).toContain(`${RESPONSE_WINDOW_HOURS} hours`);
    for (const notice of notices) {
      expect(notice.subject + notice.body).not.toContain("Ananya");
      expect(notice.createdAt.getTime()).toBe(NOW.getTime());
    }

    const logged = await db.select().from(events).orderBy(asc(events.id));
    expect(logged.map((event) => event.type)).toEqual(["answer_read", "introduced"]);
    expect(logged[0]).toMatchObject({ userId: ananya.id, meta: { answerId: answer.id } });
    expect(logged[1]).toMatchObject({ userId: ananya.id, meta: { introductionId } });
  });

  it("sends no second read notice for an answer she had already kept", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    await db.update(answers).set({ decision: "keep", decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));

    expect((await introduce(db, ananya.id, answer.id, "", addHours(NOW, 1))).ok).toBe(true);
    expect((await noticesTo(db, rohit.id)).map((notice) => notice.subject)).toEqual([
      "Someone has introduced themselves to you",
    ]);
  });

  it("holds the answer and looks again, so a pass landing first is never overwritten by an introduction", async () => {
    const { db, ananya, answer } = await askedAndAnswered();

    const [introducing, passing] = await Promise.all([
      introduce(db, ananya.id, answer.id, "", NOW),
      decideAnswer(db, ananya.id, answer.id, { decision: "pass" }, NOW),
    ]);

    // Exactly one of the two decisions stands, and the row says which.
    expect([introducing.ok, passing.ok].filter(Boolean)).toHaveLength(1);
    const [row] = await db.select().from(answers).where(eq(answers.id, answer.id));
    expect(row.decision).toBe(introducing.ok ? "introduce" : "pass");
    expect(await db.select().from(introductions)).toHaveLength(introducing.ok ? 1 : 0);
  });

  it("uses the ready-made line when she writes none", async () => {
    const { db, introductionId } = await introduced("   ");
    expect((await introductionRow(db, introductionId)).openingLine).toBe(DEFAULT_OPENING_LINE);
  });

  it("keeps the time the answer was first read, if she had already read it", async () => {
    const { db, ananya, answer } = await askedAndAnswered();
    const readEarlier = addDays(NOW, -2);
    await db.update(answers).set({ decision: "keep", decidedAt: readEarlier, readAt: readEarlier }).where(eq(answers.id, answer.id));

    expect((await introduce(db, ananya.id, answer.id, "", NOW)).ok).toBe(true);
    const [decided] = await db.select().from(answers).where(eq(answers.id, answer.id));
    expect(decided.readAt?.getTime()).toBe(readEarlier.getTime());
    expect(decided.decidedAt?.getTime()).toBe(NOW.getTime());
  });

  it("refuses an answer that was not written to her own question", async () => {
    const { db, answer } = await askedAndAnswered();
    const meera = await makeAsker(db, { name: "Meera" });

    expect(await introduce(db, meera.id, answer.id, "", NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect(await introduce(db, meera.id, randomUUID(), "", NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect(await db.select().from(introductions)).toEqual([]);
  });

  it("refuses an answer she has already passed on or already introduced herself for", async () => {
    const { db, ananya, question, answer } = await askedAndAnswered();
    const imran = await makeAnswerer(db);
    const passed = await makeAnswer(db, question.id, imran.id, { decision: "pass", decidedAt: NOW, readAt: NOW });

    expect(await introduce(db, ananya.id, passed.id, "", NOW)).toMatchObject({ error: "already_decided" });

    expect((await introduce(db, ananya.id, answer.id, "", NOW)).ok).toBe(true);
    expect(await introduce(db, ananya.id, answer.id, "", NOW)).toMatchObject({ error: "already_decided" });
    expect(await db.select().from(introductions)).toHaveLength(1);
  });

  it(`lets a kept answer lead to an introduction for ${KEEP_DAYS} days and no longer`, async () => {
    const { db, ananya, answer } = await askedAndAnswered();
    await db.update(answers).set({ decision: "keep", decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));

    expect(await introduce(db, ananya.id, answer.id, "", addDays(NOW, KEEP_DAYS))).toMatchObject({ error: "keep_expired" });
    expect((await introduce(db, ananya.id, answer.id, "", addHours(addDays(NOW, KEEP_DAYS), -1))).ok).toBe(true);
  });

  it("refuses an answer that timed out unread", async () => {
    const { db, ananya, answer } = await askedAndAnswered();
    await db
      .update(answers)
      .set({ createdAt: addDays(NOW, -UNREAD_RETURN_DAYS), slotReturnedAt: NOW })
      .where(eq(answers.id, answer.id));

    expect(await introduce(db, ananya.id, answer.id, "", NOW)).toMatchObject({ error: "timed_out" });
  });

  it(`refuses an answer left undecided for ${UNREAD_RETURN_DAYS} days before the job has marked it returned`, async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    // Every other path already treats it as gone back unread (wentBackUnread),
    // and he has been told so; nothing has written slotReturnedAt yet.
    const goneBack = addDays(answer.createdAt, UNREAD_RETURN_DAYS);

    expect(await introduce(db, ananya.id, answer.id, "", goneBack)).toMatchObject({ ok: false, error: "timed_out" });
    expect(await db.select().from(introductions)).toEqual([]);
    const [untouched] = await db.select().from(answers).where(eq(answers.id, answer.id));
    expect(untouched).toMatchObject({ decision: null, decidedAt: null, readAt: null, slotReturnedAt: null });
    expect(await noticesTo(db, rohit.id)).toEqual([]);

    // A moment earlier it could still lead to one.
    expect((await introduce(db, ananya.id, answer.id, "", addHours(goneBack, -1))).ok).toBe(true);
  });

  it.each([
    ["has not been verified", { verification: "none", verifiedAt: null }],
    ["has paused her profile", { status: "paused" }],
    ["has been suspended", { status: "suspended" }],
    ["is hidden while a report is reviewed", { hiddenPendingReview: true }],
  ] as const)("refuses an asker who %s", async (_, change) => {
    const { db, ananya, answer } = await askedAndAnswered();
    await db.update(members).set(change).where(eq(members.userId, ananya.id));

    expect(await introduce(db, ananya.id, answer.id, "", NOW)).toMatchObject({ error: "not_allowed" });
    expect(await db.select().from(introductions)).toEqual([]);
  });

  it("refuses when either has blocked the other", async () => {
    const first = await askedAndAnswered();
    await first.db.insert(blocks).values({ blockerId: first.ananya.id, blockedId: first.rohit.id, at: NOW });
    expect(await introduce(first.db, first.ananya.id, first.answer.id, "", NOW)).toMatchObject({ error: "blocked" });

    const second = await askedAndAnswered();
    await second.db.insert(blocks).values({ blockerId: second.rohit.id, blockedId: second.ananya.id, at: NOW });
    expect(await introduce(second.db, second.ananya.id, second.answer.id, "", NOW)).toMatchObject({ error: "blocked" });
  });

  it("refuses, in the same words, when he has put her on his avoid list or is no longer here", async () => {
    const listed = await askedAndAnswered();
    await addToAvoidList(listed.db, listed.rohit.id, ["ananya@example.com"], NOW);
    const first = await introduce(listed.db, listed.ananya.id, listed.answer.id, "", NOW);

    const gone = await askedAndAnswered();
    await gone.db.update(members).set({ status: "suspended" }).where(eq(members.userId, gone.rohit.id));
    const second = await introduce(gone.db, gone.ananya.id, gone.answer.id, "", NOW);

    const blocked = await askedAndAnswered();
    await blocked.db.insert(blocks).values({ blockerId: blocked.rohit.id, blockedId: blocked.ananya.id, at: NOW });
    const third = await introduce(blocked.db, blocked.ananya.id, blocked.answer.id, "", NOW);

    // She must not be able to tell which of the three it was.
    expect(first).toMatchObject({ ok: false, error: "blocked" });
    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });

  it("refuses an opening line that is too long or carries contact details", async () => {
    const { db, ananya, answer } = await askedAndAnswered();

    expect(await introduce(db, ananya.id, answer.id, "x".repeat(OPENING_LINE_MAX_CHARS + 1), NOW)).toMatchObject({
      error: "bad_text",
    });
    expect(await introduce(db, ananya.id, answer.id, "Call me on 98765 43210", NOW)).toMatchObject({ error: "bad_text" });
    expect(await introduce(db, ananya.id, answer.id, "I am on insta.com/ananya", NOW)).toMatchObject({ error: "bad_text" });
    expect(await db.select().from(introductions)).toEqual([]);

    expect((await introduce(db, ananya.id, answer.id, "x".repeat(OPENING_LINE_MAX_CHARS), NOW)).ok).toBe(true);
  });

  it(`allows at most ${MAX_INTRODUCTIONS_PER_QUESTION} introductions from one question`, async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const question = await makeQuestion(db, ananya.id);
    const written = [];
    for (let n = 0; n < MAX_INTRODUCTIONS_PER_QUESTION + 1; n += 1) {
      const man = await makeAnswerer(db);
      written.push(await makeAnswer(db, question.id, man.id));
    }

    for (const answer of written.slice(0, MAX_INTRODUCTIONS_PER_QUESTION)) {
      expect((await introduce(db, ananya.id, answer.id, "", NOW)).ok).toBe(true);
    }
    const oneTooMany = written[MAX_INTRODUCTIONS_PER_QUESTION];
    expect(await introduce(db, ananya.id, oneTooMany.id, "", NOW)).toMatchObject({ ok: false, error: "too_many" });

    expect(await db.select().from(introductions)).toHaveLength(MAX_INTRODUCTIONS_PER_QUESTION);
    // The answer she could not act on is left exactly as it was.
    const [untouched] = await db.select().from(answers).where(eq(answers.id, oneTooMany.id));
    expect(untouched.decision).toBeNull();
  });

  it("counts introductions that have since ended towards the limit", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const question = await makeQuestion(db, ananya.id);
    for (let n = 0; n < MAX_INTRODUCTIONS_PER_QUESTION; n += 1) {
      const man = await makeAnswerer(db);
      const answer = await makeAnswer(db, question.id, man.id);
      const made = await introduce(db, ananya.id, answer.id, "", NOW);
      if (made.ok) await withdraw(db, ananya.id, made.introductionId, "", NOW);
    }
    const last = await makeAnswer(db, question.id, (await makeAnswerer(db)).id);

    expect(await introduce(db, ananya.id, last.id, "", NOW)).toMatchObject({ error: "too_many" });
  });
});

describe("saying yes", () => {
  it("opens the conversation free of charge the first time, and tells her", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    const at = addHours(NOW, 3);

    expect(await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, at)).toEqual({
      ok: true,
      feeBasis: "first_free",
      amountPaidInr: 0,
    });

    const row = await introductionRow(db, introductionId);
    expect(row).toMatchObject({ status: "open", feeBasis: "first_free" });
    expect(row.respondedAt?.getTime()).toBe(at.getTime());
    expect(await db.select().from(orders)).toEqual([]);

    const notices = await noticesTo(db, ananya.id);
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toContain("said yes");
    const said = (await db.select().from(events)).filter((event) => event.type === "said_yes");
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ userId: rohit.id });
  });

  it("is free first, then paid, then waived once, then paid again", async () => {
    const { db, rohit, introductionId } = await introduced();
    expect(await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW)).toMatchObject({ feeBasis: "first_free" });

    const second = await anotherIntroductionTo(db, rohit.id, addDays(NOW, 1));
    expect(await respondYes(db, rohit.id, second.id, FREE_OR_PAID, addDays(NOW, 1))).toEqual({
      ok: true,
      feeBasis: "paid",
      amountPaidInr: INTRODUCTION_FEE_INR,
    });
    const paid = await db.select().from(orders);
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({ userId: rohit.id, introductionId: second.id, amountInr: INTRODUCTION_FEE_INR, status: "paid" });
    expect((await db.select().from(events)).filter((event) => event.type === "fee_paid")).toHaveLength(1);

    const third = await anotherIntroductionTo(db, rohit.id, addDays(NOW, 2));
    expect(
      await respondYes(db, rohit.id, third.id, { useWaiver: true, simulatePayment: "failure" }, addDays(NOW, 2)),
    ).toEqual({ ok: true, feeBasis: "waiver", amountPaidInr: 0 });
    expect(await db.select().from(orders)).toHaveLength(1);

    // This year's waiver is used up, so asking for it again does not help.
    const fourth = await anotherIntroductionTo(db, rohit.id, addDays(NOW, 3));
    expect(
      await respondYes(db, rohit.id, fourth.id, { useWaiver: true, simulatePayment: "success" }, addDays(NOW, 3)),
    ).toMatchObject({ feeBasis: "paid", amountPaidInr: INTRODUCTION_FEE_INR });
    expect(await db.select().from(orders)).toHaveLength(2);
  });

  it("leaves everything as it was when the payment fails, and he can try again", async () => {
    const { db, rohit, introductionId } = await introduced();
    await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW);
    const second = await anotherIntroductionTo(db, rohit.id, addDays(NOW, 1));
    const before = await introductionRow(db, second.id);
    const eventsBefore = (await db.select().from(events)).length;

    const failed = await respondYes(db, rohit.id, second.id, { useWaiver: false, simulatePayment: "failure" }, addDays(NOW, 1));
    expect(failed).toMatchObject({ ok: false, error: "payment_failed" });

    expect(await introductionRow(db, second.id)).toEqual(before);
    expect(before).toMatchObject({ status: "offered", respondedAt: null, feeBasis: null });
    expect(await db.select().from(orders)).toEqual([]);
    expect(await db.select().from(events)).toHaveLength(eventsBefore);
    expect(await noticesTo(db, second.askerId)).toEqual([]);

    expect((await respondYes(db, rohit.id, second.id, FREE_OR_PAID, addDays(NOW, 1))).ok).toBe(true);
    expect(await db.select().from(orders)).toHaveLength(1);
  });

  it("does not charge again for a fee already taken for this introduction", async () => {
    const { db, rohit, introductionId } = await introduced();
    await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW);
    const second = await anotherIntroductionTo(db, rohit.id, NOW);
    await db.insert(orders).values({ userId: rohit.id, introductionId: second.id, amountInr: INTRODUCTION_FEE_INR, createdAt: NOW });

    expect(await respondYes(db, rohit.id, second.id, FREE_OR_PAID, NOW)).toMatchObject({ ok: true, feeBasis: "paid" });
    expect(await db.select().from(orders)).toHaveLength(1);
  });

  it("can only be said by the man she introduced herself to", async () => {
    const { db, ananya, introductionId } = await introduced();
    const imran = await makeAnswerer(db);

    expect(await respondYes(db, imran.id, introductionId, FREE_OR_PAID, NOW)).toMatchObject({ error: "not_yours" });
    expect(await respondYes(db, ananya.id, introductionId, FREE_OR_PAID, NOW)).toMatchObject({ error: "not_yours" });
    expect(await respondYes(db, imran.id, randomUUID(), FREE_OR_PAID, NOW)).toMatchObject({ error: "not_yours" });
    expect((await introductionRow(db, introductionId)).status).toBe("offered");
  });

  it("can only be said while the introduction is waiting for him", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    expect(await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW)).toMatchObject({ error: "not_waiting" });

    const second = await anotherIntroductionTo(db, rohit.id, NOW);
    await withdraw(db, second.askerId, second.id, "", NOW);
    expect(await respondYes(db, rohit.id, second.id, FREE_OR_PAID, NOW)).toMatchObject({ error: "not_waiting" });
    expect(await db.select().from(orders)).toEqual([]);
    expect(await noticesTo(db, ananya.id)).toHaveLength(1);
  });

  it("cannot be paid for once she has blocked him", async () => {
    const { db, rohit, introductionId } = await introduced();
    await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW);
    const second = await anotherIntroductionTo(db, rohit.id, NOW);
    await db.insert(blocks).values({ blockerId: second.askerId, blockedId: rohit.id, at: NOW });

    expect(await respondYes(db, rohit.id, second.id, FREE_OR_PAID, NOW)).toMatchObject({ error: "not_waiting" });
    expect(await db.select().from(orders)).toEqual([]);
  });

  it(`is too late after ${RESPONSE_WINDOW_HOURS} hours`, async () => {
    const { db, rohit, introductionId } = await introduced();

    expect(
      await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, addHours(NOW, RESPONSE_WINDOW_HOURS + 1)),
    ).toMatchObject({ ok: false, error: "too_late" });
    expect((await introductionRow(db, introductionId)).status).toBe("offered");

    expect((await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, addHours(NOW, RESPONSE_WINDOW_HOURS))).ok).toBe(true);
  });

  it("holds his own row before working out the price, so two yeses at once are taken one after the other", async () => {
    const { db, rohit, introductionId } = await introduced();
    // The same database, with every statement noted in the order it is sent.
    const sent: string[] = [];
    const watched = drizzle((db as unknown as { $client: PGlite }).$client, {
      schema,
      logger: { logQuery: (query) => sent.push(query) },
    }) as unknown as Db;

    expect(await respondYes(watched, rohit.id, introductionId, FREE_OR_PAID, NOW)).toMatchObject({ ok: true });

    const holdsHisRow = sent.findIndex((query) => /from "members" where .* for update/i.test(query));
    const worksOutPrice = sent.findIndex((query) => /"fee_basis" is not null/i.test(query));
    expect(holdsHisRow).toBeGreaterThanOrEqual(0);
    expect(worksOutPrice).toBeGreaterThan(holdsHisRow);
  });

  it("gives only one of two yeses sent at once his free first introduction", async () => {
    const { db, rohit, introductionId } = await introduced();
    const second = await anotherIntroductionTo(db, rohit.id, NOW);

    const both = await Promise.all([
      respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW),
      respondYes(db, rohit.id, second.id, FREE_OR_PAID, NOW),
    ]);

    expect(both.map((result) => (result.ok ? result.feeBasis : result.error)).sort()).toEqual(["first_free", "paid"]);
    expect(await db.select().from(orders)).toHaveLength(1);
  });

  it("price_changed: refuses a yes that would now cost what the page did not show, and charges nothing", async () => {
    // The page showed his first introduction as free...
    const { db, rohit, introductionId } = await introduced();
    // ...but another introduction of his opened in the meantime.
    const other = await anotherIntroductionTo(db, rohit.id, NOW);
    await respondYes(db, rohit.id, other.id, FREE_OR_PAID, NOW);
    const before = await introductionRow(db, introductionId);

    const refused = await respondYes(db, rohit.id, introductionId, { ...FREE_OR_PAID, agreedBasis: "first_free" }, NOW);
    expect(refused).toMatchObject({ ok: false, error: "price_changed" });
    const message = refused.ok ? "" : refused.message;
    expect(message).toContain(`Rs ${INTRODUCTION_FEE_INR}`);
    expect(message).not.toMatch(/[!—]/);
    expect(await introductionRow(db, introductionId)).toEqual(before);
    expect(await db.select().from(orders)).toEqual([]);

    // Seen at the real price, the yes goes through.
    expect(
      await respondYes(db, rohit.id, introductionId, { ...FREE_OR_PAID, agreedBasis: "paid" }, NOW),
    ).toMatchObject({ ok: true, feeBasis: "paid", amountPaidInr: INTRODUCTION_FEE_INR });
  });

  it("price_changed: never charges him when the waiver he ticked has gone in the meantime", async () => {
    const { db, rohit, introductionId } = await introduced();
    await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW);
    const second = await anotherIntroductionTo(db, rohit.id, NOW);
    const third = await anotherIntroductionTo(db, rohit.id, NOW);
    // Both pages offered the waiver beside the price; the first yes used it.
    const withWaiver = { useWaiver: true, simulatePayment: "success", agreedBasis: "paid" } as const;
    expect(await respondYes(db, rohit.id, second.id, withWaiver, NOW)).toMatchObject({ ok: true, feeBasis: "waiver" });

    const refused = await respondYes(db, rohit.id, third.id, withWaiver, NOW);
    expect(refused).toMatchObject({ ok: false, error: "price_changed" });
    expect(refused.ok ? "" : refused.message).toContain("already been used");
    expect(await db.select().from(orders)).toEqual([]);
    expect((await introductionRow(db, third.id)).status).toBe("offered");
  });

  it("price_changed: says so when a yes he expected to pay for is now free, or the price sent is not one he was shown", async () => {
    const { db, rohit, introductionId } = await introduced();

    const refused = await respondYes(db, rohit.id, introductionId, { ...FREE_OR_PAID, agreedBasis: "paid" }, NOW);
    expect(refused).toMatchObject({ ok: false, error: "price_changed" });
    expect(refused.ok ? "" : refused.message).toContain("now free");
    expect(
      await respondYes(db, rohit.id, introductionId, { ...FREE_OR_PAID, agreedBasis: "" }, NOW),
    ).toMatchObject({ ok: false, error: "price_changed" });
    expect((await introductionRow(db, introductionId)).status).toBe("offered");
  });
});

describe("stepping back", () => {
  it("declines the introduction, tells her in neutral words, and costs him nothing", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    const at = addHours(NOW, 5);

    expect(await stepBack(db, rohit.id, introductionId, at)).toEqual({ ok: true });

    const row = await introductionRow(db, introductionId);
    expect(row).toMatchObject({ status: "declined", endedBy: rohit.id, feeBasis: null });
    expect(row.endedAt?.getTime()).toBe(at.getTime());

    const notices = await noticesTo(db, ananya.id);
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toBe(
      "The person you introduced yourself to did not take up the introduction. They can no longer see your profile.",
    );

    // An honest no is never punished.
    const [him] = await db.select().from(members).where(eq(members.userId, rohit.id));
    expect(him.lockedOutUntil).toBeNull();
    expect(await db.select().from(orders)).toEqual([]);
  });

  it("is refused to anyone else, once it is no longer waiting, and after the time has run out", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    const imran = await makeAnswerer(db);

    expect(await stepBack(db, imran.id, introductionId, NOW)).toMatchObject({ error: "not_yours" });
    expect(await stepBack(db, ananya.id, introductionId, NOW)).toMatchObject({ error: "not_yours" });
    expect(await stepBack(db, rohit.id, introductionId, addHours(NOW, RESPONSE_WINDOW_HOURS + 1))).toMatchObject({
      error: "too_late",
    });
    expect((await introductionRow(db, introductionId)).status).toBe("offered");

    await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW);
    expect(await stepBack(db, rohit.id, introductionId, NOW)).toMatchObject({ error: "not_waiting" });
    expect((await introductionRow(db, introductionId)).status).toBe("open");
  });
});

describe("withdrawing", () => {
  it("lets her take back an introduction he has not answered, and tells him without blame", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    const at = addHours(NOW, 1);

    expect(await withdraw(db, ananya.id, introductionId, " Changed my mind. ", at)).toEqual({ ok: true });

    const row = await introductionRow(db, introductionId);
    expect(row).toMatchObject({ status: "withdrawn", endedBy: ananya.id, endReason: "Changed my mind." });
    expect(row.endedAt?.getTime()).toBe(at.getTime());

    const notices = await noticesTo(db, rohit.id);
    const text = notices[notices.length - 1].subject + notices[notices.length - 1].body;
    expect(text).toContain("withdrawn");
    // Her reason is not passed on, and neither is her name.
    expect(text).not.toContain("Changed my mind");
    expect(text).not.toContain("Ananya");
  });

  it("lets her take back an open introduction too, with no reason given", async () => {
    const { db, ananya, introductionId } = await talking();

    expect(await withdraw(db, ananya.id, introductionId, "", addDays(NOW, 9))).toEqual({ ok: true });
    expect(await introductionRow(db, introductionId)).toMatchObject({ status: "withdrawn", endReason: null });
  });

  it(`returns his fee if she withdraws within ${REFUND_IF_WITHDRAWN_HOURS} hours of his yes, even after writing`, async () => {
    const { db, rohit, introductionId } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: addHours(NOW, 1) });
    const at = addHours(NOW, REFUND_IF_WITHDRAWN_HOURS);

    expect((await withdraw(db, second.askerId, second.id, "", at)).ok).toBe(true);

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ introductionId: second.id, status: "refunded" });
    expect(order.refundedAt?.getTime()).toBe(at.getTime());
    expect(order.refundReason).toContain(`${REFUND_IF_WITHDRAWN_HOURS} hours`);
    expect((await introductionRow(db, introductionId)).status).toBe("open");
  });

  it("keeps his fee if she wrote after his yes and withdraws later than that", async () => {
    const { db, rohit } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: addHours(NOW, 1) });

    expect((await withdraw(db, second.askerId, second.id, "", addHours(NOW, REFUND_IF_WITHDRAWN_HOURS + 1))).ok).toBe(true);

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ status: "paid", refundedAt: null });
  });

  it("returns his fee whenever she withdraws without having written since his yes, however late", async () => {
    const { db, rohit } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: null });
    const at = addDays(NOW, 5);

    expect((await withdraw(db, second.askerId, second.id, "", at)).ok).toBe(true);

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ status: "refunded", refundReason: REFUND_REASONS.endedWithoutReply });
    expect(order.refundedAt?.getTime()).toBe(at.getTime());
  });

  it("decides the refund on the row as it stands when she withdraws, so a yes just before it is refunded", async () => {
    const { db, rohit } = await talking();
    const second = await anotherIntroductionTo(db, rohit.id, NOW);

    // His yes and her withdrawal leave at the same moment; whichever goes first, he never pays for nothing.
    const [yes, withdrawal] = await Promise.all([
      respondYes(db, rohit.id, second.id, FREE_OR_PAID, addHours(NOW, 1)),
      withdraw(db, second.askerId, second.id, "", addHours(NOW, 1)),
    ]);

    expect(withdrawal.ok).toBe(true);
    const paid = await db.select().from(orders).where(eq(orders.status, "paid"));
    expect(paid).toEqual([]);
    if (yes.ok) expect(await db.select().from(orders)).toHaveLength(1);
  });

  it("holds the introduction before looking at what she wrote, and decides the refund on that row", async () => {
    const { db, rohit } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: null });
    const sent: string[] = [];
    const watched = drizzle((db as unknown as { $client: PGlite }).$client, {
      schema,
      logger: { logQuery: (query) => sent.push(query) },
    }) as unknown as Db;

    expect((await withdraw(watched, second.askerId, second.id, "", addDays(NOW, 2))).ok).toBe(true);

    const holds = sent.findIndex((query) => /from "introductions" where .* for update/i.test(query));
    const looksAtMessages = sent.findIndex((query) => /from "messages"/i.test(query));
    const ends = sent.findIndex((query) => /update "introductions"/i.test(query));
    expect(holds).toBeGreaterThanOrEqual(0);
    expect(looksAtMessages).toBeGreaterThan(holds);
    expect(ends).toBeGreaterThan(looksAtMessages);
  });

  it("refuses an offer whose time has run out, whether or not the lapse has been written down", async () => {
    const { db, ananya, introductionId } = await introduced();

    expect(await withdraw(db, ananya.id, introductionId, "", addHours(NOW, RESPONSE_WINDOW_HOURS + 1))).toMatchObject({
      error: "already_ended",
    });
    expect((await introductionRow(db, introductionId)).status).toBe("offered");
  });

  it("is hers alone to do, only once, and only with a short reason", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    const meera = await makeAsker(db);

    expect(await withdraw(db, rohit.id, introductionId, "", NOW)).toMatchObject({ error: "not_yours" });
    expect(await withdraw(db, meera.id, introductionId, "", NOW)).toMatchObject({ error: "not_yours" });
    expect(await withdraw(db, ananya.id, randomUUID(), "", NOW)).toMatchObject({ error: "not_yours" });
    expect(await withdraw(db, ananya.id, introductionId, "x".repeat(END_REASON_MAX_CHARS + 1), NOW)).toMatchObject({
      error: "bad_text",
    });
    expect((await introductionRow(db, introductionId)).status).toBe("offered");

    expect((await withdraw(db, ananya.id, introductionId, "x".repeat(END_REASON_MAX_CHARS), NOW)).ok).toBe(true);
    expect(await withdraw(db, ananya.id, introductionId, "", NOW)).toMatchObject({ error: "already_ended" });
  });
});

describe("closing a conversation", () => {
  it.each(["asker", "answerer"] as const)("can be done by the %s, and the other is told", async (who) => {
    const { db, ananya, rohit, introductionId } = await talking();
    const closer = who === "asker" ? ananya : rohit;
    const other = who === "asker" ? rohit : ananya;
    const noticesBefore = (await noticesTo(db, other.id)).length;
    const at = addDays(NOW, 3);

    expect(await closeIntroduction(db, closer.id, introductionId, "We were not a match.", at)).toEqual({ ok: true });

    const row = await introductionRow(db, introductionId);
    expect(row).toMatchObject({ status: "closed", endedBy: closer.id, endReason: "We were not a match." });
    expect(row.endedAt?.getTime()).toBe(at.getTime());
    expect(await noticesTo(db, other.id)).toHaveLength(noticesBefore + 1);
  });

  it(`returns his fee when she closes within ${REFUND_IF_WITHDRAWN_HOURS} hours of his yes, as a withdrawal would`, async () => {
    const { db, rohit } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: addHours(NOW, 1) });
    const at = addHours(NOW, REFUND_IF_WITHDRAWN_HOURS);

    expect(await closeIntroduction(db, second.askerId, second.id, "", at)).toEqual({ ok: true });

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ introductionId: second.id, status: "refunded" });
    expect(order.refundedAt?.getTime()).toBe(at.getTime());
    expect(order.refundReason).toContain(`${REFUND_IF_WITHDRAWN_HOURS} hours`);
  });

  it("keeps his fee when she wrote and closes later than that, or when he closes it himself", async () => {
    const late = await talking();
    const second = await paidSecondIntroduction(late.db, late.rohit.id, { sheWritesAt: addHours(NOW, 1) });
    expect((await closeIntroduction(late.db, second.askerId, second.id, "", addHours(NOW, REFUND_IF_WITHDRAWN_HOURS + 1))).ok).toBe(
      true,
    );
    expect((await late.db.select().from(orders))[0]).toMatchObject({ status: "paid", refundedAt: null });

    const his = await talking();
    const third = await paidSecondIntroduction(his.db, his.rohit.id, { sheWritesAt: null });
    expect((await closeIntroduction(his.db, his.rohit.id, third.id, "", addHours(NOW, 1))).ok).toBe(true);
    expect((await his.db.select().from(orders))[0]).toMatchObject({ status: "paid", refundedAt: null });
  });

  it("returns his fee whenever she closes without having written since his yes, however late", async () => {
    const { db, rohit } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: null });

    expect((await closeIntroduction(db, second.askerId, second.id, "", addDays(NOW, 6))).ok).toBe(true);
    expect((await db.select().from(orders))[0]).toMatchObject({
      status: "refunded",
      refundReason: REFUND_REASONS.endedWithoutReply,
    });
  });

  it(`returns his fee when he closes ${REFUND_IF_SILENT_DAYS} days or more after his yes with no word from her since, before any job has run`, async () => {
    const { db, rohit } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: null });
    const at = addDays(NOW, REFUND_IF_SILENT_DAYS);

    expect(await closeIntroduction(db, rohit.id, second.id, "", at)).toEqual({ ok: true });

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ introductionId: second.id, status: "refunded", refundReason: REFUND_REASONS.silentForDays });
    expect(order.refundedAt?.getTime()).toBe(at.getTime());
    // The close and the refund were written together.
    expect(await introductionRow(db, second.id)).toMatchObject({ status: "closed", endedBy: rohit.id });
  });

  it("keeps his fee when he closes before those days are up, and no later run of the job returns it", async () => {
    const { db, rohit } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: null });

    expect((await closeIntroduction(db, rohit.id, second.id, "", addHours(addDays(NOW, REFUND_IF_SILENT_DAYS), -1))).ok).toBe(
      true,
    );
    expect(await settleRefunds(db, addDays(NOW, 30))).toBe(0);
    expect((await db.select().from(orders))[0]).toMatchObject({ status: "paid", refundedAt: null });
  });

  it("keeps his fee when he closes after those days but she had written since his yes", async () => {
    const { db, rohit } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: addDays(NOW, 2) });

    expect((await closeIntroduction(db, rohit.id, second.id, "", addDays(NOW, REFUND_IF_SILENT_DAYS + 1))).ok).toBe(true);
    expect(await settleRefunds(db, addDays(NOW, 30))).toBe(0);
    expect((await db.select().from(orders))[0]).toMatchObject({ status: "paid", refundedAt: null });
  });

  it("never refunds twice when the job paid it before his close", async () => {
    const { db, rohit } = await talking();
    const second = await paidSecondIntroduction(db, rohit.id, { sheWritesAt: null });
    const jobRan = addDays(NOW, REFUND_IF_SILENT_DAYS);
    expect(await settleRefunds(db, jobRan)).toBe(1);

    expect((await closeIntroduction(db, rohit.id, second.id, "", addDays(jobRan, 1))).ok).toBe(true);
    expect(await settleRefunds(db, addDays(jobRan, 2))).toBe(0);

    const [order] = await db.select().from(orders);
    expect(order.refundedAt?.getTime()).toBe(jobRan.getTime());
    const refundNotices = (await noticesTo(db, rohit.id)).filter((notice) => notice.subject.includes("refunded"));
    expect(refundNotices).toHaveLength(1);
  });

  it("is refused to outsiders, before the conversation is open, and with a long reason", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    const imran = await makeAnswerer(db);

    expect(await closeIntroduction(db, imran.id, introductionId, "", NOW)).toMatchObject({ error: "not_yours" });
    expect(await closeIntroduction(db, rohit.id, introductionId, "", NOW)).toMatchObject({ error: "not_open" });

    await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW);
    expect(await closeIntroduction(db, ananya.id, introductionId, "x".repeat(END_REASON_MAX_CHARS + 1), NOW)).toMatchObject({
      error: "bad_text",
    });
    expect((await introductionRow(db, introductionId)).status).toBe("open");

    expect((await closeIntroduction(db, ananya.id, introductionId, "", NOW)).ok).toBe(true);
    expect(await closeIntroduction(db, rohit.id, introductionId, "", NOW)).toMatchObject({ error: "not_open" });
  });
});

describe("saying that you met", () => {
  it("records each side's word separately and counts the meeting once", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    const first = addDays(NOW, 6);
    const second = addDays(NOW, 7);

    expect(await markMet(db, rohit.id, introductionId, first)).toEqual({ ok: true });
    let row = await introductionRow(db, introductionId);
    expect(row.metAnswererAt?.getTime()).toBe(first.getTime());
    expect(row.metAskerAt).toBeNull();

    expect(await markMet(db, ananya.id, introductionId, second)).toEqual({ ok: true });
    // Saying it twice changes nothing.
    expect(await markMet(db, rohit.id, introductionId, second)).toEqual({ ok: true });
    row = await introductionRow(db, introductionId);
    expect(row.metAnswererAt?.getTime()).toBe(first.getTime());
    expect(row.metAskerAt?.getTime()).toBe(second.getTime());

    const met = (await db.select().from(events)).filter((event) => event.type === "met");
    expect(met).toHaveLength(1);
    expect(met[0]).toMatchObject({ userId: rohit.id });
    expect(met[0].at.getTime()).toBe(first.getTime());
  });

  it("can still be said after the conversation was closed", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    await closeIntroduction(db, rohit.id, introductionId, "", NOW);

    expect(await markMet(db, ananya.id, introductionId, NOW)).toEqual({ ok: true });
  });

  it("cannot be said by an outsider, or about people who never talked", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    const imran = await makeAnswerer(db);

    expect(await markMet(db, imran.id, introductionId, NOW)).toMatchObject({ error: "not_yours" });
    expect(await markMet(db, rohit.id, introductionId, NOW)).toMatchObject({ error: "not_open" });

    await stepBack(db, rohit.id, introductionId, NOW);
    expect(await markMet(db, ananya.id, introductionId, NOW)).toMatchObject({ error: "not_open" });
    expect((await db.select().from(events)).filter((event) => event.type === "met")).toEqual([]);
  });

  it("cannot be said about an offer that a block closed before he ever answered", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    await blockMember(db, ananya.id, rohit.id, NOW);
    expect((await introductionRow(db, introductionId)).status).toBe("closed");

    for (const who of [ananya, rohit]) {
      expect(await markMet(db, who.id, introductionId, NOW)).toMatchObject({ ok: false, error: "not_open" });
    }
    expect((await myIntroductions(db, ananya.id, NOW))[0].mayMarkMet).toBe(false);
  });

  it.each(["a block", "a suspension"] as const)(
    "cannot be said, by either of them, about a conversation that %s ended",
    async (ending) => {
      const { db, ananya, rohit, introductionId } = await talking();
      if (ending === "a block") await blockMember(db, rohit.id, ananya.id, addDays(NOW, 1));
      if (ending === "a suspension") {
        // As the founder's decision on a report does it.
        await db.update(members).set({ status: "suspended" }).where(eq(members.userId, ananya.id));
        await db
          .update(introductions)
          .set({ status: "closed", endedAt: addDays(NOW, 1), endedBy: null, endReason: "member_suspended" })
          .where(eq(introductions.id, introductionId));
      }

      for (const who of [ananya, rohit]) {
        expect(await markMet(db, who.id, introductionId, addDays(NOW, 2))).toMatchObject({ ok: false, error: "not_open" });
      }
      const row = await introductionRow(db, introductionId);
      expect({ asker: row.metAskerAt, answerer: row.metAnswererAt }).toEqual({ asker: null, answerer: null });
      expect((await myIntroductions(db, rohit.id, addDays(NOW, 2)))[0].mayMarkMet).toBe(false);
    },
  );

  it.each(["blocked", "member_suspended"])(
    "is not taken for a block or a suspension when the member closing types %s as the reason",
    async (typed) => {
      const { db, ananya, rohit, introductionId } = await talking();
      expect(await closeIntroduction(db, ananya.id, introductionId, typed, NOW)).toEqual({ ok: true });
      // Kept as she typed it, for the people who run the service.
      expect((await introductionRow(db, introductionId)).endReason).toBe(typed);

      for (const who of [ananya, rohit]) {
        expect((await myIntroductions(db, who.id, NOW))[0].mayMarkMet).toBe(true);
        expect(await markMet(db, who.id, introductionId, NOW)).toEqual({ ok: true });
      }
    },
  );

  it.each(["she blocks him", "he blocks her"] as const)(
    "stops only the one who blocked, once %s after an ordinary goodbye, and never shows them the other's word",
    async (who) => {
      const { db, ananya, rohit, introductionId } = await talking();
      await closeIntroduction(db, ananya.id, introductionId, "", NOW);
      const [blocker, blocked] = who === "she blocks him" ? [ananya, rohit] : [rohit, ananya];
      expect((await blockMember(db, blocker.id, blocked.id, addHours(NOW, 1))).ok).toBe(true);
      // Nothing was still going, so the block wrote nothing on the introduction itself.
      expect(await introductionRow(db, introductionId)).toMatchObject({ status: "closed", endedBy: ananya.id, endReason: null });
      const later = addHours(NOW, 2);

      // The one who made the block knows of it, so refusing them tells them nothing.
      expect(await markMet(db, blocker.id, introductionId, later)).toMatchObject({ ok: false, error: "not_open" });
      expect((await myIntroductions(db, blocker.id, later))[0].mayMarkMet).toBe(false);
      expect((await getIntroductionFor(db, blocker.id, introductionId, later))?.mayMarkMet).toBe(false);

      // The one who was blocked must not learn of it here: the button stays and the word is taken.
      expect((await myIntroductions(db, blocked.id, later))[0].mayMarkMet).toBe(true);
      expect(await markMet(db, blocked.id, introductionId, later)).toEqual({ ok: true });
      expect((await getIntroductionFor(db, blocked.id, introductionId, later))).toMatchObject({
        metByMe: true,
        mayMarkMet: true,
      });

      // But that word never reaches the screen of the one who blocked.
      expect(await getIntroductionFor(db, blocker.id, introductionId, later)).toMatchObject({
        metByMe: false,
        metByOther: false,
        mayMarkMet: false,
      });
      expect((await myIntroductions(db, blocker.id, later))[0].metByOther).toBe(false);
    },
  );

  it("still shows the one who blocked a word that they met given before the block", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    expect(await markMet(db, rohit.id, introductionId, addHours(NOW, 1))).toEqual({ ok: true });
    await closeIntroduction(db, ananya.id, introductionId, "", addHours(NOW, 2));
    expect((await blockMember(db, ananya.id, rohit.id, addHours(NOW, 3))).ok).toBe(true);

    const later = addHours(NOW, 4);
    expect(await getIntroductionFor(db, ananya.id, introductionId, later)).toMatchObject({
      metByOther: true,
      mayMarkMet: false,
    });
    expect(await getIntroductionFor(db, rohit.id, introductionId, later)).toMatchObject({ metByMe: true });
  });

  /**
   * Everything one of the two can see of their introduction (the list, the
   * page, the We met button and what pressing it does), in a world where the
   * other blocked them after an ordinary goodbye, or did not.
   */
  async function whatTheyAreShownOfTheGoodbye(viewerRole: "asker" | "answerer", blockedAfterIt: boolean) {
    const { db, ananya, rohit, introductionId } = await talking();
    await closeIntroduction(db, ananya.id, introductionId, "Thank you, but no.", NOW);
    const [viewer, other] = viewerRole === "asker" ? [ananya, rohit] : [rohit, ananya];
    if (blockedAfterIt) expect((await blockMember(db, other.id, viewer.id, addHours(NOW, 1))).ok).toBe(true);

    // Ids are made afresh in each world; everything else must match.
    const sameIds = <T extends { id: string; otherId: string | null }>(line: T) => ({
      ...line,
      id: "the introduction",
      otherId: line.otherId === null ? null : "the other",
    });
    const shown = async (at: Date) => {
      const detail = await getIntroductionFor(db, viewer.id, introductionId, at);
      return {
        list: (await myIntroductions(db, viewer.id, at)).map(sameIds),
        detail: detail && sameIds(detail),
        notices: (await noticesTo(db, viewer.id)).map((notice) => `${notice.subject}: ${notice.body}`),
      };
    };
    const later = addHours(NOW, 2);
    const before = await shown(later);
    const pressed = await markMet(db, viewer.id, introductionId, later);
    return { before, pressed, after: await shown(addHours(later, 1)) };
  }

  it.each(["asker", "answerer"] as const)(
    "shows the %s nothing of a block the other made after an ordinary goodbye",
    async (viewerRole) => {
      const unblocked = await whatTheyAreShownOfTheGoodbye(viewerRole, false);
      expect(unblocked.pressed).toEqual({ ok: true });
      expect(await whatTheyAreShownOfTheGoodbye(viewerRole, true)).toEqual(unblocked);
    },
  );

  it("does not tell him who asked a question he answered when its asker, whom he knows by name, blocks him", async () => {
    // Meera's introduction to Imran was talked through and closed as an
    // ordinary goodbye. He has also answered q2 without being told who asked
    // it. Its asker (Meera in one world, Priya in the other) now blocks him.
    // His q2 line leaves his Seen-by list in both worlds; nothing else may
    // differ, the We met button on Meera's conversation included.
    const [hers, strangers] = await inBothWorlds({ introduction: "closed" }, async (world) => {
      const askerOfQ2 = world.askerOfQ2 === "meera" ? world.meera : world.priya;
      expect((await blockMember(world.db, askerOfQ2.id, world.imran.id, NOW)).ok).toBe(true);
      const later = addHours(NOW, 1);
      const before = await whatImranSees(world, later);
      const pressed = await markMet(world.db, world.imran.id, world.introduction.id, later);
      return {
        before,
        pressed,
        after: await whatImranSees(world, addHours(later, 1)),
        // The next morning his Readout counts the week's first meetings, his own word among them.
        nextDay: await whatImranSees(world, addDays(later, 1)),
      };
    });
    expect(strangers.pressed).toEqual({ ok: true });
    expect(hers).toEqual(strangers);
  });

  it("is offered while they talk and after an ordinary goodbye, and never before a yes", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    const offeredNow = async () => (await myIntroductions(db, ananya.id, NOW))[0].mayMarkMet;

    expect(await offeredNow()).toBe(false);
    await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW);
    expect(await offeredNow()).toBe(true);
    await closeIntroduction(db, ananya.id, introductionId, "Not for me.", NOW);
    expect(await offeredNow()).toBe(true);
    expect((await myIntroductions(db, rohit.id, NOW))[0].mayMarkMet).toBe(true);
  });
});

describe("letting an introduction lapse", () => {
  it(`ends it after ${RESPONSE_WINDOW_HOURS} hours, locks him out for ${NO_RESPONSE_LOCKOUT_DAYS} days and tells them both`, async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    const later = addHours(NOW, RESPONSE_WINDOW_HOURS + 1);

    expect(await settleLapses(db, later)).toBe(1);

    // Dated from the moment his time ran out, not from when the job ran.
    const ranOut = addHours(NOW, RESPONSE_WINDOW_HOURS);
    const row = await introductionRow(db, introductionId);
    expect(row).toMatchObject({ status: "lapsed", respondedAt: null });
    expect(row.endedAt?.getTime()).toBe(ranOut.getTime());

    const [him] = await db.select().from(members).where(eq(members.userId, rohit.id));
    expect(him.lockedOutUntil?.getTime()).toBe(addDays(ranOut, NO_RESPONSE_LOCKOUT_DAYS).getTime());
    const [her] = await db.select().from(members).where(eq(members.userId, ananya.id));
    expect(her.lockedOutUntil).toBeNull();

    const toHer = await noticesTo(db, ananya.id);
    expect(toHer).toHaveLength(1);
    expect(toHer[0].body).toContain("can no longer see your profile");
    const toHim = await noticesTo(db, rohit.id);
    expect(toHim.map((notice) => notice.subject)).toEqual([
      "Your answer was read",
      "Someone has introduced themselves to you",
      "An introduction lapsed",
    ]);
    expect(toHim[2].body).toContain(`${NO_RESPONSE_LOCKOUT_DAYS} days`);

    // Already settled: the next run finds nothing.
    expect(await settleLapses(db, addHours(later, 1))).toBe(0);
  });

  it("leaves alone an introduction that still has time, or that he answered", async () => {
    const { db, rohit, introductionId } = await introduced();
    expect(await settleLapses(db, addHours(NOW, RESPONSE_WINDOW_HOURS))).toBe(0);
    expect((await introductionRow(db, introductionId)).status).toBe("offered");

    await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, addHours(NOW, RESPONSE_WINDOW_HOURS));
    expect(await settleLapses(db, addDays(NOW, 30))).toBe(0);
    expect((await introductionRow(db, introductionId)).status).toBe("open");
    const [him] = await db.select().from(members).where(eq(members.userId, rohit.id));
    expect(him.lockedOutUntil).toBeNull();
  });
});

describe("a member's list of introductions", () => {
  it("shows each side its own view of an introduction that is waiting for him", async () => {
    const { db, ananya, rohit, question, answer, introductionId } = await introduced("Your steel box made me laugh.");

    const [his] = await myIntroductions(db, rohit.id, NOW);
    expect(his).toEqual({
      id: introductionId,
      myRole: "answerer",
      status: "offered",
      otherId: ananya.id,
      otherFirstName: "Ananya",
      questionText: question.text,
      answerText: answer.text,
      openingLine: "Your steel box made me laugh.",
      createdAt: NOW,
      respondBy: addHours(NOW, RESPONSE_WINDOW_HOURS),
      messageCount: 1,
      lastMessageAt: NOW,
      needsMyResponse: true,
      metByMe: false,
      metByOther: false,
      mayMarkMet: false,
    });

    const [hers] = await myIntroductions(db, ananya.id, NOW);
    expect(hers).toMatchObject({
      id: introductionId,
      myRole: "asker",
      status: "offered",
      otherId: rohit.id,
      otherFirstName: "Rohit",
      respondBy: null,
      needsMyResponse: false,
    });
  });

  it("lists nothing to someone who is in none, and newest first to someone in several", async () => {
    const { db, rohit, introductionId } = await introduced();
    const imran = await makeAnswerer(db);
    const newer = await anotherIntroductionTo(db, rohit.id, addHours(NOW, 2));

    expect(await myIntroductions(db, imran.id, addHours(NOW, 2))).toEqual([]);
    expect((await myIntroductions(db, rohit.id, addHours(NOW, 2))).map((item) => item.id)).toEqual([
      newer.id,
      introductionId,
    ]);
  });

  it("says whose turn it is once they are talking", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    const turn = async (userId: string, at: Date) => (await myIntroductions(db, userId, at))[0].needsMyResponse;

    // His yes is the last word until she writes.
    expect(await turn(ananya.id, addHours(NOW, 1))).toBe(true);
    expect(await turn(rohit.id, addHours(NOW, 1))).toBe(false);

    await sendMessage(db, ananya.id, introductionId, { body: "Hello. Do you still keep the bills?" }, addHours(NOW, 2));
    expect(await turn(ananya.id, addHours(NOW, 3))).toBe(false);
    expect(await turn(rohit.id, addHours(NOW, 3))).toBe(true);

    await sendMessage(db, rohit.id, introductionId, { body: "Every one of them." }, addHours(NOW, 4));
    expect(await turn(ananya.id, addHours(NOW, 5))).toBe(true);
    expect(await turn(rohit.id, addHours(NOW, 5))).toBe(false);

    const [his] = await myIntroductions(db, rohit.id, addHours(NOW, 5));
    expect(his).toMatchObject({ status: "open", messageCount: 3, respondBy: null });
    expect(his.lastMessageAt?.getTime()).toBe(addHours(NOW, 4).getTime());
  });

  it("shows who has said they met", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    await markMet(db, rohit.id, introductionId, NOW);

    expect((await myIntroductions(db, rohit.id, NOW))[0]).toMatchObject({ metByMe: true, metByOther: false });
    expect((await myIntroductions(db, ananya.id, NOW))[0]).toMatchObject({ metByMe: false, metByOther: true });
  });

  it.each([
    ["withdrawn", ""],
    ["lapsed", ""],
    // He stepped back himself, so he took part and keeps the name he answered to.
    ["declined", "Ananya"],
  ] as const)(
    "leaves him nothing of hers but what he took part in once the introduction is %s",
    async (ending, firstName) => {
      const { db, ananya, rohit, question, answer, introductionId } = await introduced("Your steel box made me laugh.");
      let at = NOW;
      if (ending === "withdrawn") await withdraw(db, ananya.id, introductionId, "", at);
      if (ending === "declined") await stepBack(db, rohit.id, introductionId, at);
      if (ending === "lapsed") {
        at = addHours(NOW, RESPONSE_WINDOW_HOURS + 1);
        await settleLapses(db, at);
      }

      const [his] = await myIntroductions(db, rohit.id, at);
      expect(his).toEqual({
        id: introductionId,
        myRole: "answerer",
        status: ending,
        otherId: null,
        otherFirstName: firstName,
        // The question he answered and his own answer were never hers to take back.
        questionText: question.text,
        answerText: answer.text,
        openingLine: null,
        createdAt: NOW,
        respondBy: null,
        messageCount: 0,
        lastMessageAt: null,
        needsMyResponse: false,
        metByMe: false,
        metByOther: false,
        mayMarkMet: false,
      });

      // She keeps her own history.
      const [hers] = await myIntroductions(db, ananya.id, at);
      expect(hers).toMatchObject({ status: ending, otherId: rohit.id, openingLine: "Your steel box made me laugh.", messageCount: 1 });
    },
  );

  it("keeps her name for him after a yes, however it ended, and drops it after an offer closed by a block", async () => {
    const withdrawnAfterYes = await talking();
    await withdraw(withdrawnAfterYes.db, withdrawnAfterYes.ananya.id, withdrawnAfterYes.introductionId, "", NOW);
    expect((await myIntroductions(withdrawnAfterYes.db, withdrawnAfterYes.rohit.id, NOW))[0]).toMatchObject({
      status: "withdrawn",
      otherId: null,
      otherFirstName: "Ananya",
    });

    // Closed by a block before he ever answered: no conversation took place.
    const { db, ananya, rohit, introductionId } = await introduced();
    await db.insert(blocks).values({ blockerId: ananya.id, blockedId: rohit.id, at: NOW });
    await db
      .update(introductions)
      .set({ status: "closed", endedAt: NOW, endedBy: ananya.id, endReason: "blocked" })
      .where(eq(introductions.id, introductionId));
    expect((await myIntroductions(db, rohit.id, NOW))[0]).toMatchObject({
      status: "closed",
      otherId: null,
      otherFirstName: "",
      openingLine: null,
    });
  });

  it("still shows him the conversation's outline after it was closed", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    await closeIntroduction(db, ananya.id, introductionId, "", addDays(NOW, 1));

    const [his] = await myIntroductions(db, rohit.id, addDays(NOW, 2));
    expect(his).toMatchObject({
      status: "closed",
      otherFirstName: "Ananya",
      openingLine: DEFAULT_OPENING_LINE,
      messageCount: 1,
      needsMyResponse: false,
    });
  });

  it("hides her side from him at once if she blocks him, even before the introduction is ended", async () => {
    const { db, ananya, rohit } = await introduced("Your steel box made me laugh.");
    await db.insert(blocks).values({ blockerId: ananya.id, blockedId: rohit.id, at: NOW });

    const [his] = await myIntroductions(db, rohit.id, NOW);
    expect(his).toMatchObject({ otherId: null, openingLine: null, messageCount: 0, needsMyResponse: false });
  });
});

describe("one introduction in detail", () => {
  it("shows him the price beside the yes while he has yet to respond", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();

    const first = await getIntroductionFor(db, rohit.id, introductionId, NOW);
    expect(first).toMatchObject({ id: introductionId, myRole: "answerer", otherFirstName: "Ananya", fee: { basis: "first_free" } });
    // The price is his business, not hers.
    expect((await getIntroductionFor(db, ananya.id, introductionId, NOW))?.fee).toBeNull();

    await respondYes(db, rohit.id, introductionId, FREE_OR_PAID, NOW);
    expect((await getIntroductionFor(db, rohit.id, introductionId, NOW))?.fee).toBeNull();

    const second = await anotherIntroductionTo(db, rohit.id, NOW);
    expect((await getIntroductionFor(db, rohit.id, second.id, NOW))?.fee).toEqual({
      basis: "paid",
      amountInr: INTRODUCTION_FEE_INR,
      waiverAvailable: true,
    });
  });

  it("is null for anyone who is not one of the two", async () => {
    const { db, introductionId } = await introduced();
    const imran = await makeAnswerer(db);

    expect(await getIntroductionFor(db, imran.id, introductionId, NOW)).toBeNull();
    expect(await getIntroductionFor(db, imran.id, randomUUID(), NOW)).toBeNull();
  });
});
