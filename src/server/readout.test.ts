import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { AnswerTag } from "@/config/options";
import { TAG_SUPPRESSION_MIN } from "@/config/rules";
import type { Db } from "@/db";
import { answers, members, profileViews } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { periodStats } from "./board";
import { TAG_LOOKBACK_DAYS, getReadout } from "./readout";

const hoursAgo = (hours: number) => addHours(NOW, -hours);
const daysAgo = (days: number) => addDays(NOW, -days);

/**
 * Rohit's month, in a city of two askers and three answerers.
 *
 * This week, Ananya's question (two days old):
 *   Rohit   read; she asked him a follow-up, opened his profile and introduced herself; he said yes
 *   Imran   not read
 *   Kabir   not read
 * Earlier this month, Meera's question (ten days old):
 *   Rohit   read and passed. She had opened his profile, but before he answered this question
 *   Imran   read; she introduced herself and he stepped back
 * Forty days ago, Ananya's older question: Rohit answered. Too old to count.
 *
 * So over the month the city saw 5 answers and 2 introductions.
 */
async function rohitsMonth() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const meera = await makeAsker(db, { name: "Meera" });
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  const imran = await makeAnswerer(db, { name: "Imran" });
  const kabir = await makeAnswerer(db, { name: "Kabir" });

  const thisWeek = await makeQuestion(db, ananya.id, { openedAt: daysAgo(2) });
  const chosen = await makeAnswer(db, thisWeek.id, rohit.id, {
    createdAt: hoursAgo(48),
    readAt: hoursAgo(40),
    decision: "introduce",
    decidedAt: hoursAgo(30),
    followupText: "Which bill did you photograph last?",
    followupAskedAt: hoursAgo(40),
  });
  await makeAnswer(db, thisWeek.id, imran.id, { createdAt: hoursAgo(47) });
  await makeAnswer(db, thisWeek.id, kabir.id, { createdAt: hoursAgo(46) });
  await db.insert(profileViews).values({ viewerId: ananya.id, subjectId: rohit.id, at: hoursAgo(35) });
  await makeIntroduction(db, chosen, ananya.id, {
    status: "open",
    createdAt: hoursAgo(30),
    respondedAt: hoursAgo(20),
    feeBasis: "first_free",
  });

  const earlier = await makeQuestion(db, meera.id, { openedAt: daysAgo(10) });
  await makeAnswer(db, earlier.id, rohit.id, {
    createdAt: daysAgo(9),
    readAt: daysAgo(8),
    decision: "pass",
    decidedAt: daysAgo(8),
  });
  const imransAnswer = await makeAnswer(db, earlier.id, imran.id, {
    createdAt: daysAgo(9),
    readAt: daysAgo(8),
    decision: "introduce",
    decidedAt: daysAgo(8),
  });
  await makeIntroduction(db, imransAnswer, meera.id, {
    status: "declined",
    createdAt: daysAgo(8),
    respondedAt: daysAgo(7),
  });
  // Meera opened Rohit's profile before he wrote this answer, and Imran's after his.
  await db.insert(profileViews).values([
    { viewerId: meera.id, subjectId: rohit.id, at: daysAgo(9.5) },
    { viewerId: meera.id, subjectId: imran.id, at: daysAgo(8) },
  ]);

  const old = await makeQuestion(db, ananya.id, { openedAt: daysAgo(40), status: "closed" });
  await makeAnswer(db, old.id, rohit.id, { createdAt: daysAgo(39), readAt: daysAgo(38), decision: "keep", decidedAt: daysAgo(38) });

  return { db, ananya, meera, rohit, imran, kabir };
}

/** One more asker reads one more of Rohit's answers and tags it. */
async function taggedBy(db: Db, rohitId: string, tags: AnswerTag[], createdAt: Date, askerId?: string) {
  const asker = askerId ?? (await makeAsker(db)).id;
  const question = await makeQuestion(db, asker, { openedAt: createdAt });
  await makeAnswer(db, question.id, rohitId, { createdAt, readAt: createdAt, decision: "keep", decidedAt: createdAt, tags });
  return asker;
}

