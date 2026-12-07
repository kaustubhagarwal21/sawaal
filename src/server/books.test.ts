import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { ANSWERS_PER_QUESTION, CITY_OPENS_AT_ASKERS, INTRODUCTION_FEE_INR, RESPONSE_WINDOW_HOURS } from "@/config/rules";
import { GO_NO_GO_ASKERS_PER_WEEK, PILOT_MEASURE_IDS, type PilotMeasureId } from "@/content/books";
import type { Db } from "@/db";
import { blocks, messages, orders, users } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { getBooks, type Books, type FunnelStepId } from "./books";

/** The factories put everyone in this city. */
const CITY = "bengaluru";

async function withFounder() {
  const db = await createTestDb();
  const [founder] = await db
    .insert(users)
    .values({
      email: "founder@example.com",
      passwordHash: "not-a-real-hash",
      displayName: "Founder",
      role: "founder",
      createdAt: NOW,
    })
    .returning();
  return { db, founder };
}

async function booksAt(db: Db, founderId: string, now: Date): Promise<Books> {
  const result = await getBooks(db, founderId, CITY, now);
  if (!result.ok) throw new Error(result.message);
  return result;
}

function measure(books: Books, id: PilotMeasureId) {
  const found = books.measures.find((one) => one.id === id);
  if (!found) throw new Error(`no measure called ${id}`);
  return found;
}

/** Each funnel step as [count, share], by id. */
function steps(books: Books): Record<FunnelStepId, [number, number | null]> {
  return Object.fromEntries(books.funnel.map((step) => [step.id, [step.count, step.share]])) as Record<
    FunnelStepId,
    [number, number | null]
  >;
}

async function answerers(db: Db, count: number) {
  const made = [];
  for (let index = 0; index < count; index += 1) made.push(await makeAnswerer(db));
  return made;
}

async function order(db: Db, userId: string | null, input: Partial<typeof orders.$inferInsert> = {}) {
  await db.insert(orders).values({ userId, amountInr: INTRODUCTION_FEE_INR, createdAt: NOW, ...input });
}

async function message(db: Db, introductionId: string, senderId: string, createdAt: Date) {
  await db.insert(messages).values({ introductionId, senderId, body: "Hello again.", createdAt });
}

describe("who may read the Books", () => {
  it("only the founder", async () => {
    const { db, founder } = await withFounder();
    const ananya = await makeAsker(db);

    expect(await getBooks(db, ananya.id, CITY, NOW)).toMatchObject({ ok: false, error: "not_allowed" });
    expect(await getBooks(db, randomUUID(), CITY, NOW)).toMatchObject({ ok: false, error: "not_allowed" });
    expect(await getBooks(db, founder.id, CITY, NOW)).toMatchObject({ ok: true, city: CITY });
  });
});

