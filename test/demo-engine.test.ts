import { and, asc, count, eq, gt, inArray, isNotNull } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import {
  ANSWERS_PER_QUESTION,
  DEMO_STEP_HOURS,
  INTRODUCTION_FEE_INR,
  REFUND_IF_SILENT_DAYS,
  RESPONSE_WINDOW_HOURS,
} from "@/config/rules";
import type { Db } from "@/db";
import {
  answers,
  appMeta,
  events,
  introductions,
  members,
  messages,
  orders,
  outbox,
  profileViews,
  questionOffers,
  questions,
} from "@/db/schema";
import { ANSWER_BANK, STOCK_ANSWERS } from "@/demo/answer-bank";
import { ANSWERER_CHAT, ASKER_CHAT } from "@/demo/chat-lines";
import {
  DEMO_PACE,
  RESTORED_META_KEY,
  addMinutes,
  ensureDemo,
  isConsideredAnswer,
  loadCast,
  nearestCard,
  runEngine,
  type Cast,
} from "@/demo/engine";
import { NAMED_ASKERS } from "@/demo/personas";
import { backgroundCity, isSeeded, rollCity } from "@/demo/seed";
import { endOfStep, simulateCity } from "@/demo/world";
import { ageFrom } from "@/lib/age";
import { defaultAgeRange, isEligible } from "@/lib/eligibility";
import { addDays, addHours } from "@/lib/time";
import { questionFullNotice, submitAnswer } from "@/server/answers";
import { factsFromRow, findMember } from "@/server/facts";
import { introduce, respondYes } from "@/server/introductions";
import { ordersFor } from "@/server/payments";
import { getQuestionForAsker, myQuestions, postQuestion, type QuestionInput } from "@/server/questions";

import { makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "./factories";
import { createTestDb } from "./test-db";

/** When the demo is first used: a Monday evening in Bengaluru. */
const T0 = new Date("2026-12-07T13:30:00Z");
/** One press of "Let an evening pass" later. */
const EVENING = addHours(T0, 12);

/** Seeding the whole city in an in-memory Postgres takes a while; each engine run is quick. */
const SEEDING_MS = 120_000;
const ENGINE_MS = 60_000;

const CONSIDERED =
  "Last Sunday I played football at the HSR turf from 7 to 9, then cooked dalma for my flatmate Ankit and called my mother in Sambalpur. Small things, but they are what my week is built around.";
const THIN = "I am a simple person who likes to go with the flow and enjoy every day.";
const CONSIDERED_DISH =
  "Rajma chawal, the way my mother makes it in Jammu. I soak the beans overnight, cook them for 2 hours with ginger, and my flatmate Arjun now plans his Sundays around it.";
const OWN_WORDS = "What is the one meal you cook when you want to feel looked after?";
const UNMATCHED = "Which book have you read more than twice, and why?";

let db: Db;
let cast: Cast;
let ananya: string;
let rohit: string;

function idOf(map: Map<string, string>, key: string): string {
  const id = map.get(key);
  if (!id) throw new Error(`The seed has no account for ${key}.`);
  return id;
}

function namedKeyOf(userId: string): string {
  for (const [key, id] of cast.namedAnswerers) if (id === userId) return key;
  throw new Error("That answer was not written by a named answerer.");
}

function cardQuestion(cardId: string | null, text: string | null, birthYear: number, at: Date): QuestionInput {
  return {
    cardId,
    text,
    ...defaultAgeRange(ageFrom(birthYear, at)),
    intents: [],
    requireSharedLanguage: false,
    requireSameHomeState: false,
    showLanguagesInStub: false,
  };
}

/** Writes an answer to the open question of the first of these named askers that will take it. */
async function answerNamedAsker(writerId: string, keys: string[], text: string, at: Date) {
  for (const key of keys) {
    const [open] = await myQuestions(db, idOf(cast.namedAskers, key), at);
    if (!open || open.status !== "open") continue;
    const written = await submitAnswer(db, writerId, open.questionId, { text, pasted: false }, at);
    if (written.ok) return { key, answerId: written.answerId };
  }
  throw new Error("No named asker's question would take that answer.");
}

async function introductionFor(answerId: string) {
  const [row] = await db.select().from(introductions).where(eq(introductions.answerId, answerId));
  return row;
}

async function linesAfterYes(introductionId: string, senderId: string) {
  const [introduction] = await db.select().from(introductions).where(eq(introductions.id, introductionId));
  if (!introduction.respondedAt) return [];
  const rows = await db
    .select({ body: messages.body })
    .from(messages)
    .where(
      and(
        eq(messages.introductionId, introductionId),
        eq(messages.senderId, senderId),
        gt(messages.createdAt, introduction.respondedAt),
      ),
    )
    .orderBy(asc(messages.id));
  return rows.map((row) => row.body);
}

/** Enough of the database to notice any change a run makes. */
async function snapshot() {
  const total = async (table: PgTable) => (await db.select({ n: count() }).from(table))[0].n;
  return {
    questions: await db
      .select({ id: questions.id, status: questions.status })
      .from(questions)
      .orderBy(asc(questions.id)),
    answers: await db
      .select({ id: answers.id, decision: answers.decision, reply: answers.followupReply, returned: answers.slotReturnedAt })
      .from(answers)
      .orderBy(asc(answers.id)),
    introductions: await db
      .select({ id: introductions.id, status: introductions.status, feeBasis: introductions.feeBasis })
      .from(introductions)
      .orderBy(asc(introductions.id)),
    orders: await db.select({ id: orders.id, status: orders.status }).from(orders).orderBy(asc(orders.id)),
    messages: await total(messages),
    notices: await total(outbox),
    events: await total(events),
    profileViews: await total(profileViews),
    offers: await total(questionOffers),
    admitted: (await db.select({ n: count() }).from(members).where(isNotNull(members.admittedAt)))[0].n,
    meta: await db.select({ key: appMeta.key, value: appMeta.value }).from(appMeta).orderBy(asc(appMeta.key)),
  };
}

beforeAll(async () => {
  db = await createTestDb();
  await ensureDemo(db, T0);
  cast = await loadCast(db);
  ananya = idOf(cast.evaluators, "ananya");
  rohit = idOf(cast.evaluators, "rohit");
}, SEEDING_MS);

describe("what a named asker counts as a considered answer", () => {
  it("wants some length, a concrete detail and none of the lines that fit anyone", () => {
    expect(isConsideredAnswer(CONSIDERED)).toBe(true);
    expect(isConsideredAnswer(CONSIDERED_DISH)).toBe(true);
    expect(isConsideredAnswer(THIN)).toBe(false);
    expect(
      isConsideredAnswer(
        "Honestly my weekends are quiet and slow, mostly sleeping in and cooking something simple and then calling home for a while.",
      ),
    ).toBe(false);
    expect(
      isConsideredAnswer(
        "Every Sunday I cook for my flatmate Ankit and we watch a film. I believe in quality time with the people around me, always.",
      ),
    ).toBe(false);
  });
});

describe("the card nearest a question in her own words", () => {
  it("is the one whose words it shares most, the first on a tie, and none when it shares nothing", () => {
    expect(nearestCard(OWN_WORDS)).toBe("one-dish");
    expect(nearestCard("How do you and your parents settle an argument about money?")).toBe("parents-disagree");
    expect(nearestCard("Money or family?")).toBe("money-home");
    expect(nearestCard(UNMATCHED)).toBeNull();
  });
});

describe("the first visit", () => {
  it("seeds the city and restores the personas, then leaves a quiet minute alone", async () => {
    expect(await isSeeded(db)).toBe(true);
    const [restored] = await db.select().from(appMeta).where(eq(appMeta.key, RESTORED_META_KEY));
    expect(restored?.value).toBe(T0.toISOString());
    expect(await myQuestions(db, ananya, T0)).toEqual([]);

    const before = await snapshot();
    await ensureDemo(db, new Date(T0.getTime() + 30_000));
    expect(await snapshot()).toEqual(before);
  });

  it("costs a page one small read while nothing is due", async () => {
    const watched = countingStatements(db);
    await ensureDemo(watched.db, new Date(T0.getTime() + 40_000));
    // The only write it may make is the mark of the last visit, at most once a minute.
    expect(watched.statements.filter((statement) => statement !== "insert")).toEqual(["select"]);
  });
});

describe("a demo that cannot catch up", () => {
  it("never throws, so a page or a sign-in goes on without it, and says what went wrong in the log", async () => {
    const unreachable = new Proxy({} as Db, {
      get() {
        throw new Error("The database cannot be reached.");
      },
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    onTestFinished(() => logged.mockRestore());

    await expect(ensureDemo(unreachable, T0)).resolves.toBeUndefined();
    expect(logged).toHaveBeenCalledTimes(1);
  });
});

describe("one evening of the demo", () => {
  let snehaKey: string;
  let rohitsAnswer: string;
  let thinAnswer: string;
  let paidAnswer: string;
  let paidWriter: string;
  let ownWordsAsker: string;
  let unmatchedAsker: string;

  // What real members do in the first minutes. Then the engine catches up with a whole evening in one run.
  beforeAll(async () => {
    const thinWriter = await makeAnswerer(db, { name: "Visitor writing briefly" });
    const payer = await makeAnswerer(db, { name: "Visitor who will pay" });
    paidWriter = payer.id;
    // His first introduction, a month ago, was free, so his next yes costs the fee.
    const earlierAsker = await makeAsker(db, { name: "Visitor asking earlier" });
    const earlierQuestion = await makeQuestion(db, earlierAsker.id, {
      openedAt: addDays(T0, -30),
      status: "closed",
      closedAt: addDays(T0, -23),
    });
    const earlierAnswer = await makeAnswer(db, earlierQuestion.id, payer.id, {
      createdAt: addDays(T0, -30),
      readAt: addDays(T0, -29),
      decision: "introduce",
      decidedAt: addDays(T0, -29),
    });
    await makeIntroduction(db, earlierAnswer, earlierAsker.id, {
      status: "closed",
      feeBasis: "first_free",
      createdAt: addDays(T0, -29),
      respondedAt: addDays(T0, -29),
      endedAt: addDays(T0, -25),
    });
    const ownWords = await makeAsker(db, { name: "Visitor in her own words" });
    const unmatched = await makeAsker(db, { name: "Visitor asking about books" });
    ownWordsAsker = ownWords.id;
    unmatchedAsker = unmatched.id;

    const asked = await postQuestion(db, ananya, cardQuestion("last-sunday", null, 2001, addMinutes(T0, 1)), addMinutes(T0, 1));
    expect(asked.ok).toBe(true);
    const introducing = NAMED_ASKERS.filter(
      (persona) => persona.script.whenAnswerIsConsidered === "introduce" && !persona.script.goesSilent,
    ).map((persona) => persona.key);
    const toSneha = await answerNamedAsker(rohit, introducing, CONSIDERED, addMinutes(T0, 2));
    snehaKey = toSneha.key;
    rohitsAnswer = toSneha.answerId;
    thinAnswer = (await answerNamedAsker(thinWriter.id, introducing, THIN, addMinutes(T0, 3))).answerId;
    paidAnswer = (await answerNamedAsker(payer.id, ["tanvi"], CONSIDERED_DISH, addMinutes(T0, 4))).answerId;
    expect((await postQuestion(db, ownWords.id, cardQuestion(null, OWN_WORDS, 2001, T0), addMinutes(T0, 5))).ok).toBe(true);
    expect((await postQuestion(db, unmatched.id, cardQuestion(null, UNMATCHED, 2001, T0), addMinutes(T0, 6))).ok).toBe(true);

    await runEngine(db, EVENING);
  }, ENGINE_MS);

  it("gives her card question eight answers from named answerers who pass her filters, in the deliberate mix", async () => {
    const [mine] = await myQuestions(db, ananya, EVENING);
    const question = await getQuestionForAsker(db, ananya, mine.questionId, EVENING);
    const her = await findMember(db, ananya);
    if (!question || !her) throw new Error("Her question is missing.");
    expect(question.answers).toHaveLength(ANSWERS_PER_QUESTION);

    const qualities: string[] = [];
    for (const answer of question.answers) {
      const key = namedKeyOf(answer.answererId);
      const banked = ANSWER_BANK["last-sunday"][key];
      expect(answer.text).toBe(banked.text);
      qualities.push(banked.quality);
      const him = await findMember(db, answer.answererId);
      if (!him) throw new Error("An answerer is missing.");
      expect(isEligible(factsFromRow(him, question.openedAt), factsFromRow(her, question.openedAt), question.filters)).toBe(true);
    }
    expect(qualities.filter((quality) => quality === "generic")).toHaveLength(2);
    expect(qualities).toContain("too_long");
    expect(qualities.filter((quality) => quality === "funny")).toHaveLength(1);
    expect(question.answers.some((answer) => answer.pasted)).toBe(true);

    // The last place taken, she hears so in the same words a real member's answer would bring.
    const full = questionFullNotice(mine.questionId);
    const told = await db
      .select({ subject: outbox.subject, body: outbox.body, link: outbox.link })
      .from(outbox)
      .where(and(eq(outbox.toUserId, ananya), eq(outbox.subject, full.subject)));
    expect(told).toEqual([full]);

    // They arrived at the engine's pace, the last within the evening.
    const arrivals = await db
      .select({ createdAt: answers.createdAt })
      .from(answers)
      .where(eq(answers.questionId, mine.questionId))
      .orderBy(asc(answers.createdAt));
    expect(arrivals.map((row) => (row.createdAt.getTime() - question.openedAt.getTime()) / 60_000)).toEqual([
      ...DEMO_PACE.answerOffsetsMinutes,
    ]);
  });

  it("answers a question in her own words from the nearest card, and one that matches no card with each man's stock answer", async () => {
    for (const [askerId, expected] of [
      [ownWordsAsker, (key: string) => ANSWER_BANK["one-dish"][key].text],
      [unmatchedAsker, (key: string) => STOCK_ANSWERS[key].text],
    ] as const) {
      const [theirs] = await myQuestions(db, askerId, EVENING);
      const question = await getQuestionForAsker(db, askerId, theirs.questionId, EVENING);
      expect(question?.cardId).toBeNull();
      expect(question?.answers).toHaveLength(ANSWERS_PER_QUESTION);
      for (const answer of question?.answers ?? []) expect(answer.text).toBe(expected(namedKeyOf(answer.answererId)));
    }
  });

  it("has a named asker read a considered answer, keep it and introduce herself", async () => {
    const [answer] = await db.select().from(answers).where(eq(answers.id, rohitsAnswer));
    expect(answer.decision).toBe("introduce");
    // She reads it hours after it was written; the keep and the introduction are dated at the run that makes them.
    expect(answer.readAt?.getTime()).toBe(EVENING.getTime());
    expect(answer.decidedAt?.getTime()).toBe(EVENING.getTime());

    const introduction = await introductionFor(rohitsAnswer);
    const persona = NAMED_ASKERS.find((one) => one.key === snehaKey);
    expect(introduction).toMatchObject({ status: "offered", openingLine: persona?.script.openingLine });
    const notices = await db.select({ subject: outbox.subject }).from(outbox).where(eq(outbox.toUserId, rohit));
    expect(notices.map((notice) => notice.subject)).toEqual(
      expect.arrayContaining(["Your answer was read", "Someone has introduced themselves to you"]),
    );
  });

  it("passes a thin answer, and says it was generic", async () => {
    const [answer] = await db.select().from(answers).where(eq(answers.id, thinAnswer));
    expect(answer).toMatchObject({ decision: "pass", tags: ["generic"] });
    expect(await introductionFor(thinAnswer)).toBeUndefined();
  });

  it("changes nothing when it runs again at the same moment", async () => {
    const before = await snapshot();
    await runEngine(db, EVENING);
    expect(await snapshot()).toEqual(before);
  });

  it("has the named answerer say yes to her introduction, and write first", async () => {
    const at = addMinutes(EVENING, 10);
    const [mine] = await myQuestions(db, ananya, at);
    const question = await getQuestionForAsker(db, ananya, mine.questionId, at);
    const chosen =
      question?.answers.find((answer) =>
        ["specific", "thoughtful"].includes(ANSWER_BANK["last-sunday"][namedKeyOf(answer.answererId)].quality),
      ) ?? question?.answers[0];
    if (!chosen) throw new Error("Her question has no answers.");
    const made = await introduce(db, ananya, chosen.answerId, "Your Sunday sounded a lot like mine. I am Ananya.", at);
    if (!made.ok) throw new Error(made.message);

    await runEngine(db, addMinutes(EVENING, 20));
    const [introduction] = await db.select().from(introductions).where(eq(introductions.id, made.introductionId));
    expect(introduction.status).toBe("open");
    expect(introduction.feeBasis).not.toBeNull();
    expect(introduction.respondedAt?.getTime()).toBe(addMinutes(at, DEMO_PACE.yesAfterMinutes).getTime());
    expect(await linesAfterYes(made.introductionId, chosen.answererId)).toEqual([
      ANSWERER_CHAT[namedKeyOf(chosen.answererId)][0],
    ]);
  });

  it("has the named asker write to him once he says yes", async () => {
    const at = addMinutes(EVENING, 20);
    const introduction = await introductionFor(rohitsAnswer);
    const yes = await respondYes(db, rohit, introduction.id, { useWaiver: false, simulatePayment: "success" }, at);
    expect(yes).toMatchObject({ ok: true, feeBasis: "first_free", amountPaidInr: 0 });

    await runEngine(db, addMinutes(EVENING, 30));
    expect(await linesAfterYes(introduction.id, introduction.askerId)).toEqual([ASKER_CHAT[snehaKey][0]]);
  });

  it(
    `gives his fee back when Tanvi never writes, ${REFUND_IF_SILENT_DAYS} days after his yes`,
    async () => {
      const at = addMinutes(EVENING, 30);
      const introduction = await introductionFor(paidAnswer);
      expect(introduction).toMatchObject({ status: "offered", askerId: idOf(cast.namedAskers, "tanvi") });
      const yes = await respondYes(db, paidWriter, introduction.id, { useWaiver: false, simulatePayment: "success" }, at);
      expect(yes).toMatchObject({ ok: true, feeBasis: "paid", amountPaidInr: INTRODUCTION_FEE_INR });

      await runEngine(db, addHours(at, 1));
      expect(await linesAfterYes(introduction.id, introduction.askerId)).toEqual([]);
      expect(await ordersFor(db, paidWriter)).toMatchObject([{ introductionId: introduction.id, status: "paid" }]);

      await runEngine(db, addHours(addDays(at, REFUND_IF_SILENT_DAYS), 1));
      expect(await linesAfterYes(introduction.id, introduction.askerId)).toEqual([]);
      expect(await ordersFor(db, paidWriter)).toMatchObject([{ introductionId: introduction.id, status: "refunded" }]);
    },
    ENGINE_MS,
  );
});

describe("the first visit after days away", () => {
  it(
    "brings the background up to date before the clock jobs run, so they never end what a background member has answered",
    async () => {
      const meta = new Map((await db.select().from(appMeta)).map((row) => [row.key, row.value]));
      const epoch = new Date(String(meta.get("world_epoch")));
      const seed = Number(meta.get("world_seed"));
      const done = Number(meta.get("world_steps_done"));
      const stepOf = (at: Date) => Math.ceil((at.getTime() - epoch.getTime()) / (DEMO_STEP_HOURS * 3_600_000));
      const ahead = simulateCity({ members: backgroundCity(epoch, seed).members, epoch, seed, steps: done + 20 });

      // An introduction between background members still to come, answered yes an evening or more after it was made.
      const answered = ahead.introductions.find(
        (introduction) =>
          introduction.feeBasis !== null &&
          introduction.respondedAt !== null &&
          stepOf(introduction.createdAt) > done &&
          stepOf(introduction.respondedAt) > stepOf(introduction.createdAt),
      );
      if (!answered) throw new Error("The background has no introduction answered in a later evening.");
      const statusOf = async () =>
        (await db.select({ status: introductions.status }).from(introductions).where(eq(introductions.id, answered.id)))[0]
          ?.status;

      // The city reaches the evening she introduced herself, and then nobody comes for days.
      await rollCity(db, endOfStep(epoch, stepOf(answered.createdAt)));
      expect(await statusOf()).toBe("offered");

      // The next visit comes after his time to reply has run out. By then, in the background, he has said yes.
      const later = addHours(answered.createdAt, RESPONSE_WINDOW_HOURS + 1);
      await runEngine(db, later);

      expect(await statusOf()).not.toBe("lapsed");
      const lapseNotices = await db
        .select({ subject: outbox.subject })
        .from(outbox)
        .where(
          and(
            inArray(outbox.toUserId, [answered.askerId, answered.answererId]),
            eq(outbox.link, "/introductions"),
            eq(outbox.createdAt, later),
          ),
        );
      expect(lapseNotices).toEqual([]);
    },
    ENGINE_MS,
  );
});

/** The same database, with every statement a call makes through it written down by kind. */
function countingStatements(on: Db): { db: Db; statements: string[] } {
  const kinds = new Set(["select", "selectDistinct", "insert", "update", "delete", "execute", "transaction"]);
  const statements: string[] = [];
  const counted = new Proxy(on, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof value !== "function" || !kinds.has(String(property))) return value;
      return (...args: unknown[]) => {
        statements.push(String(property));
        return (value as (...args: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { db: counted, statements };
}
