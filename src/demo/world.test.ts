import { describe, expect, it } from "vitest";

import { ANSWER_TAGS, DECISIONS, INTRODUCTION_STATUSES } from "@/config/options";
import {
  ANSWERS_PER_QUESTION,
  DEMO_STEP_HOURS,
  FIRST_INTRODUCTION_FREE,
  FOLLOWUP_REPLY_HOURS,
  INTRODUCTION_FEE_INR,
  KEEP_DAYS,
  MAX_INTRODUCTIONS_PER_QUESTION,
  MESSAGE_MAX_CHARS,
  NO_RESPONSE_LOCKOUT_DAYS,
  OPENING_LINE_MAX_CHARS,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  RESPONSE_WINDOW_HOURS,
  SAFETY_CARD_AFTER_MESSAGES,
  UNREAD_RETURN_DAYS,
  WAIVER_YEAR_DAYS,
  WAIVERS_PER_YEAR,
  WEEK_DAYS,
} from "@/config/rules";
import { FOLLOWUP_PRESETS, findCard } from "@/content/question-cards";
import { ageFrom } from "@/lib/age";
import { defaultAgeRange, isEligible, type PersonFacts } from "@/lib/eligibility";
import { findContactDetails } from "@/lib/text-checks";
import { REFUND_REASONS } from "@/server/refunds";

import { ANSWER_BANK, type BankAnswer } from "./answer-bank";
import { generateCity } from "./generate-city";
import { createRandom } from "./random";
import {
  endOfStep,
  simulateCity,
  toWorldMember,
  uuidFrom,
  type AnswerRow,
  type IntroductionRow,
  type MessageRow,
  type QuestionRow,
  type WorldMember,
  type WorldRows,
} from "./world";

/**
 * The background city is checked the way an interviewer would read it: every
 * rule of the product as an invariant over every row, then the two properties
 * the demo clock relies on, then sanity ranges on the totals the Board shows.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// What world.md asks of the background, beyond the product's own rules.
const NOBODY_ASKS_AGAIN_WITHIN_DAYS = 5;
const SHE_REPLIES_WITHIN_DAYS = 2;
const MOST_MESSAGES = 14;
const CLOSED_NO_SOONER_THAN_DAYS = 3;
const MET_NO_SOONER_THAN_DAYS = 4;
/** She opens his profile while reading, a few minutes before she decides. */
const READING_MINUTES = 15;

const EPOCH = new Date("2026-11-08T14:30:00.000Z");
const STEPS = 56;
const SEED = 7;
const END = endOfStep(EPOCH, STEPS).getTime();

/** The member ids are repeatable too, so a failure names the same people every run. */
function membersOf(options: Parameters<typeof generateCity>[0], joinedAt: (index: number, daysAgo: number) => Date) {
  const ids = createRandom(options.seed + 1000);
  return generateCity(options).map((generated, index) =>
    toWorldMember(generated, uuidFrom(ids), joinedAt(index, generated.joinedDaysAgo)),
  );
}

const MEMBERS = membersOf(
  { city: "bengaluru", askers: 50, answerers: 243, waiting: 17, seed: SEED, year: 2026 },
  (_, daysAgo) => new Date(EPOCH.getTime() - daysAgo * DAY),
);
const CITY = { members: MEMBERS, epoch: EPOCH, seed: SEED, steps: STEPS };
const WORLD = simulateCity(CITY);

/**
 * The same city run on for longer. In its first four weeks most yeses are
 * free (a first introduction, or a waiver), so too few fees are paid for a
 * refund to fall due. By sixty days there are refunds to check, and by a
 * hundred there is at least one of each kind the simulation makes; the rarest
 * is her withdrawing within REFUND_IF_WITHDRAWN_HOURS of his yes after she
 * has written. Built once, and only by the tests that need it.
 */
const LONGER_STEPS = 200;
let longer: WorldRows | undefined;
function longerWorld(): WorldRows {
  longer ??= simulateCity({ ...CITY, steps: LONGER_STEPS });
  return longer;
}

// ------------------------------------------------------------------ lookups

const memberById = new Map(MEMBERS.map((member) => [member.id, member]));
const questionById = new Map(WORLD.questions.map((question) => [question.id, question]));
const answerById = new Map(WORLD.answers.map((answer) => [answer.id, answer]));
const introductionByAnswer = new Map(WORLD.introductions.map((introduction) => [introduction.answerId, introduction]));
const introductionById = new Map(WORLD.introductions.map((introduction) => [introduction.id, introduction]));

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const list = groups.get(key(row)) ?? [];
    list.push(row);
    groups.set(key(row), list);
  }
  return groups;
}

const answersByQuestion = groupBy(WORLD.answers, (answer) => answer.questionId);
const answersByAnswerer = groupBy(WORLD.answers, (answer) => answer.answererId);
const questionsByAsker = groupBy(WORLD.questions, (question) => question.askerId);
const introductionsByAnswerer = groupBy(WORLD.introductions, (introduction) => introduction.answererId);
const messagesByIntroduction = groupBy(WORLD.messages, (message) => message.introductionId);
const ordersByIntroduction = groupBy(WORLD.orders, (order) => order.introductionId ?? "");

function member(id: string): WorldMember {
  const found = memberById.get(id);
  if (!found) throw new Error(`No member ${id}`);
  return found;
}

function question(id: string): QuestionRow {
  const found = questionById.get(id);
  if (!found) throw new Error(`No question ${id}`);
  return found;
}

function answersTo(questionId: string): AnswerRow[] {
  return answersByQuestion.get(questionId) ?? [];
}

/** Messages after her opening line, in the order they were written. */
function messagesAfterYes(introduction: IntroductionRow): MessageRow[] {
  return (messagesByIntroduction.get(introduction.id) ?? []).slice(1);
}

function factsAt(person: WorldMember, at: Date): PersonFacts {
  return { ...person, age: ageFrom(person.birthYear, at) };
}