describe("the ledger", () => {
  it("counts fees charged, given back and kept, for the last 28 days and for all time", async () => {
    const { db, founder } = await withFounder();
    const [rohit, imran] = await answerers(db, 2);
    // Charged two days ago and kept.
    await order(db, rohit.id, { createdAt: addDays(NOW, -2) });
    // Charged long ago, given back within the last four weeks.
    await order(db, imran.id, { createdAt: addDays(NOW, -40), status: "refunded", refundedAt: addDays(NOW, -3) });
    // Charged and given back long ago, at a price being tested.
    await order(db, rohit.id, {
      amountInr: 99,
      createdAt: addDays(NOW, -50),
      status: "refunded",
      refundedAt: addDays(NOW, -45),
    });

    const { ledger } = await booksAt(db, founder.id, NOW);
    expect(ledger.recent).toMatchObject({
      days: 28,
      paid: { count: 1, inr: INTRODUCTION_FEE_INR },
      refunded: { count: 1, inr: INTRODUCTION_FEE_INR },
      keptInr: 0,
    });
    expect(ledger.allTime).toMatchObject({
      days: null,
      paid: { count: 3, inr: 2 * INTRODUCTION_FEE_INR + 99 },
      refunded: { count: 2, inr: INTRODUCTION_FEE_INR + 99 },
      keptInr: INTRODUCTION_FEE_INR,
    });
  });

  it("leaves out other cities and later dates, and keeps deleted accounts' fees beside the city's", async () => {
    const { db, founder } = await withFounder();
    const [rohit] = await answerers(db, 1);
    const elsewhere = await makeAnswerer(db, { city: "pune" });

    await order(db, elsewhere.id, { createdAt: addDays(NOW, -1) });
    await order(db, rohit.id, { createdAt: addHours(NOW, 1) });
    // Paid yesterday, given back tomorrow: today it is still kept.
    await order(db, rohit.id, { createdAt: addDays(NOW, -1), status: "refunded", refundedAt: addDays(NOW, 1) });
    // Paid by an account that has since been deleted.
    await order(db, null, { createdAt: addDays(NOW, -1) });
    await order(db, null, { createdAt: addDays(NOW, -5), status: "refunded", refundedAt: addDays(NOW, -4) });

    const { ledger } = await booksAt(db, founder.id, NOW);
    expect(ledger.allTime).toMatchObject({
      paid: { count: 1, inr: INTRODUCTION_FEE_INR },
      refunded: { count: 0, inr: 0 },
      keptInr: INTRODUCTION_FEE_INR,
      fromDeletedAccounts: {
        paid: { count: 2, inr: 2 * INTRODUCTION_FEE_INR },
        refunded: { count: 1, inr: INTRODUCTION_FEE_INR },
      },
    });
  });

  it("counts each yes by what it cost: a free first, a waiver, or a fee", async () => {
    const { db, founder } = await withFounder();
    const ananya = await makeAsker(db);
    const people = await answerers(db, 5);
    const longAgo = addDays(NOW, -40);
    const question = await makeQuestion(db, ananya.id, { openedAt: longAgo });
    const said = async (index: number, input: Parameters<typeof makeIntroduction>[3]) =>
      makeIntroduction(db, await makeAnswer(db, question.id, people[index].id, { createdAt: longAgo }), ananya.id, {
        createdAt: longAgo,
        ...input,
      });

    await said(0, { status: "open", feeBasis: "first_free", respondedAt: addDays(NOW, -1) });
    await said(1, { status: "open", feeBasis: "waiver", respondedAt: addDays(NOW, -30) });
    await said(2, { status: "closed", feeBasis: "paid", respondedAt: addDays(NOW, -2) });
    // A step back is a response but not a yes, and a yes after today is not counted today.
    await said(3, { status: "declined", respondedAt: addDays(NOW, -1) });
    await said(4, { status: "open", feeBasis: "paid", respondedAt: addHours(NOW, 1) });

    const { ledger } = await booksAt(db, founder.id, NOW);
    expect(ledger.recent.yeses).toEqual({ firstFree: 1, waived: 0, paid: 1 });
    expect(ledger.allTime.yeses).toEqual({ firstFree: 1, waived: 1, paid: 1 });
  });
});

