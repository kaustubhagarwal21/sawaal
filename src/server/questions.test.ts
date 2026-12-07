import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  ANSWERS_PER_QUESTION,
  FAIR_DRAW_HOURS,
  FAIR_DRAW_LOOKBACK_DAYS,
  FAIR_DRAW_SIZE,
  KEEP_DAYS,
  MAX_INTRODUCTIONS_PER_QUESTION,
  MIN_AGE,
  QUESTION_MIN_CHARS,
  QUESTION_OPEN_DAYS,
  UNREAD_RETURN_DAYS,
} from "@/config/rules";
import { findCard } from "@/content/question-cards";
import type { Db } from "@/db";
import { answers, blocks, events, members, questionOffers, questions } from "@/db/schema";
import { readingOrder } from "@/lib/fair-draw";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { openQuestionsFor, whyCannotAnswer } from "./eligibility";
import { updateProfile } from "./members";
import {
  canPostQuestion,
  closeQuestion,
  getQuestionForAsker,
  myQuestions,
  postQuestion,
  stubPreview,
  type QuestionInput,
} from "./questions";

/** A card from the library with filters that suit the usual answerer (26 years old). */
const FROM_A_CARD: QuestionInput = {
  cardId: "money-home",
  minAge: 24,
  maxAge: 31,
  intents: [],
  requireSharedLanguage: false,
  requireSameHomeState: false,
  showLanguagesInStub: false,
};

const IN_HER_OWN_WORDS: QuestionInput = {
  ...FROM_A_CARD,
  cardId: undefined,
  text: "What is the best meal you have cooked for someone else?",
};

async function oneOfEach() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  return { db, ananya, rohit };
}

async function offeredIds(db: Db, questionId: string): Promise<string[]> {
  const rows = await db.select().from(questionOffers).where(eq(questionOffers.questionId, questionId));
  return rows.map((row) => row.memberId);
}

async function findQuestion(db: Db, questionId: string) {
  const rows = await db.select().from(questions).where(eq(questions.id, questionId));
  return rows[0];
}