function bankEntryFor(answer: AnswerRow): BankAnswer | undefined {
  const cardId = question(answer.questionId).cardId ?? "";
  return Object.values(ANSWER_BANK[cardId] ?? {}).find((entry) => entry.text === answer.text);
}

const t = (date: Date | null | undefined): number => {
  if (!date) throw new Error("Expected a date");
  return date.getTime();
};

/** Collects every offending row so that a failure names all of them at once. */
function expectNone(offenders: string[]): void {
  expect(offenders, offenders.slice(0, 10).join("\n")).toEqual([]);
}

function share(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole;
}

// ======================================================================

describe("the shape of the rows", () => {
  it("fills in every column of every row, with no value left to a database default", () => {
    const offenders: string[] = [];
    for (const [table, rows] of Object.entries(WORLD) as [keyof WorldRows, Record<string, unknown>[]][]) {
      for (const row of rows) {
        for (const [column, value] of Object.entries(row)) {
          if (value === undefined) offenders.push(`${table} ${JSON.stringify(row).slice(0, 80)}: ${column} is undefined`);
        }
        if ("id" in row && (table === "messages" || table === "profileViews")) offenders.push(`${table} row carries an id`);
      }
    }
    expectNone(offenders);
  });

  it("gives every question, answer, introduction and order a unique uuid in the version 4 layout", () => {
    const shape = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const ids = [...WORLD.questions, ...WORLD.answers, ...WORLD.introductions, ...WORLD.orders].map((row) => row.id);
    expectNone(ids.filter((id) => !shape.test(id)).map((id) => `badly shaped id ${id}`));
    expect(new Set(ids).size).toBe(ids.length);
    const random = createRandom(1);
    expect(Array.from({ length: 500 }, () => uuidFrom(random)).every((id) => shape.test(id))).toBe(true);
  });

  it("maps a generated member with every hide flag off", () => {
    const [generated] = generateCity({ city: "bengaluru", askers: 1, answerers: 0, waiting: 0, seed: 3, year: 2026 });
    const mapped = toWorldMember(generated, "id-1", EPOCH);
    expect(mapped).toMatchObject({
      id: "id-1",
      role: "asker",
      admitted: true,
      birthYear: generated.birthYear,
      hideFromCollege: false,
      hideFromEmployer: false,
      hideFromHomeState: false,
    });
    expect(mapped.joinedAt).toEqual(EPOCH);
  });
});

describe("the two properties the demo clock relies on", () => {
  it("is repeatable: the same input gives deeply equal rows", () => {
    expect(simulateCity(CITY)).toEqual(WORLD);
  });

  /**
   * For each column that may change after its row was first written, the
   * column holding the moment of that change. That moment must fall after
   * step N, and must not yet have been set at step N.
   */
  const changedWhen: Record<"questions" | "answers" | "introductions" | "orders", Record<string, (after: never) => string>> = {
    questions: { status: () => "closedAt", closedAt: () => "closedAt" },
    answers: {
      readAt: () => "readAt",
      decision: () => "decidedAt",
      decidedAt: () => "decidedAt",
      tags: () => "decidedAt",
      followupText: () => "followupAskedAt",
      followupAskedAt: () => "followupAskedAt",
      followupReply: () => "followupRepliedAt",
      followupRepliedAt: () => "followupRepliedAt",
      slotReturnedAt: () => "slotReturnedAt",
    },
    introductions: {
      status: (after: IntroductionRow) => (after.status === "open" ? "respondedAt" : "endedAt"),
      respondedAt: () => "respondedAt",
      feeBasis: () => "respondedAt",
      endedAt: () => "endedAt",
      endedBy: () => "endedAt",
      endReason: () => "endedAt",
      metAskerAt: () => "metAskerAt",
      metAnswererAt: () => "metAnswererAt",
    },
    orders: { status: () => "refundedAt", refundedAt: () => "refundedAt", refundReason: () => "refundedAt" },
  };

  /** Everything wrong with the rows after N steps, read as the beginning of the rows after STEPS steps. */
  function prefixOffenders(N: number): string[] {
    const endOfN = endOfStep(EPOCH, N).getTime();
    const early = simulateCity({ ...CITY, steps: N });
    const offenders: string[] = [];
    for (const table of ["questions", "answers", "introductions", "orders"] as const) {
      const full = new Map<string, Record<string, unknown>>(WORLD[table].map((row) => [row.id, row]));
      for (const before of early[table] as unknown as Record<string, unknown>[]) {
        const after = full.get(before.id as string);
        if (!after) {
          offenders.push(`${table} ${String(before.id)} is missing after ${STEPS} steps`);
          continue;
        }
        for (const column of Object.keys(after)) {
          if (JSON.stringify(before[column]) === JSON.stringify(after[column])) continue;
          const proof = (changedWhen[table][column] as ((row: unknown) => string) | undefined)?.(after);
          const changedAt = proof === undefined ? null : after[proof];
          const happenedLater = changedAt instanceof Date && changedAt.getTime() > endOfN && before[proof ?? ""] === null;
          if (!happenedLater) offenders.push(`${table} ${String(before.id)}: ${column} changed although nothing happened after step ${N}`);
        }
      }
    }
    const upToN = <T extends { createdAt?: Date; at?: Date }>(rows: T[]) => rows.filter((row) => t(row.createdAt ?? row.at) <= endOfN);
    if (JSON.stringify(early.messages) !== JSON.stringify(upToN(WORLD.messages))) offenders.push(`messages differ up to step ${N}`);
    if (JSON.stringify(early.profileViews) !== JSON.stringify(upToN(WORLD.profileViews))) {
      offenders.push(`profile views differ up to step ${N}`);
    }
    return offenders;
  }

  it("is prefix-stable: forty steps are the first forty of fifty-six, changed only by what happened later", () => {
    expectNone(prefixOffenders(40));
  });

  it("is prefix-stable after any number of steps, which is what lets the clock move one evening at a time", () => {
    expectNone([1, 2, 13, 27, 55].flatMap((N) => prefixOffenders(N)));
  });
});

