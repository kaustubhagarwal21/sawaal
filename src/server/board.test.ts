import { describe, expect, it } from "vitest";

import { INTRODUCTION_FEE_INR } from "@/config/rules";
import { orders } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { countedUpTo, getBoard, median, periodStats } from "./board";

const hoursAgo = (hours: number) => addHours(NOW, -hours);
const daysAgo = (days: number) => addDays(NOW, -days);

/**
 * NOW is 17:30 in India, so the last whole day ended 17.5 hours before it:
 * what people did after that shows on the Board only tomorrow.
 */
const TODAY_BEGAN = addHours(NOW, -17.5);

/**
 * A city small enough to count on your fingers.
 *
 * Three askers. Four answerers with a place (Rohit, Imran, Kabir and Dev, who
 * writes nothing) and one waiting (Vikram).
 *
 * This week (question one, two days old):
 *   Rohit's answer   read after 4 hours    she introduced herself, he said yes (free), they met
 *   Imran's answer   read after 10 hours   she introduced herself, he stepped back
 *   Kabir's answer   not read
 * Earlier this month (question two, ten days old):
 *   Rohit's answer   read after 20 hours   she introduced herself, he said yes and paid
 *   Imran's answer   read after 6 hours
 * Forty days ago (question three): one answer, one order. Too old to count.
 * Pune: a question, an answer and an order. Another city, never counted.
 */
async function smallCity() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const meera = await makeAsker(db, { name: "Meera" });
  await makeAsker(db, { name: "Priya" });
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  const imran = await makeAnswerer(db, { name: "Imran" });
  const kabir = await makeAnswerer(db, { name: "Kabir" });
  await makeAnswerer(db, { name: "Dev" });
  await makeAnswerer(db, { name: "Vikram", admittedAt: null });

  const one = await makeQuestion(db, ananya.id, { openedAt: daysAgo(2) });
  const rohitOne = await makeAnswer(db, one.id, rohit.id, { createdAt: hoursAgo(48), readAt: hoursAgo(44) });
  const imranOne = await makeAnswer(db, one.id, imran.id, { createdAt: hoursAgo(47), readAt: hoursAgo(37) });
  await makeAnswer(db, one.id, kabir.id, { createdAt: hoursAgo(46) });
  await makeIntroduction(db, rohitOne, ananya.id, {
    status: "open",
    createdAt: hoursAgo(40),
    respondedAt: hoursAgo(30),
    feeBasis: "first_free",
    metAskerAt: hoursAgo(20),
  });
  await makeIntroduction(db, imranOne, ananya.id, {
    status: "declined",
    createdAt: hoursAgo(36),
    respondedAt: hoursAgo(30),
  });

  const two = await makeQuestion(db, meera.id, { openedAt: daysAgo(10) });
  const rohitTwo = await makeAnswer(db, two.id, rohit.id, {
    createdAt: daysAgo(9),
    readAt: addHours(daysAgo(9), 20),
  });
  await makeAnswer(db, two.id, imran.id, { createdAt: daysAgo(9), readAt: addHours(daysAgo(9), 6) });
  const paidFor = await makeIntroduction(db, rohitTwo, meera.id, {
    status: "closed",
    createdAt: daysAgo(8),
    respondedAt: addHours(daysAgo(8), 1),
    feeBasis: "paid",
    endedAt: daysAgo(3),
  });

  const three = await makeQuestion(db, ananya.id, { openedAt: daysAgo(40), status: "closed" });
  await makeAnswer(db, three.id, rohit.id, { createdAt: daysAgo(39), readAt: daysAgo(38) });

  const punekar = await makeAsker(db, { city: "pune" });
  const puneMan = await makeAnswerer(db, { city: "pune" });
  const inPune = await makeQuestion(db, punekar.id, { city: "pune", openedAt: daysAgo(1) });
  await makeAnswer(db, inPune.id, puneMan.id, { createdAt: hoursAgo(20), readAt: hoursAgo(19) });

  await db.insert(orders).values([
    // Rohit paid for his second introduction and it stood.
    { userId: rohit.id, introductionId: paidFor.id, amountInr: INTRODUCTION_FEE_INR, createdAt: addHours(daysAgo(8), 1) },
    // Imran paid five days ago and was refunded.
    {
      userId: imran.id,
      amountInr: INTRODUCTION_FEE_INR,
      status: "refunded",
      createdAt: daysAgo(5),
      refundedAt: daysAgo(4),
      refundReason: "She did not reply.",
    },
    { userId: rohit.id, amountInr: INTRODUCTION_FEE_INR, createdAt: daysAgo(40) },
    { userId: puneMan.id, amountInr: INTRODUCTION_FEE_INR, createdAt: daysAgo(1) },
  ]);

  return { db, ananya, rohit, one };
}