describe("posting a question", () => {
  it("opens a question from a card, in her city, dated by the app's clock", async () => {
    const { db, ananya, rohit } = await oneOfEach();

    const result = await postQuestion(db, ananya.id, { ...FROM_A_CARD, text: "ignored when a card is chosen" }, NOW);

    expect(result).toMatchObject({ ok: true, eligible: 1, offered: 1 });
    if (!result.ok) return;
    const saved = await findQuestion(db, result.questionId);
    expect(saved).toMatchObject({
      askerId: ananya.id,
      city: "bengaluru",
      cardId: "money-home",
      text: findCard("money-home")!.text,
      minAge: 24,
      maxAge: 31,
      status: "open",
    });
    expect(saved.openedAt.getTime()).toBe(NOW.getTime());
    expect(await offeredIds(db, result.questionId)).toEqual([rohit.id]);

    const posted = await db.select().from(events).where(eq(events.type, "question_posted"));
    expect(posted).toHaveLength(1);
    expect(posted[0].userId).toBe(ananya.id);
    expect(posted[0].at.getTime()).toBe(NOW.getTime());
  });

  it("accepts a question in her own words, tidied", async () => {
    const { db, ananya } = await oneOfEach();

    const result = await postQuestion(
      db,
      ananya.id,
      { ...IN_HER_OWN_WORDS, text: "  What is the best meal   you have cooked for someone else?  " },
      NOW,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const saved = await findQuestion(db, result.questionId);
    expect(saved.text).toBe("What is the best meal you have cooked for someone else?");
    expect(saved.cardId).toBeNull();
  });

  it("stores her filters and whether the stub shows her languages", async () => {
    const { db, ananya } = await oneOfEach();

    const result = await postQuestion(
      db,
      ananya.id,
      {
        ...FROM_A_CARD,
        intents: ["marriage_soon", "long_term"],
        requireSharedLanguage: true,
        requireSameHomeState: true,
        showLanguagesInStub: true,
      },
      NOW,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const view = await getQuestionForAsker(db, ananya.id, result.questionId, NOW);
    expect(view?.filters).toEqual({
      minAge: 24,
      maxAge: 31,
      intents: ["long_term", "marriage_soon"],
      requireSharedLanguage: true,
      requireSameHomeState: true,
      showLanguagesInStub: true,
    });
  });

  it("lets in someone who was waiting for a place, because asking creates room", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const vikram = await makeAnswerer(db, { name: "Vikram", admittedAt: null });

    const result = await postQuestion(db, ananya.id, FROM_A_CARD, NOW);

    expect(result.ok).toBe(true);
    const [after] = await db.select().from(members).where(eq(members.userId, vikram.id));
    expect(after.admittedAt?.getTime()).toBe(NOW.getTime());
  });
});

describe("what stops her posting", () => {
  it("not_an_asker: she has no active membership that includes asking", async () => {
    const { db, ananya, rohit } = await oneOfEach();

    expect(await postQuestion(db, rohit.id, FROM_A_CARD, NOW)).toMatchObject({ ok: false, error: "not_an_asker" });
    expect(await postQuestion(db, randomUUID(), FROM_A_CARD, NOW)).toMatchObject({ ok: false, error: "not_an_asker" });

    await db.update(members).set({ status: "paused" }).where(eq(members.userId, ananya.id));
    expect(await postQuestion(db, ananya.id, FROM_A_CARD, NOW)).toMatchObject({ ok: false, error: "not_an_asker" });
    expect(await canPostQuestion(db, ananya.id, NOW)).toMatchObject({ ok: false, error: "not_an_asker" });
  });

  it("not_verified: only someone whose identity has been checked may ask", async () => {
    const db = await createTestDb();
    const unverified = await makeAsker(db, { verification: "none", verifiedAt: null });

    expect(await postQuestion(db, unverified.id, FROM_A_CARD, NOW)).toMatchObject({ ok: false, error: "not_verified" });
    expect(await canPostQuestion(db, unverified.id, NOW)).toMatchObject({ ok: false, error: "not_verified" });
  });

  it("city_not_open: her city has not opened", async () => {
    const db = await createTestDb();
    const inPune = await makeAsker(db, { city: "pune" });

    expect(await postQuestion(db, inPune.id, FROM_A_CARD, NOW)).toMatchObject({ ok: false, error: "city_not_open" });
    expect(await canPostQuestion(db, inPune.id, NOW)).toMatchObject({ ok: false, error: "city_not_open" });
  });

  it("answers_waiting: an answer to an earlier question still has no decision", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const earlier = await makeQuestion(db, ananya.id, { status: "closed", closedAt: NOW });
    const answer = await makeAnswer(db, earlier.id, rohit.id);

    const refused = await postQuestion(db, ananya.id, FROM_A_CARD, NOW);
    expect(refused).toMatchObject({ ok: false, error: "answers_waiting" });
    expect(refused.ok ? "" : refused.message).toContain("one tap");
    expect(await canPostQuestion(db, ananya.id, NOW)).toMatchObject({ ok: false, error: "answers_waiting" });

    // Keeping it is a decision. So is letting it time out: that answer has gone back to its writer.
    await db.update(answers).set({ decision: "keep", decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));
    expect(await canPostQuestion(db, ananya.id, NOW)).toEqual({ ok: true });
    await db
      .update(answers)
      .set({ decision: null, decidedAt: null, createdAt: addDays(NOW, -UNREAD_RETURN_DAYS), slotReturnedAt: NOW })
      .where(eq(answers.id, answer.id));
    expect(await canPostQuestion(db, ananya.id, NOW)).toEqual({ ok: true });
  });

  it("question_still_open: her last question is still taking answers, until she closes it", async () => {
    const { db, ananya } = await oneOfEach();
    const earlier = await makeQuestion(db, ananya.id);

    const refused = await postQuestion(db, ananya.id, FROM_A_CARD, NOW);
    expect(refused).toMatchObject({ ok: false, error: "question_still_open" });
    expect(await canPostQuestion(db, ananya.id, NOW)).toMatchObject({ ok: false, error: "question_still_open" });

    expect(await closeQuestion(db, ananya.id, earlier.id, NOW)).toEqual({ ok: true });
    expect(await canPostQuestion(db, ananya.id, NOW)).toEqual({ ok: true });
    expect((await postQuestion(db, ananya.id, FROM_A_CARD, NOW)).ok).toBe(true);
  });

  it("reports what is in the way before it looks at what she wrote", async () => {
    const { db, ananya } = await oneOfEach();
    await makeQuestion(db, ananya.id);

    const refused = await postQuestion(db, ananya.id, { ...FROM_A_CARD, cardId: "no-such-card", minAge: 3 }, NOW);
    expect(refused).toMatchObject({ ok: false, error: "question_still_open" });
  });

  it("unknown_card: the card is not in the library", async () => {
    const { db, ananya } = await oneOfEach();

    const refused = await postQuestion(db, ananya.id, { ...FROM_A_CARD, cardId: "no-such-card" }, NOW);
    expect(refused).toMatchObject({ ok: false, error: "unknown_card" });
  });

  it("bad_text: her own words are too short, missing, or carry contact details", async () => {
    const { db, ananya } = await oneOfEach();

    const tooShort = await postQuestion(db, ananya.id, { ...IN_HER_OWN_WORDS, text: "Tea or coffee?" }, NOW);
    expect(tooShort).toMatchObject({ ok: false, error: "bad_text" });
    expect(tooShort.ok ? "" : tooShort.message).toContain(String(QUESTION_MIN_CHARS));

    const missing = await postQuestion(db, ananya.id, { ...IN_HER_OWN_WORDS, text: undefined }, NOW);
    expect(missing).toMatchObject({ ok: false, error: "bad_text" });

    const withNumber = await postQuestion(
      db,
      ananya.id,
      { ...IN_HER_OWN_WORDS, text: "Tell me about your Sunday on 98765 43210 please" },
      NOW,
    );
    expect(withNumber).toMatchObject({ ok: false, error: "bad_text" });
    expect(await db.select().from(questions)).toHaveLength(0);
  });

  it.each([
    ["an age below adulthood", { minAge: MIN_AGE - 1 }],
    ["an oldest age below the youngest", { minAge: 30, maxAge: 29 }],
    ["an absurd oldest age", { maxAge: 71 }],
    ["an age that is not a whole number", { minAge: 24.5 }],
    ["an intent that does not exist", { intents: ["long_term", "wealthy"] }],
  ])("bad_filters: %s", async (_what, difference) => {
    const { db, ananya } = await oneOfEach();

    const refused = await postQuestion(db, ananya.id, { ...FROM_A_CARD, ...difference }, NOW);
    expect(refused).toMatchObject({ ok: false, error: "bad_filters" });
    expect(await db.select().from(questions)).toHaveLength(0);
  });
});

