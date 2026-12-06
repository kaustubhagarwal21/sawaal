import { and, asc, eq, gte, inArray, notInArray } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { beforeAll, describe, expect, it } from "vitest";

import { DEMO_PASSWORD, FOUNDER_KEY, demoEmail } from "@/config/demo";
import { CITIES } from "@/config/options";
import { ANSWERS_PER_QUESTION, DEMO_STEP_HOURS, REPORT_PERIODS_DAYS, WEEK_DAYS } from "@/config/rules";
import type { Db } from "@/db";
import {
  answers,
  appMeta,
  consents,
  elitmusDirectory,
  introductions,
  memberPhotos,
  members,
  messages,
  orders,
  profileViews,
  questions,
  reports,
  users,
} from "@/db/schema";
import { EVALUATORS, NAMED_ANSWERERS, NAMED_ASKERS } from "@/demo/personas";
import { backgroundCity, isSeeded, rollCity, seedCity } from "@/demo/seed";
import { endOfStep, simulateCity } from "@/demo/world";
import { cityCapacity } from "@/lib/allowance";
import { returnUnreadSlots } from "@/server/answers";
import { verifyPassword } from "@/server/auth/passwords";
import { getBoard, periodStats } from "@/server/board";
import { CONSENT_ITEMS, missingRequiredConsents } from "@/server/consents";
import { settleLapses } from "@/server/introductions";
import { rebalanceRoles } from "@/server/members";
import { settleRefunds } from "@/server/payments";
import { admitWaiting, answersLeftThisWeek, cityNumbers, waitingPosition } from "@/server/places";

import { makeAnswer, makeAnswerer } from "./factories";
import { createTestDb } from "./test-db";

/** A Sunday morning in Bengaluru, read from a clock that does not stop at whole minutes. */
const NOW = new Date("2026-12-06T04:47:23.456Z");
const CITY = "bengaluru";

/** The city of RESUME S5. */
const ASKERS = 60;
const ANSWERERS = 258;
const WAITING = 18;
/** 21 background questions and the 8 named askers' open questions; Meera's makes 30 once the personas are restored. */
const QUESTIONS_THIS_WEEK = 29;
const STEPS_AT_SEED = 56;

/** The brief's budgets. */
const SEED_WITHIN_MS = 15_000;
const SEEDING_MS = 60_000;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const [WEEK, MONTH] = REPORT_PERIODS_DAYS;

const HAND_WRITTEN_KEYS = [FOUNDER_KEY, ...[...EVALUATORS, ...NAMED_ANSWERERS, ...NAMED_ASKERS].map((persona) => persona.key)];

const TABLES: Record<string, PgTable> = {
  users,
  members,
  memberPhotos,
  consents,
  elitmusDirectory,
  questions,
  answers,
  introductions,
  messages,
  orders,
  profileViews,
  reports,
};

let db: Db;
let seedMs: number;
let seededCounts: Record<string, number>;
let handWritten: Map<string, string>;
let handWrittenIds: string[];

async function rowCounts(on: Db): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const [name, table] of Object.entries(TABLES)) counts[name] = await on.$count(table);
  return counts;
}

/** Enough of the database to notice any change a second call might make. */
async function fingerprint(on: Db): Promise<unknown> {
  return {
    counts: await rowCounts(on),
    meta: await on.select({ key: appMeta.key, value: appMeta.value }).from(appMeta).orderBy(asc(appMeta.key)),
    introductions: await on
      .select({ id: introductions.id, status: introductions.status, endedAt: introductions.endedAt })
      .from(introductions)
      .orderBy(asc(introductions.id)),
    answers: await on
      .select({ id: answers.id, decision: answers.decision, slotReturnedAt: answers.slotReturnedAt })
      .from(answers)
      .orderBy(asc(answers.id)),
    orders: await on.select({ id: orders.id, status: orders.status }).from(orders).orderBy(asc(orders.id)),
  };
}

async function stepsDone(on: Db): Promise<number> {
  const [row] = await on.select({ value: appMeta.value }).from(appMeta).where(eq(appMeta.key, "world_steps_done"));
  return Number(row?.value);
}

