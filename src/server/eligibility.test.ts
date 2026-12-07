import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { ALLOWANCE_MAX, ANSWERS_PER_QUESTION, FAIR_DRAW_HOURS, QUESTION_OPEN_DAYS, UNREAD_RETURN_DAYS } from "@/config/rules";
import { findCard } from "@/content/question-cards";
import type { Db } from "@/db";
import { answers, blocks, introductions, members, questionOffers, questions } from "@/db/schema";
import type { WhoMayAnswer } from "@/lib/eligibility";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { addToAvoidList } from "./avoid";
import {
  CANNOT_ANSWER_CODES,
  countEligible,
  eligibleAnswerers,
  isAcceptingAnswers,
  openQuestionsFor,
  stubAsPosted,
  whyCannotAnswer,
} from "./eligibility";
import { updateProfile } from "./members";
import { stubPreview } from "./questions";

/** Filters that let anyone through, so a test can change one thing at a time. */
const ANYONE: WhoMayAnswer = {
  minAge: 18,
  maxAge: 70,
  intents: [],
  requireSharedLanguage: false,
  requireSameHomeState: false,
};

/** A question old enough that the fair draw is over and anyone eligible may answer. */
const AFTER_THE_DRAW = { openedAt: addHours(NOW, -(FAIR_DRAW_HOURS + 1)) };

/** Ananya asks and Rohit could answer. Most tests start here. */
async function oneOfEach() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  return { db, ananya, rohit };
}

async function idsWhoMayAnswer(db: Db, asker: Parameters<typeof eligibleAnswerers>[1], filters = ANYONE) {
  return (await eligibleAnswerers(db, asker, filters, NOW)).map((member) => member.userId);
}

/** Fills a question with answers from new answerers. */
async function fill(db: Db, questionId: string, howMany: number) {
  for (let index = 0; index < howMany; index += 1) {
    const someone = await makeAnswerer(db);
    await makeAnswer(db, questionId, someone.id);
  }
}

describe("who may answer a question", () => {
  it("is an active answerer with a place in her city, who is looking for someone like her", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    expect(await idsWhoMayAnswer(db, ananya)).toEqual([rohit.id]);
    expect(await countEligible(db, ananya.id, ANYONE, NOW)).toBe(1);
  });

  it.each([
    ["has paused his membership", { status: "paused" }],
    ["has not finished joining", { status: "onboarding" }],
    ["is suspended", { status: "suspended" }],
    ["is still waiting for a place", { admittedAt: null }],
    ["is not an answerer", { canAnswer: false }],
    ["is hidden while a report about him is reviewed", { hiddenPendingReview: true }],
    ["lives in another city", { city: "pune" }],
    ["is not looking for someone like her", { seeking: "men" }],
  ] as const)("leaves out someone who %s", async (_why, difference) => {
    const { db, ananya, rohit } = await oneOfEach();
    await db.update(members).set(difference).where(eq(members.userId, rohit.id));

    expect(await idsWhoMayAnswer(db, ananya)).toEqual([]);
  });

  it("offers nobody a question from an asker who is suspended or hidden for review", async () => {
    const { db, ananya } = await oneOfEach();

    expect(await idsWhoMayAnswer(db, { ...ananya, status: "suspended" })).toEqual([]);
    expect(await idsWhoMayAnswer(db, { ...ananya, hiddenPendingReview: true })).toEqual([]);
  });

  it("counts nobody for someone who may not ask", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    expect(await countEligible(db, rohit.id, ANYONE, NOW)).toBe(0);
    expect(await countEligible(db, randomUUID(), ANYONE, NOW)).toBe(0);

    await db.update(members).set({ status: "paused" }).where(eq(members.userId, ananya.id));
    expect(await countEligible(db, ananya.id, ANYONE, NOW)).toBe(0);
  });
});