describe("one open question at a time", () => {
  it("closes an earlier question that had filled up when she posts the next", async () => {
    const { db, ananya } = await oneOfEach();
    const earlier = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -2) });
    for (let index = 0; index < ANSWERS_PER_QUESTION; index += 1) {
      const someone = await makeAnswerer(db);
      await makeAnswer(db, earlier.id, someone.id, { decision: "pass", decidedAt: NOW, readAt: NOW });
    }

    const result = await postQuestion(db, ananya.id, FROM_A_CARD, NOW);

    expect(result.ok).toBe(true);
    const before = await findQuestion(db, earlier.id);
    expect(before.status).toBe("closed");
    expect(before.closedAt?.getTime()).toBe(NOW.getTime());
  });

  it("closes an earlier question that ran out of days", async () => {
    const { db, ananya } = await oneOfEach();
    const earlier = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -QUESTION_OPEN_DAYS) });

    expect((await postQuestion(db, ananya.id, FROM_A_CARD, NOW)).ok).toBe(true);
    expect((await findQuestion(db, earlier.id)).status).toBe("closed");

    const open = (await myQuestions(db, ananya.id, NOW)).filter((question) => question.status === "open");
    expect(open).toHaveLength(1);
  });
});

describe("the fair draw on posting", () => {
  it("offers the question to the people read least lately, and only they may answer at first", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const meera = await makeAsker(db, { name: "Meera" });
    // An old question of Meera's, through which some answerers were read.
    const old = await makeQuestion(db, meera.id, { openedAt: addDays(NOW, -40), status: "closed" });

    const neverRead = [];
    for (let index = 0; index < FAIR_DRAW_SIZE - 2; index += 1) neverRead.push(await makeAnswerer(db));
    // Read, but longer ago than the draw looks back: counts as not read lately.
    const readLongAgo = await makeAnswerer(db);
    await makeAnswer(db, old.id, readLongAgo.id, {
      createdAt: addDays(NOW, -40),
      readAt: addDays(NOW, -(FAIR_DRAW_LOOKBACK_DAYS + 1)),
      decision: "pass",
    });
    const readLately = [];
    for (let index = 0; index < 5; index += 1) {
      const someone = await makeAnswerer(db);
      await makeAnswer(db, old.id, someone.id, {
        createdAt: addDays(NOW, -10),
        readAt: addDays(NOW, -9),
        decision: "pass",
      });
      readLately.push(someone);
    }

    const result = await postQuestion(db, ananya.id, FROM_A_CARD, NOW);

    expect(result).toMatchObject({ ok: true, eligible: FAIR_DRAW_SIZE + 4, offered: FAIR_DRAW_SIZE });
    if (!result.ok) return;
    const offered = await offeredIds(db, result.questionId);
    expect(offered).toHaveLength(FAIR_DRAW_SIZE);
    for (const person of [...neverRead, readLongAgo]) expect(offered).toContain(person.id);
    const luckyOnes = readLately.filter((person) => offered.includes(person.id));
    expect(luckyOnes).toHaveLength(1);

    // During the first hours only the offered may answer; afterwards everyone eligible may.
    const leftOut = readLately.find((person) => !offered.includes(person.id))!;
    expect(await whyCannotAnswer(db, neverRead[0].id, result.questionId, NOW)).toBeNull();
    expect(await whyCannotAnswer(db, leftOut.id, result.questionId, NOW)).toBe("not_eligible");
    expect(await openQuestionsFor(db, leftOut.id, NOW)).toEqual([]);

    const afterwards = addHours(NOW, FAIR_DRAW_HOURS + 1);
    expect(await whyCannotAnswer(db, leftOut.id, result.questionId, afterwards)).toBeNull();
    expect(await openQuestionsFor(db, leftOut.id, afterwards)).toHaveLength(1);
  });

  it("never offers the question to someone she has blocked or who is outside her filters", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const blocked = await makeAnswerer(db);
    await db.insert(blocks).values({ blockerId: ananya.id, blockedId: blocked.id, at: NOW });
    await makeAnswerer(db, { birthYear: 1985 }); // 41: outside 24 to 31

    const result = await postQuestion(db, ananya.id, FROM_A_CARD, NOW);

    expect(result).toMatchObject({ ok: true, eligible: 1, offered: 1 });
    if (!result.ok) return;
    expect(await offeredIds(db, result.questionId)).toEqual([rohit.id]);
  });
});