function idOf(key: string): string {
  const id = handWritten.get(key);
  if (!id) throw new Error(`The seed has no account for ${key}.`);
  return id;
}

/** Pairs of answers by the same background answerer less than a week apart. */
async function crowdedWeeks(on: Db): Promise<string[]> {
  const rows = await on
    .select({ answererId: answers.answererId, createdAt: answers.createdAt })
    .from(answers)
    .where(notInArray(answers.answererId, handWrittenIds))
    .orderBy(asc(answers.answererId), asc(answers.createdAt));
  const crowded: string[] = [];
  for (let index = 1; index < rows.length; index += 1) {
    const [earlier, later] = [rows[index - 1], rows[index]];
    if (earlier.answererId !== later.answererId) continue;
    if (later.createdAt.getTime() - earlier.createdAt.getTime() < WEEK_DAYS * DAY) {
      crowded.push(`${later.answererId} at ${earlier.createdAt.toISOString()} and ${later.createdAt.toISOString()}`);
    }
  }
  return crowded;
}

async function mostAnswersOnAQuestion(on: Db): Promise<number> {
  const rows = await on.select({ questionId: answers.questionId }).from(answers);
  const perQuestion = new Map<string, number>();
  for (const row of rows) perQuestion.set(row.questionId, (perQuestion.get(row.questionId) ?? 0) + 1);
  return Math.max(...perQuestion.values());
}

/**
 * A row as text with its keys in order, so rows from the database and from
 * the simulation can be compared. Messages and profile views are numbered by
 * the database, so their ids are left out.
 */
function asText(row: object): string {
  const columns = Object.entries(row).filter(([key, value]) => !(key === "id" && typeof value === "number"));
  return JSON.stringify(columns.sort(([a], [b]) => a.localeCompare(b)));
}

beforeAll(async () => {
  db = await createTestDb();
  const started = performance.now();
  await seedCity(db, NOW);
  seedMs = performance.now() - started;
  seededCounts = await rowCounts(db);

  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(inArray(users.email, HAND_WRITTEN_KEYS.map(demoEmail)));
  handWritten = new Map();
  for (const key of HAND_WRITTEN_KEYS) {
    const row = rows.find((candidate) => candidate.email === demoEmail(key));
    if (row) handWritten.set(key, row.id);
  }
  handWrittenIds = [...handWritten.values()];
}, SEEDING_MS);