describe("her filters", () => {
  it("keep to her age range", async () => {
    const { db, ananya, rohit } = await oneOfEach(); // Rohit is 26
    expect(await idsWhoMayAnswer(db, ananya, { ...ANYONE, minAge: 26, maxAge: 26 })).toEqual([rohit.id]);
    expect(await idsWhoMayAnswer(db, ananya, { ...ANYONE, minAge: 27 })).toEqual([]);
    expect(await idsWhoMayAnswer(db, ananya, { ...ANYONE, maxAge: 25 })).toEqual([]);
  });

  it("keep to the intents she allows", async () => {
    const { db, ananya, rohit } = await oneOfEach(); // Rohit wants something long-term
    expect(await idsWhoMayAnswer(db, ananya, { ...ANYONE, intents: ["long_term", "open"] })).toEqual([rohit.id]);
    expect(await idsWhoMayAnswer(db, ananya, { ...ANYONE, intents: ["marriage_soon"] })).toEqual([]);
  });

  it("can ask for a shared language", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { languages: ["Hindi", "English"] });
    const speaksHindi = await makeAnswerer(db, { languages: ["Hindi"] });
    await makeAnswerer(db, { languages: ["Tamil"] });

    expect(await idsWhoMayAnswer(db, ananya, { ...ANYONE, requireSharedLanguage: true })).toEqual([speaksHindi.id]);
  });

  it("can ask for the same home state", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { homeState: "Kerala" });
    const fromKerala = await makeAnswerer(db, { homeState: "Kerala" });
    await makeAnswerer(db, { homeState: "Punjab" });

    expect(await idsWhoMayAnswer(db, ananya, { ...ANYONE, requireSameHomeState: true })).toEqual([fromKerala.id]);
  });
});

describe("people who must never be shown each other", () => {
  it("leaves out someone from her college when she has asked never to meet them", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { college: "RV College of Engineering", hideFromCollege: true });
    await makeAnswerer(db, { college: "RV College of Engineering" });
    const elsewhere = await makeAnswerer(db, { college: "PES University" });

    expect(await idsWhoMayAnswer(db, ananya)).toEqual([elsewhere.id]);
  });

  it("leaves out a colleague when he has asked never to meet them, however the employer is spelt", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { employer: "Tata Consultancy Services" });
    await makeAnswerer(db, { employer: "TCS", hideFromEmployer: true });

    expect(await idsWhoMayAnswer(db, ananya)).toEqual([]);
  });

  it("leaves out someone from her home state when she has asked never to meet them", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { homeState: "Kerala", hideFromHomeState: true });
    await makeAnswerer(db, { homeState: "Kerala" });
    const fromPunjab = await makeAnswerer(db, { homeState: "Punjab" });

    expect(await idsWhoMayAnswer(db, ananya)).toEqual([fromPunjab.id]);
  });

  it("leaves out someone she has blocked", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    await db.insert(blocks).values({ blockerId: ananya.id, blockedId: rohit.id, at: NOW });

    expect(await idsWhoMayAnswer(db, ananya)).toEqual([]);
  });

  it("leaves out someone who has blocked her", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    await db.insert(blocks).values({ blockerId: rohit.id, blockedId: ananya.id, at: NOW });

    expect(await idsWhoMayAnswer(db, ananya)).toEqual([]);
  });

  it("leaves out someone on her avoid list", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const imran = await makeAnswerer(db, { name: "Imran" });
    await addToAvoidList(db, ananya.id, [rohit.email], NOW);

    expect(await idsWhoMayAnswer(db, ananya)).toEqual([imran.id]);
  });

  it("leaves out someone who has put her on his avoid list", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    await addToAvoidList(db, rohit.id, [ananya.email], NOW);

    expect(await idsWhoMayAnswer(db, ananya)).toEqual([]);
  });
});