describe("who gets a Readout", () => {
  it("nobody without an account or a profile", async () => {
    const db = await createTestDb();
    expect(await getReadout(db, "00000000-0000-4000-8000-000000000000", NOW)).toBeNull();
  });

  it("not a member who only asks", async () => {
    const { db, ananya } = await rohitsMonth();
    expect(await getReadout(db, ananya.id, NOW)).toBeNull();
  });

  it.each(["onboarding", "paused", "suspended"] as const)("not an answerer whose membership is %s", async (status) => {
    const { db, rohit } = await rohitsMonth();
    await db.update(members).set({ status }).where(eq(members.userId, rohit.id));

    expect(await getReadout(db, rohit.id, NOW)).toBeNull();
  });

  it("a man still waiting for a place does, with his position and the city's figures", async () => {
    const { db } = await rohitsMonth();
    await makeAnswerer(db, { admittedAt: null, createdAt: daysAgo(3) });
    const vikram = await makeAnswerer(db, { name: "Vikram", admittedAt: null, createdAt: daysAgo(1) });

    const readout = await getReadout(db, vikram.id, NOW);
    expect(readout?.place).toEqual({ admitted: false, position: 2 });
    expect(readout?.mine.month).toEqual({
      written: 0,
      read: 0,
      profilesOpened: 0,
      followupsReceived: 0,
      introductions: 0,
      saidYes: 0,
    });
    expect(readout?.city.month.answers).toBe(5);
    expect(readout?.luck).toBeNull(); // he has written nothing, so there is no luck to describe
  });
});

describe("what happened to his own answers", () => {
  it("counts the last seven days", async () => {
    const { db, rohit } = await rohitsMonth();
    const readout = await getReadout(db, rohit.id, NOW);

    expect(readout?.mine.week).toEqual({
      written: 1,
      read: 1,
      profilesOpened: 1,
      followupsReceived: 1,
      introductions: 1,
      saidYes: 1,
    });
  });

  it("counts the last twenty-eight days", async () => {
    const { db, rohit } = await rohitsMonth();
    const readout = await getReadout(db, rohit.id, NOW);

    expect(readout?.mine.month).toEqual({
      written: 2, // not the one from forty days ago
      read: 2,
      profilesOpened: 1, // Meera's look came before his answer to her, so it does not count
      followupsReceived: 1,
      introductions: 1,
      saidYes: 1,
    });
  });

  it("does not count an introduction he stepped back from as a yes", async () => {
    const { db, imran } = await rohitsMonth();
    const readout = await getReadout(db, imran.id, NOW);

    expect(readout?.mine.month).toMatchObject({ written: 2, read: 1, profilesOpened: 1, introductions: 1, saidYes: 0 });
    expect(readout?.mine.week).toMatchObject({ written: 1, read: 0, profilesOpened: 0, introductions: 0 });
  });

  it("does not count someone else opening his profile, only the person who asked that question", async () => {
    const { db, meera, kabir } = await rohitsMonth();
    // Kabir answered Ananya's question. Meera, who never heard from him, opens his profile.
    await db.insert(profileViews).values({ viewerId: meera.id, subjectId: kabir.id, at: hoursAgo(1) });

    expect((await getReadout(db, kabir.id, NOW))?.mine.week.profilesOpened).toBe(0);
  });
});

describe("his place and allowance", () => {
  it("shows that he has a place, the city's allowance, and how much of it he has used", async () => {
    const { db, rohit } = await rohitsMonth();
    const readout = await getReadout(db, rohit.id, NOW);

    expect(readout?.place).toEqual({ admitted: true, position: null });
    // One question this week makes room for 8 answers; 3 answerers would get 2.67 each, rounded up to 3.
    expect(readout?.allowance).toEqual({ perWeek: 3, usedThisWeek: 1 });
  });
});