describe("the funnel", () => {
  it("counts each step, with its share of the step it is a part of", async () => {
    const { db, founder } = await withFounder();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const meera = await makeAsker(db, { name: "Meera" });
    // Still joining: not counted anywhere.
    await makeAsker(db, { name: "Tara", status: "onboarding", verification: "none", verifiedAt: null });
    const people = await answerers(db, ANSWERS_PER_QUESTION);

    const full = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -10) });
    const fullAnswers = [];
    for (const person of people) fullAnswers.push(await makeAnswer(db, full.id, person.id, { createdAt: addDays(NOW, -9) }));
    const small = await makeQuestion(db, meera.id, { openedAt: addDays(NOW, -1) });
    const smallAnswer = await makeAnswer(db, small.id, people[0].id, { createdAt: addHours(NOW, -20) });
    await makeQuestion(db, meera.id, { openedAt: addHours(NOW, -2) });

    // Ananya introduced herself twice: one said yes, she wrote back and they met; the other has not answered.
    const met = await makeIntroduction(db, fullAnswers[0], ananya.id, {
      status: "open",
      createdAt: addDays(NOW, -8),
      respondedAt: addDays(NOW, -7),
      feeBasis: "first_free",
      metAnswererAt: addDays(NOW, -2),
    });
    await message(db, met.id, ananya.id, addDays(NOW, -6));
    await makeIntroduction(db, fullAnswers[1], ananya.id, { createdAt: addHours(NOW, -5) });
    // Meera's yes was paid for, and she has written nothing since: her opening line came before it.
    const quiet = await makeIntroduction(db, smallAnswer, meera.id, {
      status: "open",
      createdAt: addHours(NOW, -10),
      respondedAt: addHours(NOW, -9),
      feeBasis: "paid",
    });
    await message(db, quiet.id, meera.id, addHours(NOW, -10));

    const books = await booksAt(db, founder.id, NOW);
    expect(steps(books)).toEqual({
      joined: [2 + ANSWERS_PER_QUESTION, null],
      askers: [2, 2 / (2 + ANSWERS_PER_QUESTION)],
      askedOnce: [2, 1],
      questions: [3, null],
      answered: [2, 2 / 3],
      filled: [1, 1 / 2],
      introduced: [2, 1],
      introductions: [3, null],
      saidYes: [2, 2 / 3],
      askerWrote: [1, 1 / 2],
      met: [1, 1 / 2],
    });
    // Every share names the step it is taken of.
    expect(books.funnel.find((step) => step.id === "introduced")?.of).toBe("answered");
    expect(books.funnel.find((step) => step.id === "met")?.of).toBe("saidYes");
  });

  it.each(["she blocked him", "he blocked her"] as const)(
    "does not count a word that they met given at or after a block between the two (%s)",
    async (who) => {
      const { db, founder } = await withFounder();
      const ananya = await makeAsker(db);
      const question = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -10) });
      const blockedAt = addDays(NOW, -2);
      // Three conversations, each ended by an ordinary goodbye and then a
      // block. The one who was blocked keeps the We met button, and says they
      // met an hour before the block, at it, or an hour after.
      const pairs: { blockerId: string; blockedId: string; at: Date }[] = [];
      for (const saidAt of [addHours(blockedAt, -1), blockedAt, addHours(blockedAt, 1)]) {
        const man = await makeAnswerer(db);
        const answer = await makeAnswer(db, question.id, man.id, { createdAt: addDays(NOW, -9) });
        const sheBlocked = who === "she blocked him";
        await makeIntroduction(db, answer, ananya.id, {
          status: "closed",
          createdAt: addDays(NOW, -8),
          respondedAt: addDays(NOW, -7),
          feeBasis: "first_free",
          endedAt: addDays(NOW, -3),
          endedBy: ananya.id,
          ...(sheBlocked ? { metAnswererAt: saidAt } : { metAskerAt: saidAt }),
        });
        pairs.push(
          sheBlocked
            ? { blockerId: ananya.id, blockedId: man.id, at: blockedAt }
            : { blockerId: man.id, blockedId: ananya.id, at: blockedAt },
        );
      }
      const met = async () => steps(await booksAt(db, founder.id, NOW)).met;
      // Without the blocks, each word would count.
      expect(await met()).toEqual([3, 1]);

      await db.insert(blocks).values(pairs);

      // Only the word given before its block counts.
      expect(await met()).toEqual([1, 1 / 3]);
    },
  );

  it("gives no share where there is nothing to divide by", async () => {
    const { db, founder } = await withFounder();
    const books = await booksAt(db, founder.id, NOW);
    for (const step of books.funnel) {
      expect(step.count, step.id).toBe(0);
      expect(step.share, step.id).toBeNull();
    }
  });
});