describe("seeding the demo city", () => {
  it("is quick, and says so afterwards", async () => {
    expect(seedMs).toBeLessThan(SEED_WITHIN_MS);
    expect(await isSeeded(db)).toBe(true);
    expect(await stepsDone(db)).toBe(STEPS_AT_SEED);
  });

  it("creates every hand-written account, all marked as demo accounts", async () => {
    expect(handWritten.size).toBe(HAND_WRITTEN_KEYS.length);
    const notDemo = await db.select({ id: users.id }).from(users).where(eq(users.isDemo, false));
    expect(notDemo).toEqual([]);

    const [founder] = await db.select().from(users).where(eq(users.id, idOf(FOUNDER_KEY)));
    expect(founder.role).toBe("founder");
    expect(await db.$count(members, eq(members.userId, founder.id))).toBe(0);
  });

  it("lets the founder, evaluators and named personas sign in with the demo password, and nobody else", async () => {
    const hashOf = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0].passwordHash;
    for (const key of [FOUNDER_KEY, "ananya", "vikram", NAMED_ANSWERERS[0].key, NAMED_ASKERS[0].key]) {
      expect(await verifyPassword(DEMO_PASSWORD, await hashOf(idOf(key)))).toBe(true);
    }
    const [invented] = await db.select().from(users).where(notInArray(users.id, handWrittenIds)).limit(1);
    expect(await verifyPassword(DEMO_PASSWORD, invented.passwordHash)).toBe(false);
  });

  it("has the city's numbers: 60 askers, 258 answerers, 18 of them waiting, an allowance of 1", async () => {
    const numbers = await cityNumbers(db, CITY, NOW);
    expect(numbers.askers).toBe(ASKERS);
    expect(numbers.admittedAnswerers + numbers.waitingAnswerers).toBe(ANSWERERS);
    expect(numbers.waitingAnswerers).toBe(WAITING);
    expect(numbers.allowance).toBe(1);
    expect(numbers.questionsThisWeek).toBe(QUESTIONS_THIS_WEEK);
    // The places were given for the week as it will be once Meera's question is restored.
    expect(cityCapacity(numbers.questionsThisWeek + 1)).toBe(numbers.admittedAnswerers);
    expect(await answersLeftThisWeek(db, idOf("rohit"), CITY, NOW)).toBe(1);
  });

  it("puts everyone in an open city", async () => {
    const cities = await db.selectDistinct({ city: members.city }).from(members);
    expect(cities).toEqual([{ city: CITY }]);
    expect(CITIES.find((city) => city.id === CITY)?.open).toBe(true);
  });

  it("gives places in sign-up order, with Vikram about twelfth in the queue and Rohit and Imran admitted", async () => {
    const queue = await db
      .select({ userId: members.userId, admittedAt: members.admittedAt })
      .from(members)
      .where(eq(members.canAnswer, true))
      .orderBy(asc(members.createdAt), asc(members.userId));
    const firstWaiting = queue.findIndex((row) => row.admittedAt === null);
    expect(firstWaiting).toBe(ANSWERERS - WAITING);
    expect(queue.slice(firstWaiting).every((row) => row.admittedAt === null)).toBe(true);

    const position = await waitingPosition(db, idOf("vikram"));
    expect(position).toBeGreaterThanOrEqual(10);
    expect(position).toBeLessThanOrEqual(14);
    expect(await waitingPosition(db, idOf("rohit"))).toBeNull();
    expect(await waitingPosition(db, idOf("imran"))).toBeNull();

    // The rules agree: no room to admit anyone else, and nobody's role should change.
    expect(await admitWaiting(db, CITY, NOW)).toEqual([]);
    expect(await rebalanceRoles(db, CITY, NOW)).toBe(0);
  });

  it("gives every member a complete profile, a photo, consents and a claimed directory record", async () => {
    const everyone = await db.select().from(members);
    expect(everyone).toHaveLength(ASKERS + ANSWERERS);
    for (const member of everyone) {
      expect(member.status).toBe("active");
      expect(member.verification).toBe("elitmus");
      expect(member.verifiedAt).not.toBeNull();
      expect(member.singleDeclaredAt).not.toBeNull();
      expect(member.canAsk).not.toBe(member.canAnswer);
    }

    const photos = await db.select().from(memberPhotos);
    expect(photos).toHaveLength(everyone.length);
    expect(photos.every((photo) => photo.contentType === "image/svg+xml" && photo.data.startsWith("<svg"))).toBe(true);

    const records = await db.select().from(elitmusDirectory);
    expect(new Set(records.map((record) => record.claimedBy))).toEqual(new Set(everyone.map((member) => member.userId)));

    const ledger = await db.select().from(consents).orderBy(asc(consents.id));
    for (const member of everyone) {
      const items = new Set(ledger.filter((row) => row.userId === member.userId).map((row) => row.item));
      expect(items).toEqual(new Set(CONSENT_ITEMS.map((item) => item.id)));
      expect(await missingRequiredConsents(db, member.userId, member.verification)).toEqual([]);
    }
  });

  it("shows both a yes and a later no in the consent log", async () => {
    const news = await db
      .select({ userId: consents.userId, granted: consents.granted })
      .from(consents)
      .where(eq(consents.item, "email:product_news"))
      .orderBy(asc(consents.at), asc(consents.id));
    const latest = new Map<string, boolean>();
    const everGranted = new Set<string>();
    for (const row of news) {
      latest.set(row.userId, row.granted);
      if (row.granted) everGranted.add(row.userId);
    }
    const withdrawn = [...everGranted].filter((userId) => latest.get(userId) === false);
    expect(withdrawn.length).toBeGreaterThanOrEqual(3);
  });

  it("gives each named asker one open question from the last week, answered only by invented members", async () => {
    for (const persona of NAMED_ASKERS) {
      const open = await db
        .select()
        .from(questions)
        .where(and(eq(questions.askerId, idOf(persona.key)), eq(questions.status, "open")));
      expect(open).toHaveLength(1);
      expect(open[0].cardId).toBe(persona.question.cardId);
      expect(NOW.getTime() - open[0].openedAt.getTime()).toBeLessThan(WEEK_DAYS * DAY);
      const written = await db.select().from(answers).where(eq(answers.questionId, open[0].id));
      expect(written.length).toBeGreaterThan(0);
      expect(written.length).toBeLessThanOrEqual(ANSWERS_PER_QUESTION - 1);
      expect(written.every((answer) => !handWrittenIds.includes(answer.answererId))).toBe(true);
    }
  });

  it("leaves the evaluators' activity to restoreEvaluators", async () => {
    const ids = EVALUATORS.map((persona) => idOf(persona.key));
    expect(await db.$count(questions, inArray(questions.askerId, ids))).toBe(0);
    expect(await db.$count(answers, inArray(answers.answererId, ids))).toBe(0);
    expect(await db.$count(introductions, inArray(introductions.answererId, ids))).toBe(0);
  });

  it("never lets an invented answerer write twice in a week, or a question hold more than seven answers", async () => {
    expect(await crowdedWeeks(db)).toEqual([]);
    expect(await mostAnswersOnAQuestion(db)).toBeLessThanOrEqual(ANSWERS_PER_QUESTION - 1);
  });

  it("files a few reports in different states for the moderation queue", async () => {
    const filed = await db.select().from(reports);
    expect(filed.length).toBeGreaterThanOrEqual(3);
    expect(filed.length).toBeLessThanOrEqual(5);
    expect(new Set(filed.map((report) => report.status)).size).toBeGreaterThanOrEqual(2);
    for (const report of filed) {
      expect(handWrittenIds).not.toContain(report.reporterId);
      expect(handWrittenIds).not.toContain(report.subjectId);
    }
  });

  it("gives the Board real numbers", async () => {
    const board = await getBoard(db, CITY, NOW);
    const { week, month } = board.periods;
    expect(week.days).toBe(WEEK);
    expect(week.questions).toBe(QUESTIONS_THIS_WEEK);
    expect(week.answers).toBeGreaterThan(week.questions);
    expect(week.shareRead).toBeGreaterThan(0);
    expect(week.shareRead).toBeLessThan(1);
    expect(week.medianHoursToRead).toBeGreaterThan(0);
    expect(week.introductions).toBeGreaterThan(0);
    expect(month.saidYes).toBeGreaterThan(0);
    expect(month.firstMeetings).toBeGreaterThan(0);
    expect(month.questions).toBeGreaterThan(week.questions);
    expect(board.money.paidInr).toBeGreaterThan(0);
    expect(board.money.refundedInr).toBeGreaterThan(0);
    expect(board.money.introductionsFree).toBeGreaterThan(0);
    expect(board.typicalAnswerer.answersWritten).not.toBeNull();
    expect(board.typicalAnswerer.shareWithAnIntroduction).toBeGreaterThan(0);
    expect(await periodStats(db, CITY, MONTH, NOW)).toEqual(month);
  });

  it("does nothing when asked to seed again", async () => {
    const before = await fingerprint(db);
    const again = await seedCity(db, new Date(NOW.getTime() + HOUR));
    expect(again.seeded).toBe(false);
    expect(await fingerprint(db)).toEqual(before);
  });
});