describe("the product's rules, over every row", () => {
  it("questions are asked by askers after joining, from the card library, with the default filters", () => {
    const offenders: string[] = [];
    for (const row of WORLD.questions) {
      const asker = member(row.askerId);
      const card = findCard(row.cardId);
      const expected = defaultAgeRange(ageFrom(asker.birthYear, row.openedAt));
      const problems = [
        asker.role !== "asker" && "not asked by an asker",
        t(row.openedAt) < t(asker.joinedAt) && "asked before she joined",
        row.city !== asker.city && "not in her city",
        (!card || card.text !== row.text) && "not from the card library",
        (row.minAge !== expected.minAge || row.maxAge !== expected.maxAge) && "not the default age range",
        row.intents.length > 0 && "intents chosen",
        (row.requireSharedLanguage || row.requireSameHomeState) && "a requirement chosen",
        (row.status === "open") !== (row.closedAt === null) && "status and closedAt disagree",
      ].filter(Boolean);
      if (problems.length > 0) offenders.push(`question ${row.id}: ${problems.join(", ")}`);
    }
    expectNone(offenders);

    const showing = share(WORLD.questions.filter((row) => row.showLanguagesInStub).length, WORLD.questions.length);
    expect(showing).toBeGreaterThan(0.2);
    expect(showing).toBeLessThan(0.5);
  });

  it("an asker holds one open question at a time and asks again only once the last is settled", () => {
    const offenders: string[] = [];
    for (const [askerId, asked] of questionsByAsker) {
      const inOrder = [...asked].sort((a, b) => t(a.openedAt) - t(b.openedAt));
      inOrder.forEach((previous, index) => {
        const next = inOrder[index + 1];
        if (!next) {
          if (previous.status !== "open") offenders.push(`asker ${askerId}: her latest question ${previous.id} is not open`);
          return;
        }
        const at = t(next.openedAt);
        if (previous.status !== "closed" || t(previous.closedAt) !== at) {
          offenders.push(`question ${previous.id} was not closed when ${next.id} opened`);
        }
        if (at - t(previous.openedAt) < NOBODY_ASKS_AGAIN_WITHIN_DAYS * DAY) {
          offenders.push(`asker ${askerId} asked twice within ${NOBODY_ASKS_AGAIN_WITHIN_DAYS} days`);
        }
        if (t(previous.openedAt) + QUESTION_OPEN_DAYS * DAY > at && answersTo(previous.id).length < ANSWERS_PER_QUESTION) {
          offenders.push(`question ${previous.id} was still taking answers when ${next.id} opened`);
        }
        for (const answer of answersTo(previous.id)) {
          const settledAt = answer.decidedAt ?? answer.slotReturnedAt;
          if (!settledAt || t(settledAt) > at) offenders.push(`answer ${answer.id} was unsettled when ${next.id} opened`);
        }
      });
    }
    expectNone(offenders);
  });

  it("shares the asking out: nearly every asker asks within four weeks", () => {
    const askers = MEMBERS.filter((one) => one.role === "asker");
    expect(questionsByAsker.size).toBeGreaterThanOrEqual(Math.floor(askers.length * 0.9));
  });

  it("keeps a steady pace: one or two questions a step, and 19 to 23 in every seven days", () => {
    const opened = WORLD.questions.map((row) => t(row.openedAt));
    const offenders: string[] = [];
    for (let step = 1; step <= STEPS; step += 1) {
      const start = endOfStep(EPOCH, step - 1).getTime();
      const inStep = opened.filter((at) => at > start && at <= start + DEMO_STEP_HOURS * HOUR).length;
      if (inStep < 1 || inStep > 2) offenders.push(`step ${step} opened ${inStep} questions`);
    }
    for (let start = EPOCH.getTime(); start + 7 * DAY <= END; start += HOUR) {
      const inWeek = opened.filter((at) => at > start && at <= start + 7 * DAY).length;
      if (inWeek < 19 || inWeek > 23) offenders.push(`the week from ${new Date(start).toISOString()} holds ${inWeek}`);
    }
    expectNone(offenders);
  });

  it("answers come only from admitted answerers who may answer that question at that moment", () => {
    const offenders: string[] = [];
    for (const row of WORLD.answers) {
      const writer = member(row.answererId);
      const asked = question(row.questionId);
      const asker = member(asked.askerId);
      const at = t(row.createdAt);
      const earlierOnQuestion = answersTo(row.questionId).filter((other) => t(other.createdAt) < at).length;
      const earlierByHim = (answersByAnswerer.get(row.answererId) ?? []).filter(
        (other) => other.id !== row.id && t(other.createdAt) <= at && t(other.createdAt) > at - WEEK_DAYS * DAY,
      );
      const awaiting = (introductionsByAnswerer.get(row.answererId) ?? []).filter((introduction) => {
        const resolvedAt = introduction.respondedAt ?? introduction.endedAt;
        return t(introduction.createdAt) <= at && (resolvedAt === null || t(resolvedAt) > at);
      });
      const lockedOut = (introductionsByAnswerer.get(row.answererId) ?? []).filter(
        (introduction) =>
          introduction.status === "lapsed" &&
          t(introduction.endedAt) <= at &&
          at < t(introduction.endedAt) + NO_RESPONSE_LOCKOUT_DAYS * DAY,
      );
      const filters = {
        minAge: asked.minAge,
        maxAge: asked.maxAge,
        intents: asked.intents,
        requireSharedLanguage: asked.requireSharedLanguage,
        requireSameHomeState: asked.requireSameHomeState,
      };
      const problems = [
        writer.role !== "answerer" && "not an answerer",
        !writer.admitted && "waiting for a place",
        at < t(writer.joinedAt) && "before he joined",
        !isEligible(factsAt(writer, row.createdAt), factsAt(asker, row.createdAt), filters) && "not eligible",
        at < t(asked.openedAt) && "before the question opened",
        at >= t(asked.openedAt) + QUESTION_OPEN_DAYS * DAY && "after the question stopped taking answers",
        asked.closedAt !== null && at >= t(asked.closedAt) && "after the question closed",
        earlierOnQuestion >= ANSWERS_PER_QUESTION && "on a full question",
        earlierByHim.length > 0 && "a second answer in one week",
        awaiting.length > 0 && "while an introduction waited for his response",
        lockedOut.length > 0 && "during the lockout after a lapse",
      ].filter(Boolean);
      if (problems.length > 0) offenders.push(`answer ${row.id}: ${problems.join(", ")}`);
    }
    const pairs = WORLD.answers.map((row) => `${row.questionId}/${row.answererId}`);
    expect(new Set(pairs).size, "someone answered the same question twice").toBe(pairs.length);
    expectNone(offenders);
  });

  it("a background question keeps a place free until its last step, and may fill only in that step", () => {
    const offenders: string[] = [];
    for (const [questionId, list] of answersByQuestion) {
      const lastStep = t(question(questionId).openedAt) + QUESTION_OPEN_DAYS * DAY - DEMO_STEP_HOURS * HOUR;
      const before = list.filter((row) => t(row.createdAt) <= lastStep).length;
      if (before > ANSWERS_PER_QUESTION - 1) offenders.push(`question ${questionId} held ${before} answers before its last step`);
      if (list.length > ANSWERS_PER_QUESTION) offenders.push(`question ${questionId} holds ${list.length} answers`);
    }
    expectNone(offenders);
    // Some do fill, in that last step.
    expect([...answersByQuestion.values()].some((list) => list.length === ANSWERS_PER_QUESTION)).toBe(true);
  });

  it("every answer is one of the twelve written for its card, with that entry's pasted flag", () => {
    const offenders: string[] = [];
    for (const row of WORLD.answers) {
      const entry = bankEntryFor(row);
      if (!entry) offenders.push(`answer ${row.id}: not from the bank for its card`);
      else if (row.pasted !== (entry.pasted === true)) offenders.push(`answer ${row.id}: pasted flag differs from the bank`);
    }
    for (const list of answersByQuestion.values()) {
      if (new Set(list.map((row) => row.text)).size !== list.length) offenders.push(`question ${list[0].questionId} repeats an answer`);
    }
    expectNone(offenders);
  });

  it("she decides on most answers, and the rest go back to their writers on time", () => {
    const offenders: string[] = [];
    for (const row of WORLD.answers) {
      const age = END - t(row.createdAt);
      const problems = [
        row.decision !== null && !DECISIONS.includes(row.decision) && "an unknown decision",
        (row.decision === null) !== (row.decidedAt === null) && "decision and decidedAt disagree",
        row.decidedAt !== null && t(row.readAt) !== t(row.decidedAt) && "readAt differs from decidedAt",
        row.decidedAt !== null && t(row.decidedAt) < t(row.createdAt) && "decided before it was written",
        row.slotReturnedAt !== null && row.decision !== null && "returned although decided",
        row.slotReturnedAt !== null && t(row.slotReturnedAt) !== t(row.createdAt) + UNREAD_RETURN_DAYS * DAY && "returned at the wrong moment",
        row.decision === null && age >= UNREAD_RETURN_DAYS * DAY && row.slotReturnedAt === null && "left hanging",
        row.decision === null && row.readAt !== null && "read without a decision",
        row.decision === null && row.tags.length > 0 && "tagged without a decision",
        row.tags.some((tag) => !ANSWER_TAGS.includes(tag)) && "an unknown tag",
      ].filter(Boolean);
      if (problems.length > 0) offenders.push(`answer ${row.id}: ${problems.join(", ")}`);
    }
    for (const [questionId, list] of answersByQuestion) {
      const introduced = list.filter((row) => row.decision === "introduce").length;
      if (introduced > MAX_INTRODUCTIONS_PER_QUESTION) offenders.push(`question ${questionId} has ${introduced} introductions`);
    }
    expectNone(offenders);

    const decided = WORLD.answers.filter((row) => row.decision !== null);
    const notIntroduced = decided.filter((row) => row.decision !== "introduce");
    const kept = share(notIntroduced.filter((row) => row.decision === "keep").length, notIntroduced.length);
    expect(kept).toBeGreaterThan(0.1);
    expect(kept).toBeLessThan(0.3);
    const tagged = decided.filter((row) => row.tags.length > 0);
    expect(share(tagged.length, decided.length)).toBeGreaterThan(0.4);
    expect(share(tagged.length, decided.length)).toBeLessThan(0.7);
    const asWritten = tagged.filter((row) => row.tags[0] === bankEntryFor(row)?.quality).length;
    expect(share(asWritten, tagged.length)).toBeGreaterThan(0.6);

    // Questions old enough for every answer to have been read: about 65% lead to an introduction, about 20% to two.
    const settled = WORLD.questions.filter((row) => t(row.openedAt) <= END - 12 * DAY);
    const leadingTo = (count: number) =>
      share(settled.filter((row) => answersTo(row.id).filter((one) => one.decision === "introduce").length >= count).length, settled.length);
    expect(leadingTo(1)).toBeGreaterThan(0.5);
    expect(leadingTo(1)).toBeLessThan(0.8);
    expect(leadingTo(2)).toBeGreaterThan(0.1);
    expect(leadingTo(2)).toBeLessThan(0.32);
  });

  it("follow-ups come only on kept answers, and his replies come in time with the bank's next line", () => {
    const offenders: string[] = [];
    for (const row of WORLD.answers) {
      const problems = [
        row.followupText !== null && row.decision !== "keep" && "a follow-up on an answer not kept",
        row.followupText !== null && !FOLLOWUP_PRESETS.includes(row.followupText) && "a follow-up not from the presets",
        (row.followupText === null) !== (row.followupAskedAt === null) && "follow-up text and time disagree",
        row.followupAskedAt !== null && t(row.followupAskedAt) <= t(row.decidedAt) && "asked before it was kept",
        row.followupAskedAt !== null && t(row.followupAskedAt) >= t(row.decidedAt) + KEEP_DAYS * DAY && "asked after the keep ran out",
        row.followupReply !== null && row.followupAskedAt === null && "a reply with no follow-up",
        (row.followupReply === null) !== (row.followupRepliedAt === null) && "reply text and time disagree",
        row.followupRepliedAt !== null && t(row.followupRepliedAt) <= t(row.followupAskedAt) && "replied before being asked",
        row.followupRepliedAt !== null &&
          t(row.followupRepliedAt) > t(row.followupAskedAt) + FOLLOWUP_REPLY_HOURS * HOUR &&
          "replied too late",
        row.followupReply !== null && row.followupReply !== bankEntryFor(row)?.more && "a reply not from the bank",
      ].filter(Boolean);
      if (problems.length > 0) offenders.push(`answer ${row.id}: ${problems.join(", ")}`);
    }
    expectNone(offenders);

    const kept = WORLD.answers.filter((row) => row.decision === "keep" && t(row.decidedAt) <= END - 2 * DAY);
    const followedUp = kept.filter((row) => row.followupText !== null);
    expect(share(followedUp.length, kept.length)).toBeGreaterThan(0.2);
    expect(share(followedUp.length, kept.length)).toBeLessThan(0.6);
    const repliedTo = followedUp.filter((row) => row.followupReply !== null);
    expect(share(repliedTo.length, followedUp.length)).toBeGreaterThan(0.45);
    expect(share(repliedTo.length, followedUp.length)).toBeLessThan(0.9);
  });

  it("she opens his profile when she decides, and always just before introducing herself", () => {
    const offenders: string[] = [];
    for (const view of WORLD.profileViews) {
      const decidedSoonAfter = (answersByAnswerer.get(view.subjectId) ?? []).some(
        (answer) =>
          question(answer.questionId).askerId === view.viewerId &&
          answer.decidedAt !== null &&
          t(answer.decidedAt) >= t(view.at) &&
          t(answer.decidedAt) <= t(view.at) + READING_MINUTES * MINUTE,
      );
      if (!decidedSoonAfter) offenders.push(`profile view of ${view.subjectId} at ${view.at.toISOString()} led to no decision`);
    }
    const views = groupBy(WORLD.profileViews, (view) => `${view.viewerId}/${view.subjectId}`);
    for (const introduction of WORLD.introductions) {
      const before = (views.get(`${introduction.askerId}/${introduction.answererId}`) ?? []).some(
        (view) =>
          t(view.at) <= t(introduction.createdAt) && t(view.at) >= t(introduction.createdAt) - READING_MINUTES * MINUTE,
      );
      if (!before) offenders.push(`introduction ${introduction.id}: she did not open his profile first`);
    }
    expectNone(offenders);

    const decided = WORLD.answers.filter((row) => row.decision !== null).length;
    expect(share(WORLD.profileViews.length, decided)).toBeGreaterThan(0.4);
    expect(share(WORLD.profileViews.length, decided)).toBeLessThan(0.7);
  });

  it("every introduce decision leads to one introduction, made at that decision, with a short clean opening line", () => {
    const offenders: string[] = [];
    for (const answer of WORLD.answers) {
      if ((answer.decision === "introduce") !== introductionByAnswer.has(answer.id)) {
        offenders.push(`answer ${answer.id}: decision ${answer.decision} does not match its introductions`);
      }
    }
    for (const row of WORLD.introductions) {
      const answer = answerById.get(row.answerId);
      const problems = [
        !answer && "no such answer",
        answer && t(row.createdAt) !== t(answer.decidedAt) && "not made at the answer's decision",
        answer && row.questionId !== answer.questionId && "the wrong question",
        answer && row.answererId !== answer.answererId && "the wrong answerer",
        row.askerId !== question(row.questionId).askerId && "the wrong asker",
        !INTRODUCTION_STATUSES.includes(row.status) && "an unknown status",
        (row.openingLine.trim().length === 0 || row.openingLine.length > OPENING_LINE_MAX_CHARS) && "a bad opening line",
        findContactDetails(row.openingLine).length > 0 && "contact details in the opening line",
      ].filter(Boolean);
      if (problems.length > 0) offenders.push(`introduction ${row.id}: ${problems.join(", ")}`);
    }
    expectNone(offenders);
  });

  it("he says yes or steps back inside the window; otherwise she withdraws or it lapses", () => {
    const offenders: string[] = [];
    for (const row of WORLD.introductions) {
      const created = t(row.createdAt);
      const windowEnds = created + RESPONSE_WINDOW_HOURS * HOUR;
      const inWindow = (date: Date | null) => date !== null && t(date) > created && t(date) <= windowEnds;
      const saidYes = row.feeBasis !== null;
      let problem: string | false = false;
      switch (row.status) {
        case "offered":
          problem = (windowEnds <= END || row.respondedAt !== null || row.endedAt !== null || saidYes) && "still offered after its window";
          break;
        case "open":
          problem = (!inWindow(row.respondedAt) || !saidYes || row.endedAt !== null) && "opened wrongly";
          break;
        case "declined":
          problem =
            (!inWindow(row.respondedAt) || t(row.endedAt) !== t(row.respondedAt) || row.endedBy !== row.answererId || saidYes) &&
            "stepped back wrongly";
          break;
        case "lapsed":
          problem =
            (row.respondedAt !== null || t(row.endedAt) !== windowEnds || row.endedBy !== null || saidYes) && "lapsed wrongly";
          break;
        case "withdrawn":
          problem =
            (row.endedBy !== row.askerId ||
              (row.respondedAt === null ? !inWindow(row.endedAt) || saidYes : !saidYes || t(row.endedAt) <= t(row.respondedAt))) &&
            "withdrawn wrongly";
          break;
        case "closed":
          problem =
            (!inWindow(row.respondedAt) ||
              !saidYes ||
              t(row.endedAt) < t(row.respondedAt) + CLOSED_NO_SOONER_THAN_DAYS * DAY ||
              (row.endedBy !== row.askerId && row.endedBy !== row.answererId)) &&
            "closed wrongly";
          break;
      }
      if (problem) offenders.push(`introduction ${row.id}: ${problem}`);
    }
    expectNone(offenders);

    const answered = WORLD.introductions.filter((row) => row.status !== "offered");
    const yes = share(answered.filter((row) => row.feeBasis !== null).length, answered.length);
    expect(yes).toBeGreaterThan(0.6);
    expect(yes).toBeLessThan(0.85);
    const lapsed = share(answered.filter((row) => row.status === "lapsed").length, answered.length);
    expect(lapsed).toBeGreaterThan(0.02);
    expect(lapsed).toBeLessThan(0.2);
  });

  it("settles the fee at his yes as the server does: his first is free, then a waiver or one paid order", () => {
    const offenders: string[] = [];
    for (const [answererId, list] of introductionsByAnswerer) {
      const accepted = list.filter((row) => row.feeBasis !== null).sort((a, b) => t(a.respondedAt) - t(b.respondedAt));
      accepted.forEach((row, index) => {
        const orders = ordersByIntroduction.get(row.id) ?? [];
        if (index === 0 && FIRST_INTRODUCTION_FREE) {
          if (row.feeBasis !== "first_free" || orders.length > 0) offenders.push(`introduction ${row.id}: his first was not free`);
          return;
        }
        if (row.feeBasis === "first_free") offenders.push(`introduction ${row.id}: a second free first introduction`);
        if (row.feeBasis === "waiver") {
          const yearBefore = accepted.filter(
            (other) =>
              other.feeBasis === "waiver" &&
              other !== row &&
              t(other.respondedAt) < t(row.respondedAt) &&
              t(other.respondedAt) > t(row.respondedAt) - WAIVER_YEAR_DAYS * DAY,
          );
          if (yearBefore.length >= WAIVERS_PER_YEAR || orders.length > 0) offenders.push(`introduction ${row.id}: a waiver he did not have`);
        }
        if (row.feeBasis === "paid") {
          const [order] = orders;
          if (
            orders.length !== 1 ||
            order.userId !== answererId ||
            order.amountInr !== INTRODUCTION_FEE_INR ||
            order.method !== "test" ||
            t(order.createdAt) !== t(row.respondedAt)
          ) {
            offenders.push(`introduction ${row.id}: not exactly one proper order`);
          }
        }
      });
    }
    for (const order of WORLD.orders) {
      const introduction = introductionById.get(order.introductionId ?? "");
      if (!introduction || introduction.feeBasis !== "paid") offenders.push(`order ${order.id}: for an introduction that was not paid`);
    }
    expectNone(offenders);
  });

  it("conversations happen only while open: her opening line, then he writes first and they take turns", () => {
    const offenders: string[] = [];
    for (const row of WORLD.introductions) {
      const all = messagesByIntroduction.get(row.id) ?? [];
      const [opening, ...after] = all;
      if (!opening || opening.senderId !== row.askerId || opening.body !== row.openingLine || t(opening.createdAt) !== t(row.createdAt)) {
        offenders.push(`introduction ${row.id}: her opening line is not its first message`);
      }
      if (row.feeBasis === null && after.length > 0) offenders.push(`introduction ${row.id}: messages without a yes`);
      after.forEach((message, index) => {
        const previous = index === 0 ? opening : after[index - 1];
        const expectedSender = index % 2 === 0 ? row.answererId : row.askerId;
        const problems = [
          row.respondedAt === null || t(message.createdAt) <= t(row.respondedAt) ? "not after his yes" : false,
          previous && t(message.createdAt) <= t(previous.createdAt) && "not after the message before",
          row.endedAt !== null && t(message.createdAt) > t(row.endedAt) && "after the conversation ended",
          message.senderId !== expectedSender && "out of turn",
          (message.body.length === 0 || message.body.length > MESSAGE_MAX_CHARS) && "a bad length",
          findContactDetails(message.body).length > 0 && "contact details",
        ].filter(Boolean);
        if (problems.length > 0) offenders.push(`introduction ${row.id}, message ${index + 1}: ${problems.join(", ")}`);
      });
      const hers = after.find((message) => message.senderId === row.askerId);
      if (hers && t(hers.createdAt) > t(row.respondedAt) + SHE_REPLIES_WITHIN_DAYS * DAY) {
        offenders.push(`introduction ${row.id}: her first reply came late`);
      }
      if (after.length > MOST_MESSAGES) offenders.push(`introduction ${row.id}: ${after.length} messages`);
    }
    expectNone(offenders);

    // Conversations old enough for her to have replied, if she was going to.
    const opened = WORLD.introductions.filter(
      (row) => row.feeBasis !== null && t(row.respondedAt) <= END - 3 * DAY && (row.endedAt === null || t(row.endedAt) > t(row.respondedAt) + 2 * DAY),
    );
    const replied = opened.filter((row) => messagesAfterYes(row).some((message) => message.senderId === row.askerId));
    expect(share(replied.length, opened.length)).toBeGreaterThan(0.75);
    expect(share(replied.length, opened.length)).toBeLessThan(0.97);
  });

  /**
   * Every order of a run checked against the refund rules: when it was
   * refunded, and with the words the server would have used.
   */
  function refundOffenders(world: WorldRows, end: number): string[] {
    const introductions = new Map(world.introductions.map((introduction) => [introduction.id, introduction]));
    const conversations = groupBy(world.messages, (message) => message.introductionId);
    // Her opening line is the first message; what she writes after his yes follows it.
    const herWordsAfterYes = (introduction: IntroductionRow) =>
      (conversations.get(introduction.id) ?? []).slice(1).filter((message) => message.senderId === introduction.askerId);
    const offenders: string[] = [];
    for (const order of world.orders) {
      const introduction = introductions.get(order.introductionId ?? "");
      if (!introduction) continue;
      const yes = t(introduction.respondedAt);
      const silentUntil = yes + REFUND_IF_SILENT_DAYS * DAY;
      const sheReplied = herWordsAfterYes(introduction).some((message) => t(message.createdAt) <= silentUntil);
      const stillOpenThen = introduction.endedAt === null || t(introduction.endedAt) > silentUntil;
      // Ending it herself, by withdrawing or closing, is not a reply.
      const endedByHer =
        (introduction.status === "withdrawn" || introduction.status === "closed") &&
        introduction.endedBy === introduction.askerId;
      const withdrawnSoon =
        introduction.status === "withdrawn" && t(introduction.endedAt) - yes <= REFUND_IF_WITHDRAWN_HOURS * HOUR;
      const owedForSilence = !sheReplied && (stillOpenThen || endedByHer) && silentUntil <= end;

      if (withdrawnSoon) {
        // The reason refundWhenAskerEnds gives: no word from her since his yes comes before the hours.
        const reason =
          herWordsAfterYes(introduction).length > 0 ? REFUND_REASONS.endedSoon : REFUND_REASONS.endedWithoutReply;
        if (order.status !== "refunded" || t(order.refundedAt) !== t(introduction.endedAt) || order.refundReason !== reason) {
          offenders.push(`order ${order.id}: not refunded at her early withdrawal, in the server's words`);
        }
      } else if (owedForSilence) {
        // The reason settleRefunds gives: the silence while it is open, an ending without a reply once she has ended it.
        const reason = stillOpenThen ? REFUND_REASONS.silentForDays : REFUND_REASONS.endedWithoutReply;
        if (order.status !== "refunded" || t(order.refundedAt) !== silentUntil || order.refundReason !== reason) {
          offenders.push(`order ${order.id}: not refunded after her silence, in the server's words`);
        }
      } else if (order.status !== "paid" || order.refundedAt !== null || order.refundReason !== null) {
        offenders.push(`order ${order.id}: refunded without a reason to be`);
      }
      if (order.refundedAt !== null && t(order.refundedAt) <= t(order.createdAt)) offenders.push(`order ${order.id}: refunded before it was paid`);
    }
    return offenders;
  }

  it("a paid fee goes back when she never replies, even if she ended it herself, or when she withdraws within a day of his yes", () => {
    expectNone([...refundOffenders(WORLD, END), ...refundOffenders(longerWorld(), endOfStep(EPOCH, LONGER_STEPS).getTime())]);
  });

  it("gives every refund one of the server's own reasons, which never say how the introduction ended", () => {
    const serverReasons: string[] = Object.values(REFUND_REASONS);
    const refunded = [...WORLD.orders, ...longerWorld().orders].filter((order) => order.status === "refunded");
    // The longer run has refunds of all three kinds the simulation makes, so the words of none of them, and the
    // choice between them, can change without a test above or below noticing.
    const given = new Set(refunded.map((order) => order.refundReason));
    for (const reason of [REFUND_REASONS.endedWithoutReply, REFUND_REASONS.endedSoon, REFUND_REASONS.silentForDays]) {
      expect(given.has(reason), `no refund in these words: ${reason}`).toBe(true);
    }
    expectNone(
      refunded
        .filter((order) => !serverReasons.includes(order.refundReason ?? ""))
        .map((order) => `order ${order.id}: "${order.refundReason}"`),
    );
  });

  it("only conversations long enough for the safety card, and four days old, say we met", () => {
    const offenders: string[] = [];
    for (const row of WORLD.introductions) {
      for (const metAt of [row.metAskerAt, row.metAnswererAt]) {
        if (metAt === null) continue;
        const sinceYes = messagesAfterYes(row).filter((message) => t(message.createdAt) <= t(metAt)).length;
        const problems = [
          row.status !== "open" && row.status !== "closed" && "not a conversation that happened",
          row.respondedAt === null || t(metAt) < t(row.respondedAt) + MET_NO_SOONER_THAN_DAYS * DAY ? "too soon" : false,
          sinceYes < SAFETY_CARD_AFTER_MESSAGES && "too few messages",
        ].filter(Boolean);
        if (problems.length > 0) offenders.push(`introduction ${row.id}: ${problems.join(", ")}`);
      }
    }
    expectNone(offenders);
  });

  it("everything happens in order in time", () => {
    const offenders: string[] = [];
    for (const row of WORLD.answers) {
      const opened = t(question(row.questionId).openedAt);
      if (t(row.createdAt) < opened) offenders.push(`answer ${row.id}: written before its question`);
      if (row.readAt && t(row.readAt) < t(row.createdAt)) offenders.push(`answer ${row.id}: read before it was written`);
      if (row.readAt && row.decidedAt && t(row.decidedAt) < t(row.readAt)) offenders.push(`answer ${row.id}: decided before it was read`);
    }
    for (const row of WORLD.questions) {
      if (row.closedAt && t(row.closedAt) < t(row.openedAt)) offenders.push(`question ${row.id}: closed before it opened`);
    }
    for (const row of WORLD.introductions) {
      if (row.respondedAt && t(row.respondedAt) <= t(row.createdAt)) offenders.push(`introduction ${row.id}: answered before it was made`);
      if (row.endedAt && t(row.endedAt) <= t(row.createdAt)) offenders.push(`introduction ${row.id}: ended before it was made`);
    }
    for (const row of WORLD.orders) {
      if (row.refundedAt && t(row.refundedAt) <= t(row.createdAt)) offenders.push(`order ${row.id}: refunded before it was paid`);
    }
    expectNone(offenders);
  });

  it("a waiting answerer never answers, and nobody acts before joining", () => {
    const offenders: string[] = [];
    const acts: [string, Date, string][] = [
      ...WORLD.questions.map((row): [string, Date, string] => [row.askerId, row.openedAt, `question ${row.id}`]),
      ...WORLD.answers.map((row): [string, Date, string] => [row.answererId, row.createdAt, `answer ${row.id}`]),
      ...WORLD.introductions.map((row): [string, Date, string] => [row.askerId, row.createdAt, `introduction ${row.id}`]),
      ...WORLD.introductions
        .filter((row) => row.respondedAt !== null)
        .map((row): [string, Date, string] => [row.answererId, row.respondedAt as Date, `response ${row.id}`]),
      ...WORLD.messages.map((row): [string, Date, string] => [row.senderId, row.createdAt, `message in ${row.introductionId}`]),
      ...WORLD.profileViews.map((row): [string, Date, string] => [row.viewerId, row.at, `profile view by ${row.viewerId}`]),
    ];
    for (const [who, at, what] of acts) {
      if (t(at) < t(member(who).joinedAt)) offenders.push(`${what}: before ${who} joined`);
    }
    for (const row of WORLD.answers) {
      if (!member(row.answererId).admitted) offenders.push(`answer ${row.id}: written while waiting for a place`);
    }
    expectNone(offenders);
    expect(MEMBERS.some((one) => one.role === "answerer" && !one.admitted)).toBe(true);
  });

  it("dates nothing after the end of the last step", () => {
    const offenders: string[] = [];
    for (const [table, rows] of Object.entries(WORLD) as [string, Record<string, unknown>[]][]) {
      for (const row of rows) {
        for (const [column, value] of Object.entries(row)) {
          if (value instanceof Date && (value.getTime() > END || value.getTime() <= EPOCH.getTime())) {
            offenders.push(`${table} ${String(row.id ?? "")} ${column} = ${value.toISOString()}`);
          }
        }
      }
    }
    expectNone(offenders);
  });
});