describe("the pilot measures", () => {
  it("come in the order the Books list them, each with its threshold", async () => {
    const { db, founder } = await withFounder();
    const books = await booksAt(db, founder.id, NOW);
    expect(books.measures.map((one) => one.id)).toEqual([...PILOT_MEASURE_IDS]);
    expect(measure(books, "verified_askers").threshold).toBe(CITY_OPENS_AT_ASKERS);
    expect(measure(books, "askers_this_week").threshold).toBe(GO_NO_GO_ASKERS_PER_WEEK);
  });

  it("verified askers: active members of the city who may ask and have been checked", async () => {
    const { db, founder } = await withFounder();
    await makeAsker(db, { name: "Ananya" });
    await makeAsker(db, { name: "Meera", status: "paused" });
    await makeAsker(db, { name: "Neha", status: "onboarding", verification: "none", verifiedAt: null });
    await makeAsker(db, { name: "Tara", verifiedAt: addHours(NOW, 1) });
    await makeAsker(db, { name: "Lata", createdAt: addDays(NOW, 1), verifiedAt: addDays(NOW, 1) });
    await makeAsker(db, { name: "Priya", city: "pune" });
    await makeAnswerer(db, { name: "Rohit" });

    const verified = measure(await booksAt(db, founder.id, NOW), "verified_askers");
    expect(verified).toMatchObject({ value: 1, onRightSide: false });
  });

  it("askers this week: different people who posted in the last seven days", async () => {
    const { db, founder } = await withFounder();
    const ananya = await makeAsker(db);
    await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -1) });
    await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -3) });
    await makeQuestion(db, (await makeAsker(db)).id, { openedAt: addDays(NOW, -7) });
    await makeQuestion(db, (await makeAsker(db)).id, { openedAt: addDays(NOW, -8) });
    await makeQuestion(db, (await makeAsker(db)).id, { openedAt: addHours(NOW, 1) });
    await makeQuestion(db, (await makeAsker(db, { city: "pune" })).id, { city: "pune", openedAt: addDays(NOW, -1) });

    expect(measure(await booksAt(db, founder.id, NOW), "askers_this_week")).toMatchObject({
      value: 1,
      onRightSide: false,
    });
  });

  it("asked soon after joining: of askers who joined a week ago or more, those who asked within a week", async () => {
    const { db, founder } = await withFounder();
    const joined = (daysAgo: number) => ({ createdAt: addDays(NOW, -daysAgo), verifiedAt: addDays(NOW, -daysAgo) });
    const ananya = await makeAsker(db, joined(20));
    await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -17) });
    const meera = await makeAsker(db, joined(20));
    await makeQuestion(db, meera.id, { openedAt: addDays(NOW, -10) });
    await makeAsker(db, joined(15)); // never asked
    const kiran = await makeAsker(db, joined(10));
    await makeQuestion(db, kiran.id, { openedAt: addDays(NOW, -3) }); // exactly a week after joining
    // Joined three days ago: has not had the whole week yet, so not counted either way.
    const lata = await makeAsker(db, joined(3));
    await makeQuestion(db, lata.id, { openedAt: addDays(NOW, -3) });

    expect(measure(await booksAt(db, founder.id, NOW), "asked_soon_after_joining")).toMatchObject({
      value: 2 / 4,
      onRightSide: true,
    });
  });

  it("questions introduced and questions filled: shares of questions that no longer take answers", async () => {
    const { db, founder } = await withFounder();
    const ananya = await makeAsker(db);
    const people = await answerers(db, ANSWERS_PER_QUESTION);
    const answerAll = async (questionId: string, at: (index: number) => Date, count = people.length) => {
      const written = [];
      for (let index = 0; index < count; index += 1) {
        written.push(await makeAnswer(db, questionId, people[index].id, { createdAt: at(index) }));
      }
      return written;
    };

    // Out of days, full in time, and led to an introduction.
    const old = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -10) });
    const oldAnswers = await answerAll(old.id, () => addDays(NOW, -9));
    await makeIntroduction(db, oldAnswers[0], ananya.id, { createdAt: addDays(NOW, -8) });
    // Closed early with two answers.
    const closed = await makeQuestion(db, ananya.id, {
      openedAt: addDays(NOW, -3),
      status: "closed",
      closedAt: addDays(NOW, -1),
    });
    await answerAll(closed.id, () => addDays(NOW, -2), 2);
    // Full within a day.
    const quick = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -1) });
    await answerAll(quick.id, () => addHours(NOW, -12));
    // Out of days; its last answer came after the question stopped taking answers, so it never filled in time.
    const slow = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -9) });
    await answerAll(slow.id, (index) => (index === people.length - 1 ? addDays(NOW, -1) : addDays(NOW, -8)));
    // Still open, so not judged yet, though it already led to an introduction.
    const open = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -2) });
    const openAnswers = await answerAll(open.id, () => addDays(NOW, -1), 3);
    await makeIntroduction(db, openAnswers[0], ananya.id, { createdAt: addHours(NOW, -3) });
    // Another city's question is none of these figures' business.
    const priya = await makeAsker(db, { city: "pune" });
    const elsewhere = await makeQuestion(db, priya.id, { city: "pune", openedAt: addDays(NOW, -20) });
    await makeIntroduction(db, await makeAnswer(db, elsewhere.id, people[0].id), priya.id);

    const books = await booksAt(db, founder.id, NOW);
    expect(measure(books, "questions_introduced")).toMatchObject({ value: 1 / 4, onRightSide: true });
    expect(measure(books, "questions_filled")).toMatchObject({ value: 2 / 4, onRightSide: true });
  });

  it("generic answers: a share of the answers that were tagged at all", async () => {
    const { db, founder } = await withFounder();
    const ananya = await makeAsker(db);
    const people = await answerers(db, 5);
    const question = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -3) });
    await makeAnswer(db, question.id, people[0].id, { tags: ["generic"] });
    await makeAnswer(db, question.id, people[1].id, { tags: ["generic", "too_long"] });
    await makeAnswer(db, question.id, people[2].id, { tags: ["specific"] });
    await makeAnswer(db, question.id, people[3].id);
    await makeAnswer(db, question.id, people[4].id, { tags: ["generic"], createdAt: addHours(NOW, 1) });

    expect(measure(await booksAt(db, founder.id, NOW), "answers_generic")).toMatchObject({
      value: 2 / 3,
      onRightSide: false,
    });
  });

  it("introductions answered yes: of those answered either way or left past the time to respond", async () => {
    const { db, founder } = await withFounder();
    const ananya = await makeAsker(db);
    const people = await answerers(db, 7);
    const question = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -6) });
    const introduce = async (index: number, input: Parameters<typeof makeIntroduction>[3]) =>
      makeIntroduction(db, await makeAnswer(db, question.id, people[index].id), ananya.id, input);
    const fourDaysAgo = addDays(NOW, -4);

    await introduce(0, { status: "open", createdAt: fourDaysAgo, respondedAt: addHours(fourDaysAgo, 1), feeBasis: "first_free" });
    await introduce(1, { status: "declined", createdAt: fourDaysAgo, respondedAt: addDays(NOW, -2), endedAt: addDays(NOW, -2) });
    await introduce(2, {
      status: "lapsed",
      createdAt: fourDaysAgo,
      endedAt: addHours(fourDaysAgo, RESPONSE_WINDOW_HOURS + 1),
    });
    // Past its time, though the job that marks lapses has not run yet.
    await introduce(3, { status: "offered", createdAt: fourDaysAgo });
    // Still within its time.
    await introduce(4, { status: "offered", createdAt: addHours(NOW, -1) });
    // Taken back before he had his full time to answer: no answer was ever due.
    await introduce(5, { status: "withdrawn", createdAt: fourDaysAgo, endedAt: addHours(fourDaysAgo, 2) });
    // A yes that comes only after now.
    await introduce(6, { status: "open", createdAt: addHours(NOW, -1), respondedAt: addHours(NOW, 1), feeBasis: "paid" });

    expect(measure(await booksAt(db, founder.id, NOW), "introductions_yes")).toMatchObject({
      value: 1 / 4,
      onRightSide: false,
    });
  });

  it("fees refunded: a share of the city's fees, refunds counted once they have happened", async () => {
    const { db, founder } = await withFounder();
    const [rohit] = await answerers(db, 1);
    const elsewhere = await makeAnswerer(db, { city: "pune" });
    await order(db, rohit.id, { createdAt: addDays(NOW, -5) });
    await order(db, rohit.id, { createdAt: addDays(NOW, -5), status: "refunded", refundedAt: addDays(NOW, -1) });
    await order(db, rohit.id, { createdAt: addDays(NOW, -5), status: "refunded", refundedAt: addDays(NOW, 1) });
    await order(db, elsewhere.id, { createdAt: addDays(NOW, -5), status: "refunded", refundedAt: addDays(NOW, -1) });
    await order(db, null, { createdAt: addDays(NOW, -5), status: "refunded", refundedAt: addDays(NOW, -1) });

    expect(measure(await booksAt(db, founder.id, NOW), "fees_refunded")).toMatchObject({
      value: 1 / 3,
      onRightSide: false,
    });
  });

  it("give no share, and no verdict, where there is nothing to divide by", async () => {
    const { db, founder } = await withFounder();
    const books = await booksAt(db, founder.id, NOW);
    for (const one of books.measures) {
      if (one.kind === "share") {
        expect(one.value, one.id).toBeNull();
        expect(one.onRightSide, one.id).toBeNull();
      } else {
        expect(one.value, one.id).toBe(0);
        expect(one.onRightSide, one.id).toBe(false);
      }
    }
  });
});