describe("rolling the city on", () => {
  it("applies the one step due after twelve hours, and nothing on a repeat call", async () => {
    const later = new Date(NOW.getTime() + 12 * HOUR);
    expect(await rollCity(db, later)).toBe(1);
    expect(await stepsDone(db)).toBe(STEPS_AT_SEED + 1);
    const before = await fingerprint(db);
    expect(await rollCity(db, later)).toBe(0);
    expect(await fingerprint(db)).toEqual(before);
  });

  it("applies three more after another thirty-six hours, and nothing on a repeat call", async () => {
    const later = new Date(NOW.getTime() + 48 * HOUR);
    expect(await rollCity(db, later)).toBe(3);
    expect(await stepsDone(db)).toBe(STEPS_AT_SEED + 4);
    const before = await fingerprint(db);
    expect(await rollCity(db, later)).toBe(0);
    expect(await fingerprint(db)).toEqual(before);
  });

  it("leaves exactly the simulation's background rows behind", async () => {
    await expectBackgroundAsSimulated(STEPS_AT_SEED + 4);
  });

  it("puts right what the clock jobs did to the background while it was days behind", async () => {
    // Nobody visits for ten days; then the product's own clock jobs run before the city catches up.
    const later = new Date(NOW.getTime() + 12 * DAY);
    await settleLapses(db, later);
    await settleRefunds(db, later);
    await returnUnreadSlots(db, later);
    expect(await rollCity(db, later)).toBe(20);
    await expectBackgroundAsSimulated(STEPS_AT_SEED + 24);
  });

  it("still keeps every invented answerer to one answer a week", async () => {
    expect(await crowdedWeeks(db)).toEqual([]);
    expect(await mostAnswersOnAQuestion(db)).toBeLessThanOrEqual(ANSWERS_PER_QUESTION - 1);
  });
});