describe("a question accepts answers", () => {
  it("only while it is open, has room, and is young enough", () => {
    const open = { status: "open" as const, openedAt: NOW };

    expect(isAcceptingAnswers(open, 0, NOW)).toBe(true);
    expect(isAcceptingAnswers(open, ANSWERS_PER_QUESTION - 1, NOW)).toBe(true);
    expect(isAcceptingAnswers(open, ANSWERS_PER_QUESTION, NOW)).toBe(false);
    expect(isAcceptingAnswers(open, 0, addDays(NOW, QUESTION_OPEN_DAYS))).toBe(false);
    expect(isAcceptingAnswers({ ...open, status: "closed" }, 0, NOW)).toBe(false);
  });
});

describe("why he cannot answer", () => {
  it("gives no reason when nothing is in the way", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);

    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBeNull();
  });

  it("not_an_answerer: he has no active membership that includes answering", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
    const meera = await makeAsker(db, { name: "Meera" });

    expect(await whyCannotAnswer(db, meera.id, question.id, NOW)).toBe("not_an_answerer");
    expect(await whyCannotAnswer(db, randomUUID(), question.id, NOW)).toBe("not_an_answerer");

    await db.update(members).set({ status: "paused" }).where(eq(members.userId, rohit.id));
    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBe("not_an_answerer");
  });

  it("waiting_for_place: the city has no place for him yet", async () => {
    const { db, ananya } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
    const vikram = await makeAnswerer(db, { name: "Vikram", admittedAt: null });

    expect(await whyCannotAnswer(db, vikram.id, question.id, NOW)).toBe("waiting_for_place");
  });

  it("locked_out: he let an introduction lapse, until the lockout ends", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
    await db.update(members).set({ lockedOutUntil: addDays(NOW, 2) }).where(eq(members.userId, rohit.id));

    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBe("locked_out");
    expect(await whyCannotAnswer(db, rohit.id, question.id, addDays(NOW, 3))).toBeNull();
  });

  it("owes_response: someone has introduced herself and is waiting for his yes or no", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const meera = await makeAsker(db, { name: "Meera" });
    const earlier = await makeQuestion(db, meera.id, AFTER_THE_DRAW);
    const answer = await makeAnswer(db, earlier.id, rohit.id, { decision: "introduce", decidedAt: NOW, readAt: NOW });
    const introduction = await makeIntroduction(db, answer, meera.id);
    const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);

    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBe("owes_response");
    expect(await openQuestionsFor(db, rohit.id, NOW)).toEqual([]);

    // Once he has replied either way, he may answer again.
    await db.update(introductions).set({ status: "open" }).where(eq(introductions.id, introduction.id));
    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBeNull();
  });

  it("question_closed: it does not exist, she closed it, or it has run out of days", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);

    expect(await whyCannotAnswer(db, rohit.id, randomUUID(), NOW)).toBe("question_closed");
    expect(await whyCannotAnswer(db, rohit.id, "not-an-id", NOW)).toBe("question_closed");
    expect(await whyCannotAnswer(db, rohit.id, question.id, addDays(NOW, QUESTION_OPEN_DAYS))).toBe("question_closed");

    await db.update(questions).set({ status: "closed", closedAt: NOW }).where(eq(questions.id, question.id));
    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBe("question_closed");
  });

  it("question_full: it already has every answer it can take", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
    await fill(db, question.id, ANSWERS_PER_QUESTION - 1);
    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBeNull();

    await fill(db, question.id, 1);
    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBe("question_full");
  });

  it("already_answered: one answer each", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
    await makeAnswer(db, question.id, rohit.id);

    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBe("already_answered");
  });

  it("not_eligible: he is outside her filters", async () => {
    const { db, ananya, rohit } = await oneOfEach(); // Rohit is 26
    const question = await makeQuestion(db, ananya.id, { ...AFTER_THE_DRAW, minAge: 28, maxAge: 31 });

    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBe("not_eligible");
  });

  it("not_eligible: a block, an avoid list or the small-world rule stands between them", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const avoided = await makeAnswerer(db);
    // An address counts for the questions posted after it was added (see apart.test.ts).
    await addToAvoidList(db, ananya.id, [avoided.email], addDays(NOW, -2));
    const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);

    const blocked = await makeAnswerer(db);
    await db.insert(blocks).values({ blockerId: ananya.id, blockedId: blocked.id, at: NOW });
    const colleague = await makeAnswerer(db, { employer: "Infosys Ltd", hideFromEmployer: true });
    await db.update(members).set({ employer: "Infosys" }).where(eq(members.userId, ananya.id));

    expect(await whyCannotAnswer(db, blocked.id, question.id, NOW)).toBe("not_eligible");
    expect(await whyCannotAnswer(db, avoided.id, question.id, NOW)).toBe("not_eligible");
    expect(await whyCannotAnswer(db, colleague.id, question.id, NOW)).toBe("not_eligible");
    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBeNull();
  });

  it("no_allowance: he has used this week's answers, until a slot comes back", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    // One answerer and plenty of questions: his allowance is the most anyone can have.
    const used = [];
    for (let index = 0; index < ALLOWANCE_MAX; index += 1) {
      const question = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
      used.push(await makeAnswer(db, question.id, rohit.id));
    }
    const oneMore = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);

    expect(await whyCannotAnswer(db, rohit.id, oneMore.id, NOW)).toBe("no_allowance");
    expect(await openQuestionsFor(db, rohit.id, NOW)).toEqual([]);

    // One of his answers was taken back: that returns nothing.
    await db.update(answers).set({ slotReturnedAt: NOW }).where(eq(answers.id, used[1].id));
    expect(await whyCannotAnswer(db, rohit.id, oneMore.id, NOW)).toBe("no_allowance");

    // One was not read in time, so its slot is returned to him (marked as the job marks it, at the end of its days).
    await db.update(answers).set({ slotReturnedAt: addDays(NOW, UNREAD_RETURN_DAYS) }).where(eq(answers.id, used[0].id));
    expect(await whyCannotAnswer(db, rohit.id, oneMore.id, NOW)).toBeNull();
    expect((await openQuestionsFor(db, rohit.id, NOW)).map((item) => item.questionId)).toEqual([oneMore.id]);
  });

  it("reports the first reason in the listed order when several apply", async () => {
    const { db, ananya } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id, { ...AFTER_THE_DRAW, status: "closed" });
    await fill(db, question.id, ANSWERS_PER_QUESTION);
    const vikram = await makeAnswerer(db, { admittedAt: null, lockedOutUntil: addDays(NOW, 2) });
    const imran = await makeAnswerer(db);

    expect(await whyCannotAnswer(db, vikram.id, question.id, NOW)).toBe("waiting_for_place");
    expect(await whyCannotAnswer(db, imran.id, question.id, NOW)).toBe("question_closed");
    expect(CANNOT_ANSWER_CODES.indexOf("waiting_for_place")).toBeLessThan(CANNOT_ANSWER_CODES.indexOf("locked_out"));
    expect(CANNOT_ANSWER_CODES.indexOf("question_closed")).toBeLessThan(CANNOT_ANSWER_CODES.indexOf("question_full"));
  });
});