describe("the city beside him", () => {
  it("is the same figures the Board shows for his city", async () => {
    const { db, rohit } = await rohitsMonth();
    const readout = await getReadout(db, rohit.id, NOW);

    expect(readout?.city.week).toEqual(await periodStats(db, "bengaluru", 7, NOW));
    expect(readout?.city.month).toEqual(await periodStats(db, "bengaluru", 28, NOW));
    expect(readout?.city.month).toMatchObject({ answers: 5, introductions: 2, introductionsPerAnswer: 0.4 });
  });
});

describe("luck or signal", () => {
  it("says how many people with his number of answers would have had no introduction", async () => {
    const { db, rohit } = await rohitsMonth();
    const readout = await getReadout(db, rohit.id, NOW);

    // The city's rate is 2 introductions for 5 answers. With 2 answers,
    // 0.6 x 0.6 = 0.36 of people would have had none.
    expect(readout?.luck?.answers).toBe(2);
    expect(readout?.luck?.cityRate).toBe(0.4);
    expect(readout?.luck?.shareWithNone).toBeCloseTo(0.36);
    expect(readout?.luck?.inTen).toBe("about 4 in 10");
  });

  it("says nothing when he wrote nothing this month, even though the city has a rate", async () => {
    const { db } = await rohitsMonth();
    const dev = await makeAnswerer(db, { name: "Dev" });

    const readout = await getReadout(db, dev.id, NOW);
    expect(readout?.city.month.introductionsPerAnswer).not.toBeNull();
    expect(readout?.luck).toBeNull();
  });

  it("says nothing when the city has no rate to compare with", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    // His only answer this month was to a question in another city, so his own city has no answers at all.
    const elsewhere = await makeQuestion(db, ananya.id, { city: "pune", openedAt: daysAgo(2) });
    await makeAnswer(db, elsewhere.id, rohit.id, { createdAt: daysAgo(1) });

    const readout = await getReadout(db, rohit.id, NOW);
    expect(readout?.mine.month.written).toBe(1);
    expect(readout?.city.month.introductionsPerAnswer).toBeNull();
    expect(readout?.luck).toBeNull();
  });
});

describe("tags", () => {
  it(`stay hidden until ${TAG_SUPPRESSION_MIN} different askers have tagged his answers`, async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    await taggedBy(db, rohit.id, ["specific", "funny"], daysAgo(60));
    await taggedBy(db, rohit.id, ["specific"], daysAgo(50));
    await taggedBy(db, rohit.id, ["specific", "generic"], daysAgo(40));
    const fourth = await taggedBy(db, rohit.id, ["funny"], daysAgo(30));
    expect((await getReadout(db, rohit.id, NOW))?.tags).toBeNull();

    // A fifth tagged answer, but from the fourth asker again: still only four different people.
    await taggedBy(db, rohit.id, ["thoughtful"], daysAgo(20), fourth);
    // A fifth asker who read him without tagging does not count either.
    await taggedBy(db, rohit.id, [], daysAgo(15));
    expect((await getReadout(db, rohit.id, NOW))?.tags).toBeNull();

    await taggedBy(db, rohit.id, ["too_long"], daysAgo(10));
    expect((await getReadout(db, rohit.id, NOW))?.tags).toEqual([
      { tag: "specific", count: 3 },
      { tag: "funny", count: 2 },
      { tag: "thoughtful", count: 1 },
      { tag: "generic", count: 1 },
      { tag: "too_long", count: 1 },
    ]);
  });

  it("look back only so far, so an old reader does not lift the cover", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    for (let index = 0; index < TAG_SUPPRESSION_MIN - 1; index += 1) {
      await taggedBy(db, rohit.id, ["specific"], daysAgo(10 + index));
    }
    await taggedBy(db, rohit.id, ["generic"], daysAgo(TAG_LOOKBACK_DAYS + 1));

    expect((await getReadout(db, rohit.id, NOW))?.tags).toBeNull();
  });
});