describe("rolling on after real members have filled a background question", () => {
  it(
    "leaves out the background answer that finds no place, and everything that would have followed from it",
    async () => {
      const meta = new Map((await db.select().from(appMeta)).map((row) => [row.key, row.value]));
      const epoch = new Date(String(meta.get("world_epoch")));
      const seed = Number(meta.get("world_seed"));
      const done = await stepsDone(db);
      const last = done + 20;
      const stepOf = (at: Date) => Math.ceil((at.getTime() - epoch.getTime()) / (DEMO_STEP_HOURS * HOUR));
      const ahead = simulateCity({ members: backgroundCity(epoch, seed).members, epoch, seed, steps: last });
      const openedAt = new Map(ahead.questions.map((question) => [question.id, question.openedAt]));
      const answerById = new Map(ahead.answers.map((answer) => [answer.id, answer]));

      // A background answer still to come, to a question already asked, which its asker
      // will read and introduce herself to in a later evening.
      const planned = ahead.introductions
        .map((introduction) => ({ introduction, answer: answerById.get(introduction.answerId) }))
        .find(
          ({ introduction, answer }) =>
            answer !== undefined &&
            stepOf(answer.createdAt) > done &&
            stepOf(openedAt.get(answer.questionId) ?? answer.createdAt) < stepOf(answer.createdAt) &&
            stepOf(introduction.createdAt) > stepOf(answer.createdAt) &&
            stepOf(introduction.createdAt) < last,
        );
      if (!planned?.answer) throw new Error("The background plans no such answer in the next twenty evenings.");
      const { introduction, answer } = planned;
      const arrives = stepOf(answer.createdAt);

      // The city reaches the evening before the answer is due. Then real members take every place left.
      await rollCity(db, endOfStep(epoch, arrives - 1));
      const onTheQuestion = () => db.$count(answers, eq(answers.questionId, answer.questionId));
      for (let taken = await onTheQuestion(); taken < ANSWERS_PER_QUESTION; taken += 1) {
        const visitor = await makeAnswerer(db, { name: `Visitor ${taken}` });
        await makeAnswer(db, answer.questionId, visitor.id, { createdAt: endOfStep(epoch, arrives - 1) });
      }

      // The evening it was due, the question is full: it stays out, and the question keeps its eight.
      expect(await rollCity(db, endOfStep(epoch, arrives))).toBe(1);
      expect(await onTheQuestion()).toBe(ANSWERS_PER_QUESTION);
      expect(await db.$count(answers, eq(answers.id, answer.id))).toBe(0);

      // Later evenings would have brought her reading of it and her introduction. None of that is written,
      // and the roll still goes through.
      expect(await rollCity(db, endOfStep(epoch, last))).toBe(last - arrives);
      expect(await db.$count(answers, eq(answers.id, answer.id))).toBe(0);
      expect(await db.$count(introductions, eq(introductions.id, introduction.id))).toBe(0);
      expect(await db.$count(messages, eq(messages.introductionId, introduction.id))).toBe(0);
      expect(await db.$count(orders, eq(orders.introductionId, introduction.id))).toBe(0);
      expect(
        await db.$count(
          profileViews,
          and(
            eq(profileViews.viewerId, introduction.askerId),
            eq(profileViews.subjectId, introduction.answererId),
            gte(profileViews.at, answer.createdAt),
          ),
        ),
      ).toBe(0);
      expect(await onTheQuestion()).toBe(ANSWERS_PER_QUESTION);

      // Everything else those evenings planned elsewhere in the city is there.
      const elsewhere = ahead.introductions.filter(
        (row) => row.questionId !== answer.questionId && stepOf(row.createdAt) > done,
      );
      expect(elsewhere.length).toBeGreaterThan(0);
      expect(await db.$count(introductions, inArray(introductions.id, elsewhere.map((row) => row.id)))).toBe(
        elsewhere.length,
      );
    },
    SEEDING_MS,
  );
});

