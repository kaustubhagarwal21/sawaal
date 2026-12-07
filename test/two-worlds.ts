import { eq } from "drizzle-orm";

import { myAnswerInIntroduction, myAnswerIntroducedBy } from "@/app/(app)/introductions/lookups";
import type { IntroductionStatus } from "@/config/options";
import { INTRODUCTION_FEE_INR, RESPONSE_WINDOW_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { members, messages, orders } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";
import { exportMyData } from "@/server/account";
import { myAnswers } from "@/server/answers";
import { listMessages } from "@/server/chat";
import { openQuestionsFor } from "@/server/eligibility";
import { listNotices } from "@/server/inbox";
import { getIntroductionFor, myIntroductions } from "@/server/introductions";
import { standingFromOffers, unsettledLockoutUntil } from "@/server/lapses";
import { answersLeftThisWeek, cityNumbers } from "@/server/places";
import { getProfileFor } from "@/server/profiles";
import { getReadout } from "@/server/readout";
import { blockThroughAnswerNamesHer } from "@/server/safety";
import { profileAccess, whoCanSeeMe } from "@/server/visibility";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "./factories";
import { createTestDb } from "./test-db";

/**
 * Two worlds that differ in one hidden fact: who asked a question that an
 * answerer wrote to.
 *
 * An answerer must never learn who asked a question until she introduces
 * herself through his answer to it. The strongest test of that rule builds
 * the same world twice, once where the question is hers and once where it is
 * a stranger's, lets him do whatever he can, and checks that everything he can
 * observe afterwards is the same in both.
 *
 * In both worlds Imran answered Meera's first question (q1) and she introduced
 * herself to him through that answer, so he knows her by name. He also
 * answered a second question (q2), whose asker he has not been told: Meera in
 * one world, Priya in the other. Priya exists in both worlds, and nothing else
 * differs.
 */

export const ASKERS_OF_Q2 = ["meera", "priya"] as const;
export type AskerOfQ2 = (typeof ASKERS_OF_Q2)[number];

export type WorldOptions = {
  /** Where Meera's introduction through his first answer stands. Default "open": he said yes and paid. */
  introduction?: IntroductionStatus;
  /** What the asker of q2 has done with his answer to it. Default: nothing yet. */
  answer2?: "undecided" | "kept" | "passed";
  /**
   * The asker of q2 introduced herself through his answer to it, and that
   * introduction ended before he replied: she withdrew it, or his time to
   * respond ran out. His screens then keep her nameless, so he has still not
   * been told who asked. Leave out `answer2`: his answer is then one she
   * chose to introduce herself through. Default: she never did.
   */
  introduction2?: "withdrawn" | "lapsed";
};

type Member = Awaited<ReturnType<typeof makeAsker>>;
type Question = Awaited<ReturnType<typeof makeQuestion>>;
type Answer = Awaited<ReturnType<typeof makeAnswer>>;
type Introduction = Awaited<ReturnType<typeof makeIntroduction>>;

export type World = {
  db: Db;
  askerOfQ2: AskerOfQ2;
  imran: Member;
  meera: Member;
  priya: Member;
  q1: Question;
  answer1: Answer;
  introduction: Introduction;
  q2: Question;
  answer2: Answer;
  /** The introduction through his answer to q2, in a world built with `introduction2`; otherwise null. */
  introduction2: Introduction | null;
  /**
   * Every id in the world under a name that is the same in both worlds, so
   * that what he sees in one can be compared with what he sees in the other.
   * A test that adds rows names them here (see `nameRow`).
   */
  labels: Map<string, string>;
};

// The world's history, counted back from NOW, the moment a test acts. Every
// row has its own time so that every list comes out in the same order in both
// worlds, whatever ids the database happened to give.
const Q1_OPENED = addDays(NOW, -10);
const ANSWER1_WRITTEN = addHours(Q1_OPENED, 3);
const Q1_CLOSED = addDays(NOW, -4);
/** Recent enough for an offer to be still waiting for him at NOW. */
const INTRODUCED = addDays(NOW, -2);
const HE_SAID_YES = addHours(INTRODUCED, 5);
const INTRODUCTION_ENDED = addDays(NOW, -1);
const Q2_OPENED = addDays(NOW, -1);
const ANSWER2_DECIDED = addHours(NOW, -6);
// An offer through his answer to q2 can have lapsed by NOW only if q2 is
// older than his time to respond, so in that world q2 opens earlier: just
// after q1 closed, as her next question would.
const Q2_OPENED_IN_TIME_TO_LAPSE = addHours(Q1_CLOSED, 1);

/** Joined well before any of this, the same in both worlds. */
const JOINED = addDays(NOW, -60);

/** How Meera's introduction ended, for each way it can stand, as the server would have written it. */
function introductionRow(status: IntroductionStatus, imranId: string, meeraId: string) {
  const saidYes = { respondedAt: HE_SAID_YES, feeBasis: "paid" as const };
  switch (status) {
    case "offered":
      return { status, createdAt: INTRODUCED };
    case "open":
      return { status, createdAt: INTRODUCED, ...saidYes };
    case "declined":
      return { status, createdAt: INTRODUCED, respondedAt: HE_SAID_YES, endedAt: HE_SAID_YES, endedBy: imranId };
    case "lapsed": {
      // An offer has to be older than the time he had to respond before it can lapse.
      const offered = addDays(NOW, -5);
      return { status, createdAt: offered, endedAt: addHours(offered, RESPONSE_WINDOW_HOURS) };
    }
    case "withdrawn":
      return { status, createdAt: INTRODUCED, ...saidYes, endedAt: INTRODUCTION_ENDED, endedBy: meeraId };
    case "closed":
      return { status, createdAt: INTRODUCED, ...saidYes, endedAt: INTRODUCTION_ENDED, endedBy: imranId };
  }
}

/**
 * The introduction through his answer to q2, made four hours after q2 opened
 * and ended before he replied, in the row the server would have written:
 * withdrawn by her two hours later, or lapsed when his time ran out. (As for
 * a lapse of Meera's introduction, the lockout is not written on his row; it
 * is the same in both worlds either way.)
 */
function introduction2Row(ended: "withdrawn" | "lapsed", q2Opened: Date, askerId: string) {
  const offered = addHours(q2Opened, 4);
  return ended === "withdrawn"
    ? { status: ended, createdAt: offered, endedAt: addHours(offered, 2), endedBy: askerId }
    : { status: ended, createdAt: offered, endedAt: addHours(offered, RESPONSE_WINDOW_HOURS) };
}

/** What the asker of q2 did with his answer to it: introduced herself through it (at that row's time), or as `answer2` says. */
function answer2Decision(row2: { createdAt: Date } | null, decided: NonNullable<WorldOptions["answer2"]>) {
  if (row2 !== null) return { readAt: row2.createdAt, decision: "introduce" as const, decidedAt: row2.createdAt };
  if (decided === "undecided") return {};
  return { readAt: ANSWER2_DECIDED, decision: decided === "kept" ? ("keep" as const) : ("pass" as const), decidedAt: ANSWER2_DECIDED };
}

/** Builds one of the two worlds. Call it twice with the same options, once for each asker of q2. */
export async function buildWorld(askerOfQ2: AskerOfQ2, options: WorldOptions = {}): Promise<World> {
  const db = await createTestDb();
  // Names, emails and member codes are given, not counted, so they are the same in both worlds.
  const imran = await makeAnswerer(db, { name: "Imran", email: "imran@example.com", memberCode: "T-IMRAN", createdAt: JOINED });
  const meera = await makeAsker(db, { name: "Meera", email: "meera@example.com", memberCode: "T-MEERA", createdAt: JOINED });
  const priya = await makeAsker(db, { name: "Priya", email: "priya@example.com", memberCode: "T-PRIYA", createdAt: JOINED });

  const q1 = await makeQuestion(db, meera.id, {
    text: "What is a small thing you do every week that nobody asks you to do?",
    openedAt: Q1_OPENED,
    status: "closed",
    closedAt: Q1_CLOSED,
  });
  const answer1 = await makeAnswer(db, q1.id, imran.id, {
    text: "I water the plants on our landing, including the neighbour's tulsi. Nobody has ever mentioned it.",
    createdAt: ANSWER1_WRITTEN,
    readAt: addHours(ANSWER1_WRITTEN, 20),
    decision: "introduce",
    decidedAt: INTRODUCED,
  });

  const status = options.introduction ?? "open";
  const introduction = await makeIntroduction(db, answer1, meera.id, introductionRow(status, imran.id, meera.id));
  if (introduction.respondedAt !== null && introduction.feeBasis === "paid") {
    await db.insert(orders).values({
      userId: imran.id,
      introductionId: introduction.id,
      amountInr: INTRODUCTION_FEE_INR,
      createdAt: HE_SAID_YES,
    });
    await db.insert(messages).values([
      { introductionId: introduction.id, senderId: meera.id, body: "Hello. Which plants?", createdAt: addHours(HE_SAID_YES, 1) },
      { introductionId: introduction.id, senderId: imran.id, body: "Mostly the tulsi.", createdAt: addHours(HE_SAID_YES, 2) },
    ]);
  }

  const ended2 = options.introduction2;
  if (ended2 !== undefined && options.answer2 !== undefined) {
    throw new Error("A world with an introduction through his answer to q2 decides that answer itself: leave out answer2.");
  }
  const askerOfQ2Id = askerOfQ2 === "meera" ? meera.id : priya.id;
  const q2Opened = ended2 === "lapsed" ? Q2_OPENED_IN_TIME_TO_LAPSE : Q2_OPENED;
  const q2 = await makeQuestion(db, askerOfQ2Id, {
    text: "Tell me about a promise you kept when breaking it would have been easier.",
    openedAt: q2Opened,
  });
  const row2 = ended2 === undefined ? null : introduction2Row(ended2, q2Opened, askerOfQ2Id);
  const answer2 = await makeAnswer(db, q2.id, imran.id, {
    text: "I promised my sister I would be at her exam centre at six. The bus broke down, so I walked the last four kilometres.",
    createdAt: addHours(q2Opened, 2),
    ...answer2Decision(row2, options.answer2 ?? "undecided"),
  });
  const introduction2 = row2 === null ? null : await makeIntroduction(db, answer2, askerOfQ2Id, row2);

  const labels = new Map<string, string>([
    [imran.id, "imran"],
    [meera.id, "meera"],
    [priya.id, "priya"],
    [q1.id, "q1"],
    [answer1.id, "answer1"],
    [introduction.id, "introduction"],
    [q2.id, "q2"],
    [answer2.id, "answer2"],
  ]);
  if (introduction2 !== null) labels.set(introduction2.id, "introduction2");

  return { db, askerOfQ2, imran, meera, priya, q1, answer1, introduction, q2, answer2, introduction2, labels };
}

/** Both worlds, built with the same options: q2 is Meera's in the first and Priya's in the second. */
export async function twoWorlds(options: WorldOptions = {}): Promise<[World, World]> {
  return [await buildWorld("meera", options), await buildWorld("priya", options)];
}

/**
 * Runs the same steps in both worlds and returns what each gave back, the
 * world where q2 is Meera's first. The steps should end by returning what
 * he can observe (with `normalise` and `whatImranSees`), so that a test can
 * compare the two with a single `toEqual`.
 */
export async function inBothWorlds<T>(options: WorldOptions, steps: (world: World) => Promise<T>): Promise<[T, T]> {
  const [hers, strangers] = await twoWorlds(options);
  return [await steps(hers), await steps(strangers)];
}

/** Gives a row a test added the name it has in both worlds. */
export function nameRow(world: World, id: string, label: string): void {
  world.labels.set(id, label);
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * A value with every id replaced by its name in the world, and dates written
 * out, so that the same thing in both worlds compares equal. An id the world
 * does not know (a report or an order made during the test) is numbered in
 * the order it first appears.
 *
 * Meera's id and Priya's id get different names. So if anything he can see
 * holds the id of the person who asked q2, the two worlds differ, and the
 * comparison fails.
 */
export function normalise(world: World, value: unknown): unknown {
  const others = new Map<string, string>();
  const json = JSON.stringify(value ?? null).replace(UUID, (raw) => {
    const id = raw.toLowerCase();
    const known = world.labels.get(id);
    if (known !== undefined) return known;
    if (!others.has(id)) others.set(id, `unnamed-${others.size + 1}`);
    return others.get(id) as string;
  });
  return JSON.parse(json);
}

/**
 * The target the Block or report menu on a profile page carries in its hidden
 * fields, found as that page finds it (src/app/(app)/person/[id]/page.tsx):
 * his answer she introduced herself through and that still names her, if
 * there is one, otherwise her.
 */
async function profilePageMenu(db: Db, viewerId: string, subjectId: string, now: Date) {
  const answerId = await myAnswerIntroducedBy(db, viewerId, subjectId, now);
  return answerId === null ? { kind: "member", id: subjectId } : { kind: "answer", id: answerId };
}

/**
 * The menu on a conversation page, found as that page finds it
 * (src/app/(app)/chat/[id]/page.tsx): his answer behind the introduction, and
 * whether the menu offers Block or a report alone.
 */
async function conversationPageMenu(db: Db, viewerId: string, introductionId: string, now: Date) {
  const answerId = await myAnswerInIntroduction(db, viewerId, introductionId);
  if (answerId === null) return null;
  return { answerId, canBlock: await blockThroughAnswerNamesHer(db, viewerId, answerId, now) };
}

/**
 * Everything Imran can observe at `now`, from every screen he can open: his
 * own standing and allowance, the questions he may answer, his answers, his
 * Readout, his Seen-by list, each of his introductions with its conversation,
 * what he can see of Meera, his notices and his data export. Pages that carry
 * a Block or report menu carry its target in the page too, so the target of
 * the menu on each conversation and on Meera's profile page is included, with
 * whether a conversation's menu offers Block.
 *
 * Profiles are read without recording a view, so looking changes nothing.
 * A notice's number is left out: it is counted across every member of the
 * product, so it says how busy the product is, not anything about him.
 */
export async function whatImranSees(world: World, now: Date): Promise<Record<string, unknown>> {
  const { db, imran, meera } = world;

  const [me] = await db
    .select({
      status: members.status,
      canAnswer: members.canAnswer,
      admittedAt: members.admittedAt,
      lockedOutUntil: members.lockedOutUntil,
      hiddenPendingReview: members.hiddenPendingReview,
    })
    .from(members)
    .where(eq(members.userId, imran.id));

  const introductions = await myIntroductions(db, imran.id, now);
  const conversations = [];
  for (const summary of introductions) {
    conversations.push({
      detail: await getIntroductionFor(db, imran.id, summary.id, now),
      messages: await listMessages(db, imran.id, summary.id, {}, now),
      // The conversation page's menu names his answer behind the introduction.
      menu: await conversationPageMenu(db, imran.id, summary.id, now),
    });
  }
  const meerasProfile = await getProfileFor(db, imran.id, meera.id, now);

  const seen = {
    me,
    standing: await standingFromOffers(db, imran.id, now),
    lockoutOwed: await unsettledLockoutUntil(db, imran.id, now),
    city: await cityNumbers(db, imran.city, now),
    answersLeft: await answersLeftThisWeek(db, imran.id, imran.city, now),
    questionsToAnswer: await openQuestionsFor(db, imran.id, now),
    answers: await myAnswers(db, imran.id, now),
    readout: await getReadout(db, imran.id, now),
    seenBy: await whoCanSeeMe(db, imran.id, now),
    introductions,
    conversations,
    meera: {
      access: await profileAccess(db, imran.id, meera.id, now),
      profile: meerasProfile,
      // Her profile page shows its menu only beside a profile it can show.
      menu: meerasProfile === null ? null : await profilePageMenu(db, imran.id, meera.id, now),
    },
    notices: (await listNotices(db, imran.id)).map(({ subject, body, link, createdAt, readAt }) => ({
      subject,
      body,
      link,
      createdAt,
      readAt,
    })),
    export: await exportMyData(db, imran.id, now),
  };
  return normalise(world, seen) as Record<string, unknown>;
}