describe("the totals the Board is counted from", () => {
  it("stay inside sensible ranges for the standard city", () => {
    expect(WORLD.questions.length).toBeGreaterThanOrEqual(70);
    expect(WORLD.questions.length).toBeLessThanOrEqual(100);

    const settled = WORLD.questions.filter((row) => t(row.openedAt) <= END - 3 * DAY);
    const perQuestion = share(
      settled.reduce((sum, row) => sum + answersTo(row.id).length, 0),
      settled.length,
    );
    expect(perQuestion).toBeGreaterThanOrEqual(5);
    expect(perQuestion).toBeLessThanOrEqual(7.5);

    const weekOld = WORLD.answers.filter((row) => t(row.createdAt) <= END - 7 * DAY);
    expect(share(weekOld.filter((row) => row.decision !== null).length, weekOld.length)).toBeGreaterThanOrEqual(0.8);

    const perAnswer = share(WORLD.introductions.length, WORLD.answers.length);
    expect(perAnswer).toBeGreaterThanOrEqual(0.1);
    expect(perAnswer).toBeLessThanOrEqual(0.3);

    const hoursToRead = WORLD.answers
      .filter((row) => row.readAt !== null)
      .map((row) => (t(row.readAt) - t(row.createdAt)) / HOUR)
      .sort((a, b) => a - b);
    const median = hoursToRead[Math.floor(hoursToRead.length / 2)];
    expect(median).toBeGreaterThanOrEqual(12);
    expect(median).toBeLessThanOrEqual(30);

    // A fee is due only from a man's second yes, so a city's first weeks charge few; over eight, some come back.
    const eightWeeks = simulateCity({ ...CITY, steps: 2 * STEPS });
    expect(eightWeeks.orders.filter((row) => row.status === "refunded").length).toBeGreaterThanOrEqual(1);
    expect(WORLD.introductions.filter((row) => row.metAskerAt !== null || row.metAnswererAt !== null).length).toBeGreaterThanOrEqual(1);
  });
});

