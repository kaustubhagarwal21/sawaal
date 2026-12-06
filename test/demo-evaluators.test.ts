import { and, eq, inArray, or } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { ANSWERS_PER_QUESTION, INTRODUCTION_FEE_INR } from "@/config/rules";
import type { Db } from "@/db";
import { avoidList, blocks, consents, introductions, members, orders, users } from "@/db/schema";
import { DEMO_CITY, loadCast, type Cast } from "@/demo/engine";
import { restoreEvaluators } from "@/demo/evaluators";
import { seedCity } from "@/demo/seed";
import { isEligible } from "@/lib/eligibility";
import { addDays, addHours } from "@/lib/time";
import { passTheRest, submitAnswer } from "@/server/answers";
import { addToAvoidList } from "@/server/avoid";
import { sendMessage } from "@/server/chat";
import { NOTICE_VERSION } from "@/server/consents";
import { factsFromRow, findMember } from "@/server/facts";
import { getIntroductionFor, myIntroductions, respondYes } from "@/server/introductions";
import { pauseMembership, setPrivacyChoices } from "@/server/members";
import { feeFor } from "@/server/payments";
import { answersLeftThisWeek, cityNumbers, waitingPosition } from "@/server/places";
import { getQuestionForAsker, myQuestions, postQuestion } from "@/server/questions";
import { getReadout } from "@/server/readout";
import { blockMember, reportMember } from "@/server/safety";
import { whoCanSeeMe } from "@/server/visibility";

import { makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "./factories";
import { createTestDb } from "./test-db";

/** When the city is seeded and the personas first restored: a Monday evening in Bengaluru. */
const SEEDED_AT = new Date("2026-12-07T13:30:00Z");

/** Seeding the whole city in an in-memory Postgres takes a while; everything else is quick. */
const SEEDING_MS = 120_000;
const RESTORING_MS = 60_000;

let db: Db;
let cast: Cast;
let ids: { ananya: string; meera: string; rohit: string; imran: string; vikram: string };

function idOf(map: Map<string, string>, key: string): string {
  const id = map.get(key);
  if (!id) throw new Error(`The seed has no account for ${key}.`);
  return id;
}

beforeAll(async () => {
  db = await createTestDb();
  await seedCity(db, SEEDED_AT);
  await restoreEvaluators(db, SEEDED_AT);
  cast = await loadCast(db);
  ids = {
    ananya: idOf(cast.evaluators, "ananya"),
    meera: idOf(cast.evaluators, "meera"),
    rohit: idOf(cast.evaluators, "rohit"),
    imran: idOf(cast.evaluators, "imran"),
    vikram: idOf(cast.evaluators, "vikram"),
  };
}, SEEDING_MS);

/** Each evaluator persona as RESUME S5 describes them, read through the server's own functions. */
async function expectStartingStates(now: Date): Promise<void> {
  // Ananya has asked nothing, so nobody at all can see her.
  expect(await whoCanSeeMe(db, ids.ananya, now)).toEqual([]);
  expect(await myQuestions(db, ids.ananya, now)).toEqual([]);
  expect(await myIntroductions(db, ids.ananya, now)).toEqual([]);

  // Meera: eight answers she has not read yet, from named answerers who pass her filters.
  const [open, ...earlier] = await myQuestions(db, ids.meera, now);
  expect(open).toMatchObject({ status: "open", answersCount: ANSWERS_PER_QUESTION, undecidedCount: ANSWERS_PER_QUESTION });
  expect(earlier).toHaveLength(1);
  expect(earlier[0]).toMatchObject({ status: "closed", undecidedCount: 0 });
  const question = await getQuestionForAsker(db, ids.meera, open.questionId, now);
  const meera = await findMember(db, ids.meera);
  if (!question || !meera) throw new Error("Meera's open question is missing.");
  const named = new Set(cast.namedAnswerers.values());
  for (const answer of question.answers) {
    expect(named.has(answer.answererId)).toBe(true);
    const him = await findMember(db, answer.answererId);
    if (!him) throw new Error("An answerer is missing.");
    expect(isEligible(factsFromRow(him, question.openedAt), factsFromRow(meera, question.openedAt), question.filters)).toBe(true);
  }

  // ...and a conversation under way with Karthik, her turn, from her first question; the one with Imran is closed.
  const hers = await myIntroductions(db, ids.meera, now);
  expect(hers.map((introduction) => `${introduction.otherFirstName} ${introduction.status}`).sort()).toEqual([
    "Imran closed",
    "Karthik open",
  ]);
  const talking = hers.find((introduction) => introduction.status === "open");
  if (!talking) throw new Error("Meera's conversation is missing.");
  expect(talking.needsMyResponse).toBe(true);
  expect(talking.messageCount).toBeGreaterThanOrEqual(4);
  const [row] = await db.select({ feeBasis: introductions.feeBasis }).from(introductions).where(eq(introductions.id, talking.id));
  expect(row.feeBasis).toBe("first_free");

  // Rohit has a place, one answer left this week, a Readout with something in it, and no introduction yet.
  expect(await answersLeftThisWeek(db, ids.rohit, DEMO_CITY, now)).toBe(1);
  const readout = await getReadout(db, ids.rohit, now);
  if (!readout) throw new Error("Rohit has no Readout.");
  expect(readout.place.admitted).toBe(true);
  expect(readout.mine.month.written).toBeGreaterThanOrEqual(1);
  expect(readout.mine.month.read).toBe(readout.mine.month.written);
  expect(readout.mine.month.introductions).toBe(0);
  expect(readout.luck).not.toBeNull();
  expect(await myIntroductions(db, ids.rohit, now)).toEqual([]);
  expect(await feeFor(db, ids.rohit, now)).toEqual({ basis: "first_free" });

  // Imran was introduced to a few hours ago. His first introduction was free, so this one shows the fee.
  const his = await myIntroductions(db, ids.imran, now);
  const offered = his.filter((introduction) => introduction.status === "offered");
  expect(offered).toHaveLength(1);
  const hoursOld = (now.getTime() - offered[0].createdAt.getTime()) / 3_600_000;
  expect(hoursOld).toBeGreaterThanOrEqual(1);
  expect(hoursOld).toBeLessThanOrEqual(6);
  expect(offered[0].needsMyResponse).toBe(true);
  expect(his.filter((introduction) => introduction.status === "closed")).toHaveLength(1);
  const detail = await getIntroductionFor(db, ids.imran, offered[0].id, now);
  expect(detail?.fee).toEqual({ basis: "paid", amountInr: INTRODUCTION_FEE_INR, waiverAvailable: true });

  // Vikram is waiting for a place, about twelfth.
  const position = await waitingPosition(db, ids.vikram);
  expect(position).toBeGreaterThanOrEqual(10);
  expect(position).toBeLessThanOrEqual(14);
}

describe("restoring the evaluator personas", () => {
  it("puts each of the five where an evaluator should find them", async () => {
    await expectStartingStates(SEEDED_AT);
  });

  it(
    "puts them back the same way after an evaluator has used them",
    async () => {
      const at = addHours(SEEDED_AT, 1);
      const karthik = idOf(cast.namedAnswerers, "karthik");

      // A little of everything an evaluator might do.
      const posted = await postQuestion(
        db,
        ids.ananya,
        {
          cardId: "one-dish",
          minAge: 24,
          maxAge: 31,
          intents: [],
          requireSharedLanguage: false,
          requireSameHomeState: false,
          showLanguagesInStub: false,
        },
        at,
      );
      expect(posted.ok).toBe(true);
      const [meerasOpen] = await myQuestions(db, ids.meera, at);
      expect((await passTheRest(db, ids.meera, meerasOpen.questionId, at)).ok).toBe(true);
      const talking = (await myIntroductions(db, ids.meera, at)).find((introduction) => introduction.status === "open");
      expect((await sendMessage(db, ids.meera, talking?.id ?? "", { body: "Coffee sounds good. Sunday?" }, at)).ok).toBe(true);
      // A report of this kind hides his profile at once, until someone reviews it.
      const reported = await reportMember(db, ids.meera, { subjectId: karthik, category: "fake_or_impersonation", details: "" }, at);
      expect(reported).toMatchObject({ ok: true, hiddenNow: true });
      expect((await blockMember(db, ids.meera, karthik, at)).ok).toBe(true);
      expect((await setPrivacyChoices(db, ids.meera, { hideFromCollege: true, hideFromEmployer: false, hideFromHomeState: false }, at)).ok).toBe(true);
      await addToAvoidList(db, ids.meera, ["someone@example.com"], at);

      const offered = (await myIntroductions(db, ids.imran, at)).find((introduction) => introduction.status === "offered");
      const paid = await respondYes(db, ids.imran, offered?.id ?? "", { useWaiver: false, simulatePayment: "success" }, at);
      expect(paid).toMatchObject({ ok: true, feeBasis: "paid" });

      const sneha = idOf(cast.namedAskers, "sneha");
      const [snehasQuestion] = await myQuestions(db, sneha, at);
      const answered = await submitAnswer(
        db,
        ids.rohit,
        snehasQuestion.questionId,
        {
          text: "Football at the HSR turf from 7 to 9, then dalma for the week and a long call home to Sambalpur. A quiet day.",
          pasted: false,
        },
        at,
      );
      expect(answered.ok).toBe(true);
      const rohitsNews = and(eq(consents.userId, ids.rohit), eq(consents.item, "email:product_news"));
      const [firstChoice] = await db.select({ granted: consents.granted }).from(consents).where(rohitsNews).orderBy(consents.id);
      await db.insert(consents).values({
        userId: ids.rohit,
        item: "email:product_news",
        granted: !firstChoice.granted,
        noticeVersion: NOTICE_VERSION,
        at,
      });
      expect((await pauseMembership(db, ids.vikram, at)).ok).toBe(true);

      const later = addHours(at, 1);
      await restoreEvaluators(db, later);
      await expectStartingStates(later);

      // Nothing of what was done is left over.
      const everyone = Object.values(ids);
      expect(
        await db
          .select()
          .from(blocks)
          .where(or(inArray(blocks.blockerId, everyone), inArray(blocks.blockedId, everyone))),
      ).toEqual([]);
      expect(await db.select().from(avoidList).where(inArray(avoidList.ownerId, everyone))).toEqual([]);
      expect(await db.select().from(orders).where(eq(orders.userId, ids.imran))).toEqual([]);
      expect(await findMember(db, ids.meera)).toMatchObject({ hideFromCollege: false, status: "active" });
      expect(await findMember(db, ids.vikram)).toMatchObject({ status: "active", admittedAt: null });
      expect(await findMember(db, karthik)).toMatchObject({ status: "active", hiddenPendingReview: false });
      // The consent ledger is only ever added to, so his first choice comes back as a new row.
      const news = await db.select({ granted: consents.granted }).from(consents).where(rohitsNews).orderBy(consents.id);
      expect(news.length).toBeGreaterThanOrEqual(3);
      expect(news[news.length - 1].granted).toBe(firstChoice.granted);
    },
    RESTORING_MS,
  );

  it(
    "never touches an account a visitor made, only what it did with the personas",
    async () => {
      const at = addHours(SEEDED_AT, 3);
      const asker = await makeAsker(db, { name: "Visitor asking" });
      const answerer = await makeAnswerer(db, { name: "Visitor answering" });
      const theirQuestion = await makeQuestion(db, asker.id, { openedAt: addDays(at, -10) });
      const theirAnswer = await makeAnswer(db, theirQuestion.id, answerer.id, { createdAt: addDays(at, -9) });
      const [meerasOpen] = await myQuestions(db, ids.meera, at);
      const toMeera = await makeAnswer(db, meerasOpen.questionId, answerer.id, { createdAt: at });

      const later = addHours(at, 1);
      await restoreEvaluators(db, later);

      const visitors = await db.select({ id: users.id }).from(users).where(inArray(users.id, [asker.id, answerer.id]));
      expect(visitors).toHaveLength(2);
      expect(await findMember(db, answerer.id)).toMatchObject({ admittedAt: answerer.admittedAt, status: "active" });
      expect(await getQuestionForAsker(db, asker.id, theirQuestion.id, later)).toMatchObject({
        answers: [expect.objectContaining({ answerId: theirAnswer.id })],
      });
      expect((await db.select().from(members).where(eq(members.userId, asker.id))).length).toBe(1);
      // His answer to Meera's question went with her question.
      const [meerasNow] = await myQuestions(db, ids.meera, later);
      const hersNow = await getQuestionForAsker(db, ids.meera, meerasNow.questionId, later);
      expect(hersNow?.answers.map((answer) => answer.answerId)).not.toContain(toMeera.id);
      await expectStartingStates(later);
    },
    RESTORING_MS,
  );

  it(
    "leaves a waiting visitor waiting, however many places the personas' past questions seemed to make",
    async () => {
      const at = addHours(SEEDED_AT, 5);
      const waiting = await makeAnswerer(db, { name: "Visitor waiting for a place", admittedAt: null, createdAt: at });
      const queued = await waitingPosition(db, waiting.id);
      expect(queued).not.toBeNull();

      const later = addHours(at, 1);
      await restoreEvaluators(db, later);

      expect(await findMember(db, waiting.id)).toMatchObject({ admittedAt: null });
      expect(await waitingPosition(db, waiting.id)).not.toBeNull();
      await expectStartingStates(later);
    },
    RESTORING_MS,
  );
});

describe("the week's questions that make places", () => {
  it("are only those already asked by the moment of counting", async () => {
    const at = addHours(SEEDED_AT, 7);
    const askedAt = addHours(at, 2);
    const before = await cityNumbers(db, DEMO_CITY, at);
    const beforeThen = await cityNumbers(db, DEMO_CITY, askedAt);
    const asker = await makeAsker(db, { name: "Visitor whose question is dated later" });
    await makeQuestion(db, asker.id, { openedAt: askedAt });

    expect((await cityNumbers(db, DEMO_CITY, at)).questionsThisWeek).toBe(before.questionsThisWeek);
    expect((await cityNumbers(db, DEMO_CITY, askedAt)).questionsThisWeek).toBe(beforeThen.questionsThisWeek + 1);
  });
});