describe("the fair draw", () => {
  it("lets only the people it was offered to answer during the first hours, then opens to everyone eligible", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const imran = await makeAnswerer(db, { name: "Imran" });
    const question = await makeQuestion(db, ananya.id); // opened this minute
    await db.insert(questionOffers).values({ questionId: question.id, memberId: rohit.id });

    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBeNull();
    expect(await whyCannotAnswer(db, imran.id, question.id, NOW)).toBe("not_eligible");
    expect(await openQuestionsFor(db, imran.id, NOW)).toEqual([]);

    const justBefore = addHours(NOW, FAIR_DRAW_HOURS - 1);
    expect(await whyCannotAnswer(db, imran.id, question.id, justBefore)).toBe("not_eligible");

    const afterwards = addHours(NOW, FAIR_DRAW_HOURS);
    expect(await whyCannotAnswer(db, imran.id, question.id, afterwards)).toBeNull();
    expect((await openQuestionsFor(db, imran.id, afterwards)).map((item) => item.questionId)).toEqual([question.id]);
  });

  it("does not let an offer override the rules: an offered person she has since blocked may not answer", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const question = await makeQuestion(db, ananya.id);
    await db.insert(questionOffers).values({ questionId: question.id, memberId: rohit.id });
    await db.insert(blocks).values({ blockerId: ananya.id, blockedId: rohit.id, at: NOW });

    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBe("not_eligible");
    expect(await openQuestionsFor(db, rohit.id, NOW)).toEqual([]);
  });
});