describe("the median", () => {
  it("is the middle value of an odd number of values, in any order", () => {
    expect(median([9, 1, 5])).toBe(5);
    expect(median([7])).toBe(7);
  });

  it("is halfway between the middle two of an even number of values", () => {
    expect(median([4, 10, 20, 6])).toBe(8);
  });

  it("is null, not zero, when there is nothing to take a median of", () => {
    expect(median([])).toBeNull();
  });

  it("sorts by size, so 10 does not come before 9, and leaves its input alone", () => {
    const values = [10, 9, 100];
    expect(median(values)).toBe(10);
    expect(values).toEqual([10, 9, 100]);
  });
});

describe("a city's figures for a period", () => {
  it("counts the last seven days", async () => {
    const { db } = await smallCity();
    const week = await periodStats(db, "bengaluru", 7, NOW);

    expect(week).toMatchObject({
      days: 7,
      questions: 1,
      answers: 3,
      answersRead: 2,
      medianHoursToRead: 7, // halfway between 4 and 10
      introductions: 2,
      saidYes: 1, // Imran responded too, but by stepping back
      firstMeetings: 1,
    });
    expect(week.shareRead).toBeCloseTo(2 / 3);
    expect(week.introductionsPerAnswer).toBeCloseTo(2 / 3);
  });

  it("counts the last twenty-eight days", async () => {
    const { db } = await smallCity();

    expect(await periodStats(db, "bengaluru", 28, NOW)).toEqual({
      days: 28,
      questions: 2,
      answers: 5,
      answersRead: 4,
      shareRead: 0.8,
      medianHoursToRead: 8, // 4, 6, 10, 20: halfway between 6 and 10
      introductions: 3,
      saidYes: 2, // one free, one paid; it counts even though that conversation has since closed
      firstMeetings: 1,
      introductionsPerAnswer: 0.6,
    });
  });

  it("counts a meeting when either of the two says so", async () => {
    const { db, ananya, one } = await smallCity();
    const dev = await makeAnswerer(db);
    const answer = await makeAnswer(db, one.id, dev.id, { createdAt: hoursAgo(30), readAt: hoursAgo(29) });
    await makeIntroduction(db, answer, ananya.id, {
      status: "open",
      createdAt: hoursAgo(28),
      respondedAt: hoursAgo(27),
      feeBasis: "waiver",
      metAnswererAt: hoursAgo(24),
    });

    expect((await periodStats(db, "bengaluru", 7, NOW)).firstMeetings).toBe(2);
  });

  it("leaves out anything dated after the moment it is asked about", async () => {
    const { db } = await smallCity();
    // Looking back from a week ago, this week's question, its three answers
    // and its two introductions do not exist yet.
    const earlier = await periodStats(db, "bengaluru", 7, daysAgo(7));

    expect(earlier).toMatchObject({ questions: 1, answers: 2, answersRead: 2, introductions: 1, firstMeetings: 0 });
  });

  it("shows blanks, not zeros or guesses, for a city where nothing has happened", async () => {
    const db = await createTestDb();

    expect(await periodStats(db, "hyderabad", 7, NOW)).toEqual({
      days: 7,
      questions: 0,
      answers: 0,
      answersRead: 0,
      shareRead: null,
      medianHoursToRead: null,
      introductions: 0,
      saidYes: 0,
      firstMeetings: 0,
      introductionsPerAnswer: null,
    });
  });
});