describe("closing a question early", () => {
  it("stops new answers, and leaves the answers already written needing a decision", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const question = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -2) });
    await makeAnswer(db, question.id, rohit.id);
    const later = addHours(NOW, 3);

    expect(await closeQuestion(db, ananya.id, question.id, later)).toEqual({ ok: true });

    const saved = await findQuestion(db, question.id);
    expect(saved.status).toBe("closed");
    expect(saved.closedAt?.getTime()).toBe(later.getTime());
    expect(await whyCannotAnswer(db, imran.id, question.id, later)).toBe("question_closed");
    expect((await getQuestionForAsker(db, ananya.id, question.id, later))?.answers).toHaveLength(1);
    expect(await canPostQuestion(db, ananya.id, later)).toMatchObject({ ok: false, error: "answers_waiting" });
  });

  it("not_yours: only the person who asked can close it", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const meera = await makeAsker(db, { name: "Meera" });
    const question = await makeQuestion(db, ananya.id);

    expect(await closeQuestion(db, meera.id, question.id, NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect(await closeQuestion(db, rohit.id, question.id, NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect(await closeQuestion(db, ananya.id, randomUUID(), NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect(await closeQuestion(db, ananya.id, "not-an-id", NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect((await findQuestion(db, question.id)).status).toBe("open");
  });

  it("already_closed: it cannot be closed twice", async () => {
    const { db, ananya } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id);
    await closeQuestion(db, ananya.id, question.id, NOW);

    expect(await closeQuestion(db, ananya.id, question.id, NOW)).toMatchObject({ ok: false, error: "already_closed" });
  });
});

describe("reading her question", () => {
  it("is shown to nobody but the person who asked", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const meera = await makeAsker(db, { name: "Meera" });
    const question = await makeQuestion(db, ananya.id);
    await makeAnswer(db, question.id, rohit.id);

    expect(await getQuestionForAsker(db, meera.id, question.id, NOW)).toBeNull();
    expect(await getQuestionForAsker(db, rohit.id, question.id, NOW)).toBeNull();
    expect(await getQuestionForAsker(db, ananya.id, randomUUID(), NOW)).toBeNull();
    expect(await getQuestionForAsker(db, ananya.id, "not-an-id", NOW)).toBeNull();
  });

  it("puts the answers in a shuffled order that is not the order they arrived in, and never changes", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    // Fixed ids, so that the shuffle (a hash of the ids) is the same on every run.
    const questionId = "00000000-0000-4000-8000-000000000001";
    await makeQuestion(db, ananya.id, { id: questionId });
    const arrival: string[] = [];
    for (let index = 0; index < ANSWERS_PER_QUESTION; index += 1) {
      const someone = await makeAnswerer(db);
      const id = `00000000-0000-4000-8000-0000000001${10 + index}`;
      await makeAnswer(db, questionId, someone.id, { id, createdAt: addHours(NOW, index) });
      arrival.push(id);
    }
    const later = addDays(NOW, 1);

    const view = await getQuestionForAsker(db, ananya.id, questionId, later);
    const shown = view!.answers.map((answer) => answer.answerId);

    expect([...shown].sort()).toEqual([...arrival].sort());
    expect(shown).not.toEqual(arrival);
    expect(shown[0]).not.toBe(arrival[0]);
    expect(shown).toEqual(
      readingOrder(
        arrival.map((id) => ({ id })),
        questionId,
      ).map((answer) => answer.id),
    );
    const again = await getQuestionForAsker(db, ananya.id, questionId, addDays(NOW, 2));
    expect(again!.answers.map((answer) => answer.answerId)).toEqual(shown);
  });

  it("shows each answer with its writer's first name, age and verified tick", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id);
    const answer = await makeAnswer(db, question.id, rohit.id, { pasted: true });

    const view = await getQuestionForAsker(db, ananya.id, question.id, NOW);

    expect(view).toMatchObject({
      questionId: question.id,
      text: question.text,
      cardId: null,
      status: "open",
      acceptingAnswers: true,
      answersCount: 1,
      introductionsUsed: 0,
      introductionsAllowed: MAX_INTRODUCTIONS_PER_QUESTION,
    });
    expect(view!.answers).toStrictEqual([
      {
        answerId: answer.id,
        answererId: rohit.id,
        firstName: "Rohit",
        age: 26,
        verified: true,
        profileOpen: true,
        text: answer.text,
        pasted: true,
        readAt: null,
        decision: null,
        decidedAt: null,
        timedOut: false,
        takenBack: false,
        tags: [],
        followup: null,
        introduction: null,
      },
    ]);
    // Nothing about him that she has no need of here.
    const everything = JSON.stringify(view);
    for (const secret of [rohit.email, rohit.memberCode, "not-a-real-hash"]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("shows the follow-up and the introduction that belong to an answer", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const question = await makeQuestion(db, ananya.id);
    const kept = await makeAnswer(db, question.id, rohit.id, {
      decision: "keep",
      decidedAt: NOW,
      readAt: NOW,
      tags: ["specific"],
      followupText: "What happened next?",
      followupAskedAt: NOW,
    });
    const chosen = await makeAnswer(db, question.id, imran.id, { decision: "introduce", decidedAt: NOW, readAt: NOW });
    const introduction = await makeIntroduction(db, chosen, ananya.id);

    const view = await getQuestionForAsker(db, ananya.id, question.id, NOW);
    const byId = new Map(view!.answers.map((answer) => [answer.answerId, answer]));

    expect(view!.introductionsUsed).toBe(1);
    expect(byId.get(kept.id)).toMatchObject({
      decision: "keep",
      tags: ["specific"],
      followup: { text: "What happened next?", reply: null, repliedAt: null },
      introduction: null,
    });
    expect(byId.get(kept.id)!.followup!.askedAt.getTime()).toBe(NOW.getTime());
    expect(byId.get(chosen.id)).toMatchObject({
      decision: "introduce",
      firstName: "Imran",
      followup: null,
      introduction: { id: introduction.id, status: "offered" },
    });
  });

  it("no longer names a writer once her view of him has ended", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const sameer = await makeAnswerer(db, { name: "Sameer" });
    const question = await makeQuestion(db, ananya.id);
    const passed = await makeAnswer(db, question.id, rohit.id, { decision: "pass", decidedAt: NOW, readAt: NOW });
    const timedOut = await makeAnswer(db, question.id, imran.id, {
      createdAt: addDays(NOW, -UNREAD_RETURN_DAYS),
      slotReturnedAt: NOW,
    });
    const blocked = await makeAnswer(db, question.id, sameer.id);
    await db.insert(blocks).values({ blockerId: sameer.id, blockedId: ananya.id, at: NOW });

    // A pass leaves his profile open to her for as long as a keep would, so look once that time is up.
    const view = await getQuestionForAsker(db, ananya.id, question.id, addDays(NOW, KEEP_DAYS));
    const byId = new Map(view!.answers.map((answer) => [answer.answerId, answer]));

    for (const answer of [passed, timedOut, blocked]) {
      expect(byId.get(answer.id)).toMatchObject({ firstName: null, age: null, verified: null, profileOpen: false });
      expect(byId.get(answer.id)!.text).toBe(answer.text);
    }
    expect(byId.get(timedOut.id)).toMatchObject({ timedOut: true, takenBack: false });
    expect(JSON.stringify(view)).not.toContain("Rohit");
  });
});

describe("her list of questions", () => {
  it("is newest first, with how many answers each has and how many still need a decision", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const sameer = await makeAnswerer(db, { name: "Sameer" });
    const older = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -9), status: "closed" });
    await makeAnswer(db, older.id, rohit.id, { decision: "pass", decidedAt: NOW, readAt: NOW });
    await makeAnswer(db, older.id, imran.id, { createdAt: addDays(NOW, -UNREAD_RETURN_DAYS - 1), slotReturnedAt: addDays(NOW, -1) });
    const newer = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -1) });
    await makeAnswer(db, newer.id, rohit.id);
    await makeAnswer(db, newer.id, imran.id, { decision: "keep", decidedAt: NOW, readAt: NOW });
    await makeAnswer(db, newer.id, sameer.id);
    // Somebody else's question is not hers to see.
    const meera = await makeAsker(db, { name: "Meera" });
    await makeQuestion(db, meera.id);

    expect(await myQuestions(db, ananya.id, NOW)).toStrictEqual([
      {
        questionId: newer.id,
        text: newer.text,
        status: "open",
        openedAt: newer.openedAt,
        acceptingAnswers: true,
        answersCount: 3,
        undecidedCount: 2,
      },
      {
        questionId: older.id,
        text: older.text,
        status: "closed",
        openedAt: older.openedAt,
        acceptingAnswers: false,
        answersCount: 2,
        undecidedCount: 0,
      },
    ]);
    expect(await myQuestions(db, rohit.id, NOW)).toEqual([]);
  });

  it("says a question has stopped taking answers once it is full or out of days, even before it is closed", async () => {
    const { db, ananya } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id);

    expect((await myQuestions(db, ananya.id, NOW))[0].acceptingAnswers).toBe(true);
    expect((await myQuestions(db, ananya.id, addDays(NOW, QUESTION_OPEN_DAYS)))[0]).toMatchObject({
      questionId: question.id,
      status: "open",
      acceptingAnswers: false,
    });
  });
});