describe("the questions he may answer", () => {
  it("shows the question and a stub, and nothing else about whoever asked", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, {
      name: "Ananya",
      languages: ["Hindi", "English"],
      college: "RV College of Engineering",
      employer: "Infosys",
      roleTitle: "Product designer",
      homeState: "Kerala",
    });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const card = findCard("money-home")!;
    const question = await makeQuestion(db, ananya.id, { ...AFTER_THE_DRAW, cardId: card.id, text: card.text });

    const list = await openQuestionsFor(db, rohit.id, NOW);

    expect(list).toStrictEqual([
      {
        questionId: question.id,
        text: card.text,
        hint: card.hint,
        stub: "A woman, 24-27, in Bengaluru.",
        answersSoFar: 0,
        placesLeft: ANSWERS_PER_QUESTION,
        openedAt: question.openedAt,
      },
    ]);
    const everything = JSON.stringify(list);
    for (const secret of [
      ananya.id,
      ananya.name,
      ananya.email,
      ananya.memberCode,
      "RV College",
      "Infosys",
      "designer",
      "Kerala",
      "Hindi",
    ]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("gives her age band as it was when she posted, so it cannot change while the question is open", async () => {
    const db = await createTestDb();
    // Born in 2003: 23 in the year she posts (band 20-23), 24 from New Year's Day (band 24-27).
    const ananya = await makeAsker(db, { birthYear: 2003 });
    const rohit = await makeAnswerer(db);
    const postedAt = new Date("2026-12-31T10:00:00Z");
    await makeQuestion(db, ananya.id, { openedAt: postedAt });
    const afterNewYear = new Date("2027-01-02T10:00:00Z");

    const [item] = await openQuestionsFor(db, rohit.id, afterNewYear);
    expect(item.stub).toBe("A woman, 20-23, in Bengaluru.");
    // Her own page says the same as his.
    expect(await stubPreview(db, ananya.id, false, postedAt)).toBe(item.stub);
  });

  it("gives her languages as they were when she posted, on his list and in the stub her own page is given", async () => {
    const db = await createTestDb();
    const priya = await makeAsker(db, { languages: ["English", "Hindi"] });
    const rohit = await makeAnswerer(db, { languages: ["English"] });
    const question = await makeQuestion(db, priya.id, { ...AFTER_THE_DRAW, showLanguagesInStub: true });
    const lines = { aboutWeekend: "Long walks.", aboutSurprise: "I can fix a bicycle.", aboutLookingFor: "Someone kind." };
    const edit = { ...lines, roleTitle: "Engineer", showCollege: false, languages: ["English", "Tamil"] };
    expect((await updateProfile(db, priya.id, edit, NOW)).ok).toBe(true);
    const later = addHours(NOW, 1);

    const [item] = await openQuestionsFor(db, rohit.id, later);
    expect(item.stub).toBe("A woman, 24-27, in Bengaluru. Speaks English and Hindi.");
    expect(await stubAsPosted(db, priya.id, true, question.openedAt)).toBe(item.stub);
    // A question she has yet to post is described as she is now.
    expect(await stubAsPosted(db, priya.id, true, later)).toBe("A woman, 24-27, in Bengaluru. Speaks English and Tamil.");
    expect(await stubAsPosted(db, randomUUID(), true, later)).toBeNull();
  });

  it("mentions her languages only if she chose to show them, and has no hint for a question in her own words", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { languages: ["Hindi", "English"] });
    const rohit = await makeAnswerer(db);
    await makeQuestion(db, ananya.id, { ...AFTER_THE_DRAW, showLanguagesInStub: true });

    const [item] = await openQuestionsFor(db, rohit.id, NOW);
    expect(item.stub).toBe("A woman, 24-27, in Bengaluru. Speaks Hindi and English.");
    expect(item.hint).toBeNull();
  });

  it("puts the question with the fewest answers first, then the oldest", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const meera = await makeAsker(db, { name: "Meera" });
    const priya = await makeAsker(db, { name: "Priya" });
    const hasTwo = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -5) });
    await fill(db, hasTwo.id, 2);
    const newer = await makeQuestion(db, meera.id, { openedAt: addDays(NOW, -2) });
    const older = await makeQuestion(db, priya.id, { openedAt: addDays(NOW, -3) });

    const list = await openQuestionsFor(db, rohit.id, NOW);

    expect(list.map((item) => item.questionId)).toEqual([older.id, newer.id, hasTwo.id]);
    expect(list.map((item) => item.answersSoFar)).toEqual([0, 0, 2]);
    expect(list[2].placesLeft).toBe(ANSWERS_PER_QUESTION - 2);
  });

  it("leaves out every question he could not answer, for whatever reason", async () => {
    const { db, ananya, rohit } = await oneOfEach();
    const askers = [];
    for (let index = 0; index < 8; index += 1) askers.push(await makeAsker(db));

    const fine = await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
    const full = await makeQuestion(db, askers[0].id, AFTER_THE_DRAW);
    await fill(db, full.id, ANSWERS_PER_QUESTION);
    const answered = await makeQuestion(db, askers[1].id, AFTER_THE_DRAW);
    await makeAnswer(db, answered.id, rohit.id);
    const closed = await makeQuestion(db, askers[2].id, { ...AFTER_THE_DRAW, status: "closed" });
    const tooOld = await makeQuestion(db, askers[3].id, { openedAt: addDays(NOW, -QUESTION_OPEN_DAYS) });
    const notOffered = await makeQuestion(db, askers[4].id);
    const wrongAge = await makeQuestion(db, askers[5].id, { ...AFTER_THE_DRAW, minAge: 30, maxAge: 35 });
    const blockedHim = await makeQuestion(db, askers[6].id, AFTER_THE_DRAW);
    await db.insert(blocks).values({ blockerId: askers[6].id, blockedId: rohit.id, at: NOW });
    await addToAvoidList(db, askers[7].id, [rohit.email], addDays(NOW, -2));
    const avoidsHim = await makeQuestion(db, askers[7].id, AFTER_THE_DRAW);
    const otherCity = await makeAsker(db, { city: "pune" });
    const elsewhere = await makeQuestion(db, otherCity.id, { ...AFTER_THE_DRAW, city: "pune" });

    const shown = (await openQuestionsFor(db, rohit.id, NOW)).map((item) => item.questionId);
    expect(shown).toEqual([fine.id]);

    // The list and the single check are the same rule seen from two sides.
    const all = [fine, full, answered, closed, tooOld, notOffered, wrongAge, blockedHim, avoidsHim, elsewhere];
    for (const question of all) {
      const reason = await whyCannotAnswer(db, rohit.id, question.id, NOW);
      expect(reason === null).toBe(shown.includes(question.id));
    }
  });

  it("is empty for someone who is not an answerer, or is waiting for a place", async () => {
    const { db, ananya } = await oneOfEach();
    await makeQuestion(db, ananya.id, AFTER_THE_DRAW);
    const vikram = await makeAnswerer(db, { admittedAt: null });

    expect(await openQuestionsFor(db, ananya.id, NOW)).toEqual([]);
    expect(await openQuestionsFor(db, vikram.id, NOW)).toEqual([]);
  });
});