describe("a city where some members join late", () => {
  const late = membersOf({ city: "bengaluru", askers: 12, answerers: 60, waiting: 6, seed: 11, year: 2026 }, (index, daysAgo) =>
    index % 3 === 0 ? new Date(EPOCH.getTime() + (index % 10) * DAY + 5 * HOUR) : new Date(EPOCH.getTime() - daysAgo * DAY),
  );
  const rows = simulateCity({ members: late, epoch: EPOCH, seed: 11, steps: 28 });
  const byId = new Map(late.map((one) => [one.id, one]));
  const joined = (id: string) => t(byId.get(id)?.joinedAt);

  it("lets nobody act before joining, and lets late joiners act once they have", () => {
    const offenders = [
      ...rows.questions.filter((row) => t(row.openedAt) < joined(row.askerId)).map((row) => `question ${row.id}`),
      ...rows.answers.filter((row) => t(row.createdAt) < joined(row.answererId)).map((row) => `answer ${row.id}`),
      ...rows.answers.filter((row) => !byId.get(row.answererId)?.admitted).map((row) => `answer ${row.id} while waiting`),
      ...rows.messages.filter((row) => t(row.createdAt) < joined(row.senderId)).map((row) => `message in ${row.introductionId}`),
    ];
    expectNone(offenders);
    const lateAnswerers = rows.answers.filter((row) => joined(row.answererId) > EPOCH.getTime());
    expect(lateAnswerers.length).toBeGreaterThan(0);
  });

  it("has an asker who joins while it runs ask before anyone asking again, within a week of joining", () => {
    const end = endOfStep(EPOCH, 28).getTime();
    const firstAsked = new Map<string, number>();
    for (const row of rows.questions) {
      const earlier = firstAsked.get(row.askerId);
      if (earlier === undefined || t(row.openedAt) < earlier) firstAsked.set(row.askerId, t(row.openedAt));
    }
    const newcomers = late.filter(
      (one) => one.role === "asker" && t(one.joinedAt) > EPOCH.getTime() && t(one.joinedAt) <= end - WEEK_DAYS * DAY,
    );
    expect(newcomers.length).toBeGreaterThan(0);
    const slow = newcomers.filter((one) => (firstAsked.get(one.id) ?? Infinity) > t(one.joinedAt) + WEEK_DAYS * DAY);
    expectNone(slow.map((one) => `asker ${one.id} did not ask within a week of joining`));
  });

  it("runs with a step length other than the demo clock's, and stays repeatable", () => {
    const sixHourly = { members: late, epoch: EPOCH, seed: 11, steps: 56, stepHours: 6 };
    const once = simulateCity(sixHourly);
    expect(simulateCity(sixHourly)).toEqual(once);
    const last = endOfStep(EPOCH, 56, 6).getTime();
    expect(once.answers.every((row) => t(row.createdAt) <= last)).toBe(true);
    expect(once.questions.length).toBeGreaterThan(0);
  });
});