describe("the stub she previews", () => {
  it("is exactly the sentence an answerer is shown", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { languages: ["Hindi", "English"] });
    const rohit = await makeAnswerer(db);

    expect(await stubPreview(db, ananya.id, false, NOW)).toBe("A woman, 24-27, in Bengaluru.");
    expect(await stubPreview(db, ananya.id, true, NOW)).toBe("A woman, 24-27, in Bengaluru. Speaks Hindi and English.");
    expect(await stubPreview(db, randomUUID(), true, NOW)).toBeNull();

    const result = await postQuestion(db, ananya.id, { ...FROM_A_CARD, showLanguagesInStub: true }, NOW);
    expect(result.ok).toBe(true);
    const [seenByHim] = await openQuestionsFor(db, rohit.id, NOW);
    expect(seenByHim.stub).toBe(await stubPreview(db, ananya.id, true, NOW));
  });

  it("gives her languages as they were when she posted, for a question already asked, as his list does", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { languages: ["Hindi", "English"] });
    const rohit = await makeAnswerer(db);
    expect((await postQuestion(db, ananya.id, { ...FROM_A_CARD, showLanguagesInStub: true }, NOW)).ok).toBe(true);
    const lines = { aboutWeekend: "Long walks.", aboutSurprise: "I can fix a bicycle.", aboutLookingFor: "Someone kind." };
    const edit = { ...lines, roleTitle: "Engineer", showCollege: false, languages: ["English", "Tamil"] };
    expect((await updateProfile(db, ananya.id, edit, addHours(NOW, 1))).ok).toBe(true);
    const later = addHours(NOW, 2);

    const [seenByHim] = await openQuestionsFor(db, rohit.id, later);
    expect(seenByHim.stub).toBe("A woman, 24-27, in Bengaluru. Speaks Hindi and English.");
    const [asked] = await myQuestions(db, ananya.id, later);
    expect(await stubPreview(db, ananya.id, true, asked.openedAt)).toBe(seenByHim.stub);
    // A question she has yet to post is described as she is now.
    expect(await stubPreview(db, ananya.id, true, later)).toBe("A woman, 24-27, in Bengaluru. Speaks English and Tamil.");
  });
});