describe("what a Readout must never say", () => {
  it("nothing about kept or passed answers, and nothing that identifies an asker", async () => {
    const { db, ananya, meera, rohit } = await rohitsMonth();
    // Enough tags for the tag list to appear as well, so every part of the report is checked.
    for (let index = 0; index < TAG_SUPPRESSION_MIN; index += 1) await taggedBy(db, rohit.id, ["funny"], daysAgo(20 + index));

    const readout = await getReadout(db, rohit.id, NOW);
    expect(readout?.tags).not.toBeNull();
    const text = JSON.stringify(readout);

    for (const secret of [ananya.id, meera.id, "Ananya", "Meera", ananya.email, "photograph"]) {
      expect(text).not.toContain(secret);
    }
    for (const word of ["kept", "keep", "pass", "decision", "decided", "askerId"]) {
      expect(text.toLowerCase()).not.toContain(word.toLowerCase());
    }
  });

  it("is the same whether she kept his answer or passed it", async () => {
    const { db, rohit } = await rohitsMonth();
    const before = await getReadout(db, rohit.id, NOW);

    // Every decision on his answers is flipped.
    const mine = await db.select().from(answers).where(eq(answers.answererId, rohit.id));
    for (const answer of mine) {
      const flipped = answer.decision === "pass" ? "keep" : "pass";
      await db.update(answers).set({ decision: flipped }).where(eq(answers.id, answer.id));
    }

    expect(await getReadout(db, rohit.id, NOW)).toEqual(before);
  });
});

describe("tags arrive a whole block of readers at a time", () => {
  it("holds back a new reader's tags, and a shown reader's tags on a new answer, until enough others have tagged too", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const first: string[] = [];
    for (let index = 0; index < TAG_SUPPRESSION_MIN; index += 1) {
      first.push(await taggedBy(db, rohit.id, ["specific"], daysAgo(30 - index)));
    }
    const shown = (await getReadout(db, rohit.id, NOW))?.tags;
    expect(shown).toEqual([{ tag: "specific", count: TAG_SUPPRESSION_MIN }]);

    // A new reader, and one of the first readers again on a new answer: after each "read" notice, nothing moves.
    await taggedBy(db, rohit.id, ["generic"], daysAgo(10));
    expect((await getReadout(db, rohit.id, NOW))?.tags).toEqual(shown);
    await taggedBy(db, rohit.id, ["too_long"], daysAgo(9), first[0]);
    expect((await getReadout(db, rohit.id, NOW))?.tags).toEqual(shown);

    // When the unfinished block has readers enough (those two and three more), it shows whole.
    for (let index = 0; index < TAG_SUPPRESSION_MIN - 2; index += 1) {
      await taggedBy(db, rohit.id, ["funny"], daysAgo(5 - index));
    }
    expect((await getReadout(db, rohit.id, NOW))?.tags).toEqual([
      { tag: "specific", count: TAG_SUPPRESSION_MIN },
      { tag: "funny", count: TAG_SUPPRESSION_MIN - 2 },
      { tag: "generic", count: 1 },
      { tag: "too_long", count: 1 },
    ]);
  });

  it("drops a block whole once its oldest answer is past the lookback, never one reader at a time", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    for (let index = 0; index < TAG_SUPPRESSION_MIN; index += 1) {
      await taggedBy(db, rohit.id, ["specific"], daysAgo(TAG_LOOKBACK_DAYS - 2 - index));
    }
    for (let index = 0; index < TAG_SUPPRESSION_MIN; index += 1) {
      await taggedBy(db, rohit.id, ["funny"], daysAgo(20 - index));
    }
    expect((await getReadout(db, rohit.id, NOW))?.tags).toEqual([
      { tag: "specific", count: TAG_SUPPRESSION_MIN },
      { tag: "funny", count: TAG_SUPPRESSION_MIN },
    ]);

    // Three days on, the oldest answer of the first block is past the lookback: the whole block goes.
    expect((await getReadout(db, rohit.id, addDays(NOW, 3)))?.tags).toEqual([{ tag: "funny", count: TAG_SUPPRESSION_MIN }]);
  });
});