/** Every background row in the database is the simulation's row for this many steps, column for column. */
async function expectBackgroundAsSimulated(steps: number): Promise<void> {
  const meta = new Map((await db.select().from(appMeta)).map((row) => [row.key, row.value]));
  const epoch = new Date(meta.get("world_epoch") as string);
  const seed = Number(meta.get("world_seed"));
  const world = simulateCity({ members: backgroundCity(epoch, seed).members, epoch, seed, steps });

  const backgroundQuestions = await db.select().from(questions).where(notInArray(questions.askerId, handWrittenIds));
  const questionIds = backgroundQuestions.map((question) => question.id);
  const backgroundIntroductions = await db
    .select()
    .from(introductions)
    .where(notInArray(introductions.askerId, handWrittenIds));
  const introductionIds = backgroundIntroductions.map((introduction) => introduction.id);
  const tables = {
    questions: [backgroundQuestions, world.questions],
    answers: [await db.select().from(answers).where(inArray(answers.questionId, questionIds)), world.answers],
    introductions: [backgroundIntroductions, world.introductions],
    orders: [await db.select().from(orders).where(inArray(orders.introductionId, introductionIds)), world.orders],
    messages: [await db.select().from(messages).where(inArray(messages.introductionId, introductionIds)), world.messages],
    profileViews: [
      await db.select().from(profileViews).where(notInArray(profileViews.viewerId, handWrittenIds)),
      world.profileViews,
    ],
  } as const;
  for (const [name, [stored, simulated]] of Object.entries(tables)) {
    const storedText = (stored as object[]).map(asText).sort();
    const simulatedText = (simulated as object[]).map(asText).sort();
    expect(simulatedText.length, name).toBeGreaterThan(0);
    expect(storedText.length, name).toBe(simulatedText.length);
    expect(storedText, name).toEqual(simulatedText);
  }
}

describe("two requests at once", () => {
  it(
    "seed the city once and apply each step once",
    async () => {
      const other = await createTestDb();
      const seeded = await Promise.all([seedCity(other, NOW), seedCity(other, NOW)]);
      expect(seeded.map((result) => result.seeded).sort()).toEqual([false, true]);
      expect(await rowCounts(other)).toEqual(seededCounts);

      const later = new Date(NOW.getTime() + 12 * HOUR);
      const applied = await Promise.all([rollCity(other, later), rollCity(other, later)]);
      expect(applied.sort()).toEqual([0, 1]);
      expect(await stepsDone(other)).toBe(STEPS_AT_SEED + 1);
    },
    SEEDING_MS,
  );
});