describe("rows dated after now", () => {
  it("are left out of every figure until their time comes", async () => {
    const { db, founder } = await withFounder();
    const tomorrow = addDays(NOW, 1);
    const ananya = await makeAsker(db, { createdAt: tomorrow, verifiedAt: tomorrow });
    const rohit = await makeAnswerer(db, { createdAt: tomorrow, verifiedAt: tomorrow });
    const question = await makeQuestion(db, ananya.id, { openedAt: tomorrow });
    const answer = await makeAnswer(db, question.id, rohit.id, { createdAt: addHours(tomorrow, 1), tags: ["generic"] });
    const introduction = await makeIntroduction(db, answer, ananya.id, {
      status: "open",
      createdAt: addHours(tomorrow, 2),
      respondedAt: addHours(tomorrow, 3),
      feeBasis: "paid",
      metAskerAt: addHours(tomorrow, 5),
    });
    await message(db, introduction.id, ananya.id, addHours(tomorrow, 4));
    await order(db, rohit.id, { createdAt: addHours(tomorrow, 3), status: "refunded", refundedAt: addHours(tomorrow, 6) });

    const today = await booksAt(db, founder.id, NOW);
    for (const step of today.funnel) expect(step.count, step.id).toBe(0);
    for (const one of today.measures) expect(one.value, one.id).toBe(one.kind === "count" ? 0 : null);
    expect(today.ledger.allTime).toMatchObject({ paid: { count: 0 }, refunded: { count: 0 }, keptInr: 0 });
    expect(today.ledger.allTime.yeses).toEqual({ firstFree: 0, waived: 0, paid: 0 });

    const later = await booksAt(db, founder.id, addDays(NOW, 3));
    expect(steps(later)).toMatchObject({
      joined: [2, null],
      questions: [1, null],
      answered: [1, 1],
      introductions: [1, null],
      saidYes: [1, 1],
      askerWrote: [1, 1],
      met: [1, 1],
    });
    expect(later.ledger.allTime).toMatchObject({ paid: { count: 1 }, refunded: { count: 1 }, keptInr: 0 });
    expect(measure(later, "answers_generic").value).toBe(1);
    expect(measure(later, "introductions_yes").value).toBe(1);
  });
});