describe("reading her question, as things stand", () => {
  it("names each writer by his first name only, whatever name his account holds", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya Rao" });
    const rohit = await makeAnswerer(db, { name: "Rohit  Kumar Sharma" });
    const question = await makeQuestion(db, ananya.id, { openedAt: addHours(NOW, -(FAIR_DRAW_HOURS + 1)) });
    await makeAnswer(db, question.id, rohit.id);

    const view = await getQuestionForAsker(db, ananya.id, question.id, NOW);
    expect(view?.answers[0].firstName).toBe("Rohit");
    expect(JSON.stringify(view)).not.toMatch(/Kumar|Sharma/);
  });

  it("shows nothing to an asker who is suspended, and still shows her question to one who has paused", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id);
    await makeAnswer(db, question.id, rohit.id);

    await db.update(members).set({ status: "paused" }).where(eq(members.userId, ananya.id));
    expect(await getQuestionForAsker(db, ananya.id, question.id, NOW)).not.toBeNull();

    await db.update(members).set({ status: "suspended" }).where(eq(members.userId, ananya.id));
    expect(await getQuestionForAsker(db, ananya.id, question.id, NOW)).toBeNull();
  });

  it("counts an answer whose days are up as not read in time before the job has run, and does not hold her next question back with it", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    // Long enough ago that the question itself no longer takes answers.
    const question = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -UNREAD_RETURN_DAYS - 1) });
    await makeAnswer(db, question.id, rohit.id, { createdAt: addDays(NOW, -UNREAD_RETURN_DAYS) });

    const view = await getQuestionForAsker(db, ananya.id, question.id, NOW);
    expect(view?.answers[0]).toMatchObject({ timedOut: true, profileOpen: false, firstName: null });
    expect((await myQuestions(db, ananya.id, NOW))[0].undecidedCount).toBe(0);
    expect(await canPostQuestion(db, ananya.id, NOW)).toEqual({ ok: true });

    // An hour before, it still needed her decision.
    const justBefore = addHours(NOW, -1);
    expect((await getQuestionForAsker(db, ananya.id, question.id, justBefore))?.answers[0].timedOut).toBe(false);
    expect(await canPostQuestion(db, ananya.id, justBefore)).toMatchObject({ ok: false, error: "answers_waiting" });
  });
});