describe("the Board", () => {
  it("names the city and gives its counts, with the waiting included in the ratio", async () => {
    const { db } = await smallCity();
    const board = await getBoard(db, "bengaluru", NOW);

    expect(board.city).toBe("bengaluru");
    expect(board.cityName).toBe("Bengaluru");
    expect(board.numbers).toEqual({
      city: "bengaluru",
      askers: 3,
      questionsThisWeek: 1,
      capacity: 8,
      admittedAnswerers: 4,
      waitingAnswerers: 1,
      allowance: 2, // 8 places among 4 people
    });
    expect(board.answerersPerAsker).toBe(1.7); // 5 answerers for 3 askers is 1.666...
  });

  it("gives the week and the month side by side", async () => {
    const { db } = await smallCity();
    const board = await getBoard(db, "bengaluru", NOW);

    expect(board.periods.week).toEqual(await periodStats(db, "bengaluru", 7, NOW));
    expect(board.periods.month).toEqual(await periodStats(db, "bengaluru", 28, NOW));
  });

  it("adds up the month's money: what was paid, what went back, and what was kept", async () => {
    const { db } = await smallCity();
    const board = await getBoard(db, "bengaluru", NOW);

    expect(board.money).toEqual({
      paidInr: 2 * INTRODUCTION_FEE_INR, // not the order from forty days ago, nor the one from Pune
      refundedInr: INTRODUCTION_FEE_INR,
      keptInr: INTRODUCTION_FEE_INR,
      introductionsFree: 1,
      introductionsPaid: 1,
    });
  });

  it("describes the answerer in the middle, counting those who wrote nothing and not those still waiting", async () => {
    const { db } = await smallCity();
    const board = await getBoard(db, "bengaluru", NOW);

    // Rohit, Imran, Kabir, Dev:
    //   written        2, 2, 1, 0   median 1.5
    //   read           2, 2, 0, 0   median 1
    //   introductions  2, 1, 0, 0   median 0.5; two of the four had at least one
    expect(board.typicalAnswerer).toEqual({
      answersWritten: 1.5,
      answersRead: 1,
      introductions: 0.5,
      shareWithAnIntroduction: 0.5,
    });
  });

  it("is all zeros and blanks for a city with nobody in it", async () => {
    const db = await createTestDb();
    const board = await getBoard(db, "mumbai", NOW);

    expect(board.cityName).toBe("Mumbai");
    expect(board.answerersPerAsker).toBeNull();
    expect(board.money).toEqual({ paidInr: 0, refundedInr: 0, keptInr: 0, introductionsFree: 0, introductionsPaid: 0 });
    expect(board.typicalAnswerer).toEqual({
      answersWritten: null,
      answersRead: null,
      introductions: null,
      shareWithAnIntroduction: null,
    });
  });

  it("contains counts only: no member's name or id appears anywhere in it", async () => {
    const { db, ananya, rohit } = await smallCity();
    const text = JSON.stringify(await getBoard(db, "bengaluru", NOW));

    for (const secret of [ananya.id, rohit.id, "Ananya", "Rohit"]) expect(text).not.toContain(secret);
  });
});

describe("what can be learnt by watching the Board", () => {
  it("counts what people did up to the end of the last whole day in India, and questions up to now", async () => {
    const { db } = await smallCity();
    expect(countedUpTo(NOW)).toEqual(TODAY_BEGAN);
    const before = await periodStats(db, "bengaluru", 7, NOW);

    // Today a question is posted, eight answers come in, and she passes all eight in one tap.
    const today = await makeQuestion(db, (await makeAsker(db)).id, { openedAt: hoursAgo(10) });
    for (let index = 0; index < 8; index += 1) {
      const writer = await makeAnswerer(db);
      await makeAnswer(db, today.id, writer.id, {
        createdAt: hoursAgo(9),
        readAt: hoursAgo(2),
        decision: "pass",
        decidedAt: hoursAgo(2),
      });
    }

    // The question shows at once; nothing about the answers does, so the batch cannot be seen as a batch.
    expect(await periodStats(db, "bengaluru", 7, NOW)).toEqual({ ...before, questions: before.questions + 1 });

    // The next morning they arrive with the rest of the day's.
    const nextMorning = addHours(TODAY_BEGAN, 25);
    expect(await periodStats(db, "bengaluru", 7, nextMorning)).toMatchObject({
      answers: before.answers + 8,
      answersRead: before.answersRead + 8,
    });
  });

  it("shows a fee, and a refund, the next morning and not the moment they happen", async () => {
    const { db, rohit } = await smallCity();
    const before = (await getBoard(db, "bengaluru", NOW)).money;

    await db.insert(orders).values([
      { userId: rohit.id, amountInr: INTRODUCTION_FEE_INR, createdAt: hoursAgo(3) },
      {
        userId: rohit.id,
        amountInr: INTRODUCTION_FEE_INR,
        status: "refunded",
        createdAt: daysAgo(2),
        refundedAt: hoursAgo(1),
        refundReason: "She did not reply.",
      },
    ]);

    // The refunded fee was paid two days ago, so it shows as paid; its refund, made today, does not show yet.
    const now = (await getBoard(db, "bengaluru", NOW)).money;
    expect(now).toEqual({ ...before, paidInr: before.paidInr + INTRODUCTION_FEE_INR, keptInr: before.keptInr + INTRODUCTION_FEE_INR });

    const nextMorning = (await getBoard(db, "bengaluru", addHours(TODAY_BEGAN, 25))).money;
    expect(nextMorning).toMatchObject({
      paidInr: before.paidInr + 2 * INTRODUCTION_FEE_INR,
      refundedInr: before.refundedInr + INTRODUCTION_FEE_INR,
    });
  });

  it("works the ratio out from rough counts, so that one more asker does not move it", async () => {
    const db = await createTestDb();
    for (let index = 0; index < 20; index += 1) await makeAsker(db);
    for (let index = 0; index < 60; index += 1) await makeAnswerer(db);
    expect((await getBoard(db, "bengaluru", NOW)).answerersPerAsker).toBe(3);

    // Exactly, 60 for 21 would be 2.9.
    await makeAsker(db);
    const board = await getBoard(db, "bengaluru", NOW);
    expect(board.answerersPerAsker).toBe(3);
    expect(board.numbers.askers).toBe(21);
  });
});
