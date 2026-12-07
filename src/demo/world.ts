/**
 * The background life of the demo city.
 *
 * A reviewer tries the app alone. Around the hand-written personas the city
 * is filled with invented members (src/demo/generate-city.ts decides who they
 * are). The public Board and every answerer's Readout are counted from rows,
 * so those members need a believable past: questions asked, answers written
 * and read, introductions made and taken up, conversations, payments and
 * refunds. This file invents that past, and a little more each time the demo
 * clock moves on.
 *
 * It is a pure simulation: plain data in, plain rows out. It reads no clock
 * and touches no database; src/demo/seed.ts writes what it returns.
 *
 * Two properties matter more than any single rate below.
 *   1. Repeatable. The same input always gives the same rows, because every
 *      choice is drawn from the seeded generator in src/demo/random.ts.
 *   2. Prefix-stable. Running more steps never rewrites the past. Time is cut
 *      into steps (an evening of the demo clock). Each step draws from its own
 *      generator and handles only what falls inside its own window, so the
 *      rows after N steps are exactly the rows after M steps as they stood at
 *      the end of step N. The demo clock moves the city on by writing only the
 *      difference between the two.
 *
 * How it works: everything that will happen is written into a diary with the
 * moment it is due (an answer arriving, a decision, a reply). Step by step,
 * the entries that fall due are carried out in time order, and carrying one
 * out may add later entries. Rows change only when an entry is carried out,
 * so nothing is ever dated after the end of the last step.
 *
 * The rows obey the product's real rules. Those rules live in
 * src/lib/eligibility.ts and in the server modules (questions, answers,
 * introductions, payments); they are restated here instead of imported,
 * because the server's versions read the database.
 *
 * Refunds are where the simulation is simpler than the server, in two ways:
 *   1. When she withdraws more than REFUND_IF_WITHDRAWN_HOURS after his yes
 *      without having written since it, the server refunds his fee at that
 *      moment. The simulation refunds it later, at its own check
 *      REFUND_IF_SILENT_DAYS after his yes, in the words the server uses for
 *      an ending without a reply.
 *   2. Closing a conversation never refunds here, though the server refunds
 *      her close within REFUND_IF_WITHDRAWN_HOURS of his yes even after she
 *      has written. No fee is missed with the numbers as they are: a
 *      background conversation is closed, by either of them, only after she
 *      has written and no sooner than CLOSE_AFTER_DAYS after his yes.
 * The simulation has no blocks, deleted accounts, suspensions or reports, so
 * the refunds those bring are never made here.
 */

import type { AnswerTag, Decision, FeeBasis } from "@/config/options";
import {
  ALLOWANCE_MIN,
  ANSWERS_PER_QUESTION,
  DEMO_STEP_HOURS,
  FIRST_INTRODUCTION_FREE,
  FOLLOWUP_REPLY_HOURS,
  INTRODUCTION_FEE_INR,
  KEEP_DAYS,
  MAX_INTRODUCTIONS_PER_QUESTION,
  NO_RESPONSE_LOCKOUT_DAYS,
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
import { FOLLOWUP_PRESETS, QUESTION_CARDS, type QuestionCard } from "@/content/question-cards";
import type { answers, introductions, messages, orders, profileViews, questions } from "@/db/schema";
import { ageFrom } from "@/lib/age";
import { defaultAgeRange, isEligible, type PersonFacts, type WhoMayAnswer } from "@/lib/eligibility";

import { ANSWER_BANK, type BankAnswer } from "./answer-bank";
import type { GeneratedMember } from "./generate-city";
import { createRandom, type Random } from "./random";

// ======================================================================
// The assumptions, in one place. Each is a guess at how people behave, not a
// rule of the product; the rules come from src/config/rules.ts.
// ======================================================================

/** A range of hours; each draw is a whole number of minutes inside it. */
type Hours = { min: number; max: number };

// ------------------------------------------------------------------ asking

/** Background questions opened a day. The seeder's arithmetic for places counts on about 21 in any seven days. */
const QUESTIONS_PER_DAY = 3;

/** How long after its slot a question opens: a few hours at most, so it opens in the same evening as its slot. */
const QUESTION_DELAY_MINUTES = { min: 20, max: 220 };

/** Share of askers who let the stub mention their languages. */
const SHARE_SHOWING_LANGUAGES = 1 / 3;

// ----------------------------------------------------------------- answering

/**
 * One place on every background question is left free for a real member
 * while the question is open, until its last step before it closes: an
 * answerer who comes to it then may take that last place, as one would in
 * life, so that some questions fill.
 */
const MAX_BACKGROUND_ANSWERS = ANSWERS_PER_QUESTION - 1;

/** In a city with a queue for places, every answerer's weekly allowance is the smallest there is. */
const BACKGROUND_ALLOWANCE = ALLOWANCE_MIN;

/**
 * Answerers are not all alike. A few answer as soon as their allowance comes
 * back and write answers that draw people in, week after week; some answer as
 * soon as they can; most answer now and then. This is why, as in any city, a
 * few men receive most of the introductions while the typical man receives
 * none in a month (the Board says so).
 */
type Writer = "standout" | "keen" | "occasional";
const WRITERS: readonly (readonly [Writer, number])[] = [
  ["standout", 12],
  ["keen", 18],
  ["occasional", 70],
];

/** How much likelier each kind is to be the next to answer a question, among those who may. */
const KEENNESS: Record<Writer, number> = { standout: 40, keen: 8, occasional: 1 };

/** How strongly each kind's answers draw a reader, on top of what the answer itself says. */
const WRITER_PULL: Record<Writer, number> = { standout: 20, keen: 1, occasional: 1 };

/**
 * How many answers a background question sets out to attract in its first
 * days: about 6 on average. With so many more answerers than askers most
 * questions come close to full, and some fill in their last step.
 */
const ANSWER_COUNTS: readonly (readonly [number, number])[] = [
  [4, 10],
  [5, 20],
  [6, 30],
  [7, 40],
];

/** When answers arrive after a question opens: most within the first two days. */
const ANSWER_ARRIVAL: readonly (readonly [Hours, number])[] = [
  [{ min: 0.25, max: 24 }, 64],
  [{ min: 24, max: 48 }, 23],
  [{ min: 48, max: 120 }, 13],
];

/** Share of questions to which one more answerer comes in the last step before they close. */
const SHARE_WITH_A_LAST_ARRIVAL = 0.75;

// ------------------------------------------------------------------- reading

/** Share of answers the asker decides on. The rest go back to their writers after UNREAD_RETURN_DAYS. */
const SHARE_DECIDED = 0.88;

/** From an answer being written to her decision: typically 6 to 40 hours, so the Board's median time to a read falls between 12 and 30. */
const DECISION_DELAY: readonly (readonly [Hours, number])[] = [
  [{ min: 2, max: 6 }, 6],
  [{ min: 6, max: 40 }, 84],
  [{ min: 40, max: 100 }, 10],
];

/** She opens an answer this many minutes before deciding on it, and that is when she may look at his profile. */
const MINUTES_READING = { min: 2, max: 15 };

/** Share of decisions on which she opens the writer's profile. Before introducing herself she always does. */
const SHARE_OPENING_PROFILE = 0.45;

/** How many introductions a question sets out to lead to: about 65% at least one, about 20% two. */
const INTRODUCTIONS_WANTED: readonly (readonly [number, number])[] = [
  [0, 35],
  [1, 45],
  [2, 20],
];

/** A careful reader introduces herself more readily to an answer that says something. */
const ANSWER_PULL: Record<AnswerTag, number> = {
  specific: 1.3,
  thoughtful: 1.3,
  funny: 1.2,
  too_long: 0.6,
  generic: 0.4,
};

/** Of the answers she does not introduce herself to, the share she keeps. She passes the rest. */
const SHARE_KEPT = 0.2;

/** Share of decided answers that she tags. */
const SHARE_TAGGED = 0.55;

/** Of those, the share tagged with the answer's own quality. The others get the tag in OTHER_TAG. */
const SHARE_TAGGED_AS_WRITTEN = 0.8;

/** The tag a reader reaches for when she sees an answer a little differently from the way it was written. */
const OTHER_TAG: Record<AnswerTag, AnswerTag> = {
  specific: "thoughtful",
  thoughtful: "specific",
  funny: "specific",
  generic: "too_long",
  too_long: "generic",
};

/** Share of kept answers that get her one follow-up question, and how long after keeping it she asks. */
const SHARE_FOLLOWED_UP = 0.4;
const FOLLOWUP_AFTER: Hours = { min: 2, max: 30 };

/** Share of follow-ups he replies to, and how soon: well inside FOLLOWUP_REPLY_HOURS. */
const SHARE_FOLLOWUP_REPLIED = 0.7;
const FOLLOWUP_REPLY_AFTER: Hours = { min: 1, max: FOLLOWUP_REPLY_HOURS - DEMO_STEP_HOURS };

// ------------------------------------------------------------- introductions

/** How he responds to an introduction: yes, a step back, her withdrawal before he answers, or silence until it lapses. */
const RESPONSES: readonly (readonly [Response, number])[] = [
  ["yes", 72],
  ["step_back", 14],
  ["withdrawn", 4],
  ["lapse", 10],
];
type Response = "yes" | "step_back" | "withdrawn" | "lapse";

/**
 * How soon he says yes or steps back: mostly the same day. It ends a step's
 * length before the window closes, so the server, which lapses an
 * introduction once the window has passed, never meets one whose reply is
 * still waiting to be written.
 */
const RESPONSE_AFTER: readonly (readonly [Hours, number])[] = [
  [{ min: 0.5, max: 12 }, 55],
  [{ min: 12, max: 36 }, 35],
  [{ min: 36, max: RESPONSE_WINDOW_HOURS - DEMO_STEP_HOURS }, 10],
];

/** How soon she takes back an introduction he has not answered yet. */
const WITHDRAW_OFFER_AFTER: Hours = { min: 1, max: 48 };

/** Share of later yeses on which he uses his yearly waiver, when he still has it. */
const SHARE_USING_WAIVER = 0.15;

// ------------------------------------------------------------- conversations

/** How soon after his yes he writes the first message. */
const FIRST_MESSAGE_AFTER_MINUTES = { min: 5, max: 90 };

/** Share of conversations in which she writes back. In the rest she never does, and a paid fee is refunded. */
const SHARE_SHE_REPLIES = 0.88;

/** She replies within this many hours of his yes, when she replies at all. */
const HER_FIRST_REPLY_WITHIN_HOURS = 48;

/** How long a conversation runs, in messages and in days. */
const MESSAGES_IN_CONVERSATION = { min: 4, max: 14 };
const CONVERSATION_DAYS = { min: 1, max: 6 };

/**
 * How an open conversation ends once they are talking: she withdraws, one of
 * them closes it, or it stays open. Overall about 8% are withdrawn and 15% closed.
 */
const ENDINGS_WHEN_TALKING: readonly (readonly [Ending, number])[] = [
  ["withdrawn", 8],
  ["closed", 17],
  ["stays_open", 75],
];

/**
 * When she never writes, nobody closes the conversation: he waits, and if he
 * paid, the fee comes back by itself after REFUND_IF_SILENT_DAYS. She may still withdraw.
 */
const ENDINGS_WHEN_SILENT: readonly (readonly [Ending, number])[] = [
  ["withdrawn", 8],
  ["stays_open", 92],
];
type Ending = "withdrawn" | "closed" | "stays_open";

/** How soon after his yes she withdraws, when she does: usually within the first day, once she has seen his profile. */
const WITHDRAW_AFTER_YES: readonly (readonly [Hours, number])[] = [
  [{ min: 2, max: REFUND_IF_WITHDRAWN_HOURS }, 60],
  [{ min: REFUND_IF_WITHDRAWN_HOURS, max: 120 }, 40],
];

/** A conversation is closed no sooner than this many days after his yes, and some hours after its last message. */
const CLOSE_AFTER_DAYS = 3;
const CLOSE_AFTER_LAST_MESSAGE: Hours = { min: 6, max: 96 };

/** Share of closed conversations that she closes; he closes the rest. */
const SHARE_CLOSED_BY_HER = 0.5;

/** Of conversations long enough to show the meeting-safely card that have run MET_AFTER_DAYS, how many say "we met". */
const MET: readonly (readonly [Met, number])[] = [
  ["both", 35],
  ["one", 10],
  ["neither", 55],
];
type Met = "both" | "one" | "neither";
const MET_AFTER_DAYS = 4;
const MET_AFTER: Hours = { min: 2, max: 48 };
const SECOND_MET_AFTER: Hours = { min: 1, max: 24 };

// ------------------------------------------------------------- what they say

/**
 * What she writes when she introduces herself. Plain and short, like most
 * people's, and every one fits any answer.
 */
const OPENING_LINES: readonly string[] = [
  "I liked your answer.",
  "Your answer made me smile on a long day. I would like to know you a little.",
  "I read your answer twice. Hello from the person who asked.",
  "Thank you for a real answer and not a polished one. I would like to talk.",
  "Your answer stayed with me after I put my phone down.",
  "Thank you for answering properly. I enjoyed reading it.",
  "Your answer felt honest. I would like to hear more.",
  "Something in your answer felt familiar. Shall we talk?",
];

/**
 * The two sides of a background conversation. Nobody can sign in as a
 * background member, so the lines only need to be plausible: friendly, with
 * no contact details and no links. Each side opens with one of its openers
 * and carries on through its later lines in order.
 */
const HIS_LINES = {
  openers: [
    "Thank you for introducing yourself. I was glad to see your message. How has your week been?",
    "Hello, and thank you. I did not expect my answer to be read so carefully. How is your day going?",
    "Thank you for writing to me. I hope I am better at talking than at answers. What do you do on a slow evening?",
  ],
  later: [
    "That sounds like a good week. Mine was mostly work and one long walk. What made you smile recently?",
    "I grew up in a small town, so the traffic here still surprises me. Which part of the city are you in?",
    "I cook on Sundays, mostly dal and rice, sometimes something braver. Do you cook, or do you have a favourite place?",
    "I have been meaning to read more. Is there a book or a film you keep recommending to people?",
    "Good question. Most weeks I would choose a quiet morning over a big party.",
    "I call home every Sunday evening. My mother asks whether I have eaten before she asks anything else.",
    "Would you like to have coffee sometime? Somewhere public and easy for you, on a weekend afternoon.",
    "That works for me. There is no hurry at all, and we can keep talking here as long as you like.",
  ],
};

const HER_LINES = {
  openers: [
    "Hello, and thank you for saying yes. I liked how plainly you wrote. How long have you lived in the city?",
    "Hi. Thank you for the yes. Your answer stayed with me, so here I am. What does a normal weekday look like for you?",
    "Hello. I am glad you said yes. Tell me something about yourself that is not on your profile.",
  ],
  later: [
    "That is nice to hear. My week was busy but good. I finally fixed the leaking tap in my flat.",
    "I am from a smaller city too, so I understand. The first month here was the hardest.",
    "I like walking in the evenings when it is cooler. Do you have a favourite park?",
    "My family is loud and close, and our Sunday calls take at least an hour. What about yours?",
    "I read before sleeping, mostly short stories. I can lend you one if you like.",
    "I would rather have one long conversation than a hundred short ones, if that makes sense.",
    "Coffee sounds good. A weekend afternoon somewhere busy would suit me.",
    "Thank you for not rushing. I am enjoying this.",
  ],
};

/**
 * The server's own words when it refunds a fee (REFUND_REASONS in
 * src/server/refunds.ts), restated exactly so that a background refund reads
 * like a real one; src/demo/world.test.ts checks that they still match. Like
 * the server's, they say why the money came back and never how the
 * introduction ended. Only the three the simulation can need are here.
 */
const REFUND_REASONS = {
  /** She ended it without writing a word after his yes. */
  endedWithoutReply: "The introduction ended without a reply after your yes.",
  /** She ended it soon after his yes, having written. */
  endedSoon: `The introduction ended within ${REFUND_IF_WITHDRAWN_HOURS} hours of your yes.`,
  /** The conversation is still open, and nothing has come from her for the set number of days. */
  silentForDays: `No reply came within ${REFUND_IF_SILENT_DAYS} days of your yes.`,
} as const;

// ======================================================================
// What goes in and what comes out
// ======================================================================

/**
 * Rows shaped exactly like inserts into the tables of the same name, with
 * every column filled in: no timestamp is left to a database default, because
 * the demo's clock is not the database's clock.
 */
export type QuestionRow = Required<typeof questions.$inferInsert>;
export type AnswerRow = Required<typeof answers.$inferInsert>;
export type IntroductionRow = Required<typeof introductions.$inferInsert>;
export type OrderRow = Required<typeof orders.$inferInsert>;
/** Messages and profile views carry no id: the database numbers them. */
export type MessageRow = Omit<Required<typeof messages.$inferInsert>, "id">;
export type ProfileViewRow = Omit<Required<typeof profileViews.$inferInsert>, "id">;

export type WorldRows = {
  questions: QuestionRow[];
  answers: AnswerRow[];
  introductions: IntroductionRow[];
  messages: MessageRow[];
  orders: OrderRow[];
  profileViews: ProfileViewRow[];
};

/** What the simulation needs to know about one background member. */
export type WorldMember = Omit<PersonFacts, "age"> & {
  /** The age is worked out from this at the moment it matters, as the server does. */
  birthYear: number;
  role: "asker" | "answerer";
  /** For answerers: false while waiting for a place. A waiting answerer never answers. */
  admitted: boolean;
  /** Nothing is done by this member before this moment. */
  joinedAt: Date;
};

export type CityInput = {
  /** The background members of one city: askers and answerers. */
  members: WorldMember[];
  /** The moment the simulation starts. */
  epoch: Date;
  seed: number;
  /** How many steps to run. */
  steps: number;
  /** The length of one step; the demo clock's evening unless said otherwise. */
  stepHours?: number;
};

// ======================================================================
// Inside the simulation
// ======================================================================

/** Times are kept as milliseconds inside the simulation and become dates only when a row is written. */
type Ms = number;
const MINUTE: Ms = 60_000;
const HOUR: Ms = 60 * MINUTE;
const DAY: Ms = 24 * HOUR;

type Asker = {
  member: WorldMember;
  joinedAt: Ms;
  lastAskedAt: Ms | null;
  question: Question | null;
  cardsAsked: Set<string>;
};

type Answerer = {
  member: WorldMember;
  joinedAt: Ms;
  keenness: number;
  pull: number;
  answeredAt: Ms[];
  /** Introductions waiting for his yes or step back. While any is waiting he may not answer. */
  offersAwaiting: number;
  /** After he lets an introduction lapse he may not answer until this moment. */
  lockedOutUntil: Ms;
  /** Whether any introduction of his has ever reached a conversation, which decides whether the next is free. */
  hasTalkedBefore: boolean;
  waiversAt: Ms[];
};

type Question = {
  row: QuestionRow;
  card: QuestionCard;
  asker: Asker;
  filters: WhoMayAnswer;
  openedAt: Ms;
  answers: Answer[];
  answeredBy: Set<string>;
  bankKeysUsed: Set<string>;
  /** Answers still on their way. */
  arrivalsDue: number;
  /** The pull of the answers written that she will read but has not opened yet. */
  pullToRead: number;
  introductionsWanted: number;
  introductionsChosen: number;
};

type Answer = {
  row: AnswerRow;
  question: Question;
  answerer: Answerer;
  bank: BankAnswer;
  /** How strongly it draws her: what the answer says, and who wrote it. */
  pull: number;
  createdAt: Ms;
  /** What she chose when she opened it, carried out a few minutes later. */
  choice: { decision: Decision; tags: AnswerTag[] } | null;
};

type Introduction = {
  row: IntroductionRow;
  asker: Asker;
  answerer: Answerer;
  respondedAt: Ms | null;
  order: OrderRow | null;
  /** Messages written after his yes. Her opening line comes before it and does not count. */
  messagesSinceYes: number;
  sheHasReplied: boolean;
};

type Side = "asker" | "answerer";

type WorldEvent =
  | { kind: "question_slot" }
  | { kind: "answer_arrives"; question: Question }
  | { kind: "answer_opened"; answer: Answer }
  | { kind: "answer_decided"; answer: Answer }
  | { kind: "slot_returned"; answer: Answer }
  | { kind: "followup_asked"; answer: Answer }
  | { kind: "followup_replied"; answer: Answer }
  | { kind: "he_says_yes"; introduction: Introduction }
  | { kind: "he_steps_back"; introduction: Introduction }
  | { kind: "she_withdraws_offer"; introduction: Introduction }
  | { kind: "offer_lapses"; introduction: Introduction }
  | { kind: "message"; introduction: Introduction; from: Side; body: string }
  | { kind: "she_withdraws"; introduction: Introduction }
  | { kind: "conversation_closed"; introduction: Introduction; by: Side }
  | { kind: "silence_checked"; introduction: Introduction }
  | { kind: "met"; introduction: Introduction; side: Side };

/**
 * Everything planned to happen, kept in time order. Two entries due at the
 * same moment keep the order in which they were planned, so the simulation
 * never depends on how a sort breaks a tie.
 */
class Diary {
  private entries: { at: Ms; event: WorldEvent }[] = [];
  private nextIndex = 0;

  add(at: Ms, event: WorldEvent): void {
    let low = this.nextIndex;
    let high = this.entries.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.entries[middle].at <= at) low = middle + 1;
      else high = middle;
    }
    this.entries.splice(low, 0, { at, event });
  }

  /** The earliest entry due by `until`, taken out of the diary; null when nothing is due yet. */
  takeDue(until: Ms): { at: Ms; event: WorldEvent } | null {
    const entry = this.entries[this.nextIndex];
    if (entry === undefined || entry.at > until) return null;
    this.nextIndex += 1;
    return entry;
  }
}

type City = {
  /** The generator of the step being run. */
  random: Random;
  /** The moment of the entry being carried out. */
  now: Ms;
  /** The length of one step of the simulation. */
  stepLength: Ms;
  diary: Diary;
  idsGiven: Set<string>;
  askers: Asker[];
  answerers: Answerer[];
  /** The pull of every answer written so far and how many there are, to guess the pull of answers still to come. */
  pullWritten: number;
  answersWritten: number;
  rows: WorldRows;
};

// ======================================================================
// The public functions
// ======================================================================

/**
 * The background city at the end of the last step: every row that exists by
 * then, in the state it is in at that moment. Nothing is dated later.
 */
export function simulateCity(input: CityInput): WorldRows {
  const stepLength = (input.stepHours ?? DEMO_STEP_HOURS) * HOUR;
  const epoch = input.epoch.getTime();
  const city = startCity(input.members, input.seed, stepLength);

  for (let step = 1; step <= input.steps; step += 1) {
    const start = epoch + (step - 1) * stepLength;
    const end = start + stepLength;
    // A generator of its own for every step: what happens in an evening
    // never depends on how many draws the evenings before it happened to use.
    city.random = createRandom(stepSeed(input.seed, step));
    city.now = start;
    planQuestionSlots(city, epoch, start, end);
    for (let due = city.diary.takeDue(end); due !== null; due = city.diary.takeDue(end)) {
      city.now = due.at;
      carryOut(city, due.event);
    }
  }
  return city.rows;
}

/** The moment a given step ends. Step 0 ends at the epoch itself. */
export function endOfStep(epoch: Date, step: number, stepHours: number = DEMO_STEP_HOURS): Date {
  return new Date(epoch.getTime() + step * stepHours * HOUR);
}

/** A generated member as the simulation sees them. Generated members hide from nobody. */
export function toWorldMember(generated: GeneratedMember, id: string, joinedAt: Date): WorldMember {
  return {
    id,
    gender: generated.gender,
    seeking: generated.seeking,
    birthYear: generated.birthYear,
    city: generated.city,
    intent: generated.intent,
    languages: generated.languages,
    homeState: generated.homeState,
    college: generated.college,
    employer: generated.employer,
    hideFromCollege: false,
    hideFromEmployer: false,
    hideFromHomeState: false,
    role: generated.role,
    admitted: generated.admitted,
    joinedAt,
  };
}

/**
 * A uuid in the version 4 layout, drawn from the seeded generator so that the
 * same simulation always gives its rows the same ids.
 */
export function uuidFrom(random: Random): string {
  const hex = Array.from({ length: 4 }, () =>
    Math.floor(random.next() * 0x1_0000_0000)
      .toString(16)
      .padStart(8, "0"),
  ).join("");
  // Version 4: the thirteenth digit is 4, and the seventeenth is 8, 9, a or b.
  const variant = (8 + (parseInt(hex[16], 16) % 4)).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ======================================================================
// Setting up and running
// ======================================================================

/**
 * Who everyone is at the start. The kind of answerer each man is comes from a
 * generator of its own (step 0), drawn in the order the members are listed,
 * so it is the same however many steps are run.
 */
function startCity(members: readonly WorldMember[], seed: number, stepLength: Ms): City {
  const kinds = createRandom(stepSeed(seed, 0));
  const askers: Asker[] = [];
  const answerers: Answerer[] = [];
  for (const member of members) {
    const joinedAt = member.joinedAt.getTime();
    if (member.role === "asker") {
      askers.push({ member, joinedAt, lastAskedAt: null, question: null, cardsAsked: new Set() });
    } else {
      const writer = kinds.pickWeighted(WRITERS);
      answerers.push({
        member,
        joinedAt,
        keenness: KEENNESS[writer],
        pull: WRITER_PULL[writer],
        answeredAt: [],
        offersAwaiting: 0,
        lockedOutUntil: 0,
        hasTalkedBefore: false,
        waiversAt: [],
      });
    }
  }
  return {
    random: createRandom(0),
    now: 0,
    stepLength,
    diary: new Diary(),
    idsGiven: new Set(),
    askers,
    answerers,
    pullWritten: 0,
    answersWritten: 0,
    rows: { questions: [], answers: [], introductions: [], messages: [], orders: [], profileViews: [] },
  };
}

/** Mixes the city's seed with a step number into the seed of that step's generator (the finishing mix of MurmurHash3). */
function stepSeed(seed: number, step: number): number {
  let mixed = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(step, 0xc2b2ae35);
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x7feb352d);
  mixed ^= mixed >>> 15;
  mixed = Math.imul(mixed, 0x846ca68b);
  mixed ^= mixed >>> 16;
  return mixed >>> 0;
}

/**
 * Plans the question slots whose start falls inside this step. Slots come at
 * a steady rhythm (three a day, eight hours apart), so a twelve-hour step
 * holds one or two questions and any seven days hold 21: never a burst, and
 * never a quiet day.
 */
function planQuestionSlots(city: City, epoch: Ms, start: Ms, end: Ms): void {
  const spacing = (24 / QUESTIONS_PER_DAY) * HOUR;
  for (let slot = Math.ceil((start - epoch) / spacing); epoch + slot * spacing < end; slot += 1) {
    const delay = city.random.int(QUESTION_DELAY_MINUTES.min, QUESTION_DELAY_MINUTES.max) * MINUTE;
    plan(city, epoch + slot * spacing + delay, { kind: "question_slot" });
  }
}

function carryOut(city: City, event: WorldEvent): void {
  switch (event.kind) {
    case "question_slot":
      return openQuestion(city);
    case "answer_arrives":
      return writeAnswer(city, event.question);
    case "answer_opened":
      return openAnswer(city, event.answer);
    case "answer_decided":
      return decideAnswer(city, event.answer);
    case "slot_returned":
      return returnSlot(city, event.answer);
    case "followup_asked":
      return askFollowup(city, event.answer);
    case "followup_replied":
      return replyToFollowup(city, event.answer);
    case "he_says_yes":
      return sayYes(city, event.introduction);
    case "he_steps_back":
      return stepBack(city, event.introduction);
    case "she_withdraws_offer":
      return withdrawOffer(city, event.introduction);
    case "offer_lapses":
      return lapse(city, event.introduction);
    case "message":
      return sendMessage(city, event.introduction, event.from, event.body);
    case "she_withdraws":
      return withdrawConversation(city, event.introduction);
    case "conversation_closed":
      return closeConversation(city, event.introduction, event.by);
    case "silence_checked":
      return refundIfSilent(city, event.introduction);
    case "met":
      return sayWeMet(city, event.introduction, event.side);
  }
}

/** Every plan lies in the future of the moment it is made, so a step can never write into a window already closed. */
function plan(city: City, at: Ms, event: WorldEvent): void {
  if (!(at > city.now)) throw new Error("Something was planned for a moment that has already passed.");
  city.diary.add(at, event);
}

// ======================================================================
// Asking
// ======================================================================

function openQuestion(city: City): void {
  const asker = nextAsker(city);
  if (asker === null) return;

  const card = chooseCard(city, asker);
  const { minAge, maxAge } = defaultAgeRange(ageAt(asker.member, city.now));
  const filters: WhoMayAnswer = { minAge, maxAge, intents: [], requireSharedLanguage: false, requireSameHomeState: false };
  const row: QuestionRow = {
    id: newId(city),
    askerId: asker.member.id,
    city: asker.member.city,
    cardId: card.id,
    text: card.text,
    minAge,
    maxAge,
    intents: [],
    requireSharedLanguage: false,
    requireSameHomeState: false,
    showLanguagesInStub: city.random.chance(SHARE_SHOWING_LANGUAGES),
    status: "open",
    openedAt: dateOf(city.now),
    closedAt: null,
  };

  // Posting a new question closes her previous one, as postQuestion does.
  const previous = asker.question;
  if (previous !== null && previous.row.status === "open") {
    previous.row.status = "closed";
    previous.row.closedAt = dateOf(city.now);
  }

  const question: Question = {
    row,
    card,
    asker,
    filters,
    openedAt: city.now,
    answers: [],
    answeredBy: new Set(),
    bankKeysUsed: new Set(),
    arrivalsDue: 0,
    pullToRead: 0,
    introductionsWanted: city.random.pickWeighted(INTRODUCTIONS_WANTED),
    introductionsChosen: 0,
  };
  asker.question = question;
  asker.lastAskedAt = city.now;
  asker.cardsAsked.add(card.id);
  city.rows.questions.push(row);

  const expected = Math.min(MAX_BACKGROUND_ANSWERS, city.random.pickWeighted(ANSWER_COUNTS));
  for (let index = 0; index < expected; index += 1) {
    plan(city, city.now + after(city.random, city.random.pickWeighted(ANSWER_ARRIVAL)), {
      kind: "answer_arrives",
      question,
    });
    question.arrivalsDue += 1;
  }
  // Someone comes to it in its last step, and may take the place kept free all week.
  if (city.random.chance(SHARE_WITH_A_LAST_ARRIVAL)) {
    const minutesInStep = Math.floor(city.stepLength / MINUTE);
    plan(city, lastStepStarts(city, question) + city.random.int(1, minutesInStep - 1) * MINUTE, {
      kind: "answer_arrives",
      question,
    });
    question.arrivalsDue += 1;
  }
}

/** The start of a question's last step before it stops taking answers: from then on its last place may be taken. */
function lastStepStarts(city: City, question: Question): Ms {
  return question.openedAt + QUESTION_OPEN_DAYS * DAY - city.stepLength;
}

/**
 * Asking is shared out. Someone who has joined and not asked yet goes first:
 * she joined to ask, so she asks soon. Otherwise, of the askers free to ask,
 * the one who has waited longest since her last question (or since joining)
 * goes next.
 */
function nextAsker(city: City): Asker | null {
  const free = city.askers.filter((asker) => asker.joinedAt <= city.now && isFreeToAsk(asker, city.now));
  if (free.length === 0) return null;
  const newcomers = free.filter((asker) => asker.lastAskedAt === null);
  const turn = newcomers.length > 0 ? newcomers : free;
  const waitingSince = (asker: Asker) => asker.lastAskedAt ?? asker.joinedAt;
  const longest = Math.min(...turn.map(waitingSince));
  return city.random.pick(turn.filter((asker) => waitingSince(asker) === longest));
}

/**
 * She may ask again once her last question has stopped taking answers and
 * every answer to it has a decision or has gone back to its writer. Each
 * answer cost its writer one of his few turns, so it is not left hanging.
 */
function isFreeToAsk(asker: Asker, now: Ms): boolean {
  const last = asker.question;
  if (last === null) return true;
  if (isAcceptingAnswers(last, now)) return false;
  return last.answers.every((answer) => answer.row.decision !== null || answer.row.slotReturnedAt !== null);
}

/** A card she has not asked before. Every card has a full set of answers in the bank. */
function chooseCard(city: City, asker: Asker): QuestionCard {
  const fresh = QUESTION_CARDS.filter((card) => !asker.cardsAsked.has(card.id));
  return city.random.pick(fresh.length > 0 ? fresh : QUESTION_CARDS);
}

/** The server's definition (src/server/eligibility.ts): open, not full, and younger than QUESTION_OPEN_DAYS. */
function isAcceptingAnswers(question: Question, now: Ms): boolean {
  return (
    question.row.status === "open" &&
    question.answers.length < ANSWERS_PER_QUESTION &&
    now < question.openedAt + QUESTION_OPEN_DAYS * DAY
  );
}

// ======================================================================
// Answering
// ======================================================================

function writeAnswer(city: City, question: Question): void {
  question.arrivalsDue -= 1;
  const places = city.now > lastStepStarts(city, question) ? ANSWERS_PER_QUESTION : MAX_BACKGROUND_ANSWERS;
  if (!isAcceptingAnswers(question, city.now) || question.answers.length >= places) return;
  const answerer = chooseAnswerer(city, question);
  if (answerer === null) return;

  const bank = ANSWER_BANK[question.card.id];
  if (bank === undefined) throw new Error(`The answer bank has nothing for the card "${question.card.id}".`);
  const key = city.random.pick(Object.keys(bank).filter((one) => !question.bankKeysUsed.has(one)));
  question.bankKeysUsed.add(key);
  const written = bank[key];

  const row: AnswerRow = {
    id: newId(city),
    questionId: question.row.id,
    answererId: answerer.member.id,
    text: written.text,
    pasted: written.pasted === true,
    createdAt: dateOf(city.now),
    readAt: null,
    decision: null,
    decidedAt: null,
    tags: [],
    followupText: null,
    followupAskedAt: null,
    followupReply: null,
    followupRepliedAt: null,
    slotReturnedAt: null,
  };
  const pull = ANSWER_PULL[written.quality] * answerer.pull;
  const answer: Answer = { row, question, answerer, bank: written, pull, createdAt: city.now, choice: null };
  question.answers.push(answer);
  question.answeredBy.add(answerer.member.id);
  answerer.answeredAt.push(city.now);
  city.pullWritten += pull;
  city.answersWritten += 1;
  city.rows.answers.push(row);
  planReading(city, answer);
}

/** Of the men who may answer right now, the keen ones are likelier to be the one who does. */
function chooseAnswerer(city: City, question: Question): Answerer | null {
  const asker = factsAt(question.asker.member, city.now);
  const able = city.answerers.filter((answerer) => mayAnswer(answerer, question, asker, city.now));
  if (able.length === 0) return null;
  return city.random.pickWeighted(able.map((answerer) => [answerer, answerer.keenness] as const));
}

/** Every check the server makes before it accepts an answer, as things stood at that moment. */
function mayAnswer(answerer: Answerer, question: Question, asker: PersonFacts, now: Ms): boolean {
  if (!answerer.member.admitted || answerer.joinedAt > now) return false;
  if (question.answeredBy.has(answerer.member.id)) return false;
  const thisWeek = answerer.answeredAt.filter((at) => at > now - WEEK_DAYS * DAY).length;
  if (thisWeek >= BACKGROUND_ALLOWANCE) return false;
  if (answerer.offersAwaiting > 0) return false;
  if (answerer.lockedOutUntil > now) return false;
  return isEligible(factsAt(answerer.member, now), asker, question.filters);
}

// ======================================================================
// Reading and deciding
// ======================================================================

/** At the moment an answer is written, its future is planned: read and decided, or left until its slot returns. */
function planReading(city: City, answer: Answer): void {
  if (!city.random.chance(SHARE_DECIDED)) {
    plan(city, answer.createdAt + UNREAD_RETURN_DAYS * DAY, { kind: "slot_returned", answer });
    return;
  }
  const decideAt = answer.createdAt + after(city.random, city.random.pickWeighted(DECISION_DELAY));
  const openAt = decideAt - city.random.int(MINUTES_READING.min, MINUTES_READING.max) * MINUTE;
  plan(city, openAt, { kind: "answer_opened", answer });
  plan(city, decideAt, { kind: "answer_decided", answer });
  answer.question.pullToRead += answer.pull;
}

/** She opens the answer, makes up her mind, and perhaps looks at his profile first. */
function openAnswer(city: City, answer: Answer): void {
  const question = answer.question;
  const decision = chooseDecision(city, answer);
  question.pullToRead -= answer.pull;
  if (decision === "introduce") question.introductionsChosen += 1;
  answer.choice = { decision, tags: chooseTags(city, answer.bank.quality) };

  if (decision === "introduce" || city.random.chance(SHARE_OPENING_PROFILE)) {
    city.rows.profileViews.push({
      viewerId: question.asker.member.id,
      subjectId: answer.answerer.member.id,
      at: dateOf(city.now),
    });
  }
}

/**
 * Introduce, keep or pass. Each question was given a number of introductions
 * when it opened. Her chance of introducing herself to this answer is its
 * share of the pull of everything she has still to read (this answer, the
 * others waiting, and a guess at those still on their way), so that number
 * usually comes true and the answers that draw her most are likeliest to be
 * the ones chosen.
 */
function chooseDecision(city: City, answer: Answer): Decision {
  const question = answer.question;
  const wanted = Math.min(question.introductionsWanted, MAX_INTRODUCTIONS_PER_QUESTION) - question.introductionsChosen;
  if (wanted > 0) {
    const averagePull = city.answersWritten === 0 ? 1 : city.pullWritten / city.answersWritten;
    const stillToRead = question.pullToRead + question.arrivalsDue * SHARE_DECIDED * averagePull;
    const chance = (wanted * answer.pull) / Math.max(answer.pull, stillToRead);
    if (city.random.chance(chance)) return "introduce";
  }
  return city.random.chance(SHARE_KEPT) ? "keep" : "pass";
}

function chooseTags(city: City, quality: AnswerTag): AnswerTag[] {
  if (!city.random.chance(SHARE_TAGGED)) return [];
  return [city.random.chance(SHARE_TAGGED_AS_WRITTEN) ? quality : OTHER_TAG[quality]];
}

function decideAnswer(city: City, answer: Answer): void {
  const choice = answer.choice;
  if (choice === null || answer.row.decision !== null || answer.row.slotReturnedAt !== null) return;

  // For a first decision the moment it was read and the moment it was decided are the same.
  answer.row.readAt = dateOf(city.now);
  answer.row.decision = choice.decision;
  answer.row.decidedAt = dateOf(city.now);
  answer.row.tags = choice.tags;

  if (choice.decision === "introduce") offerIntroduction(city, answer);
  if (choice.decision === "keep" && city.random.chance(SHARE_FOLLOWED_UP)) {
    plan(city, city.now + after(city.random, FOLLOWUP_AFTER), { kind: "followup_asked", answer });
  }
}

/** An answer nobody decided on goes back to its writer once UNREAD_RETURN_DAYS have passed. */
function returnSlot(city: City, answer: Answer): void {
  if (answer.row.decision !== null || answer.row.slotReturnedAt !== null) return;
  answer.row.slotReturnedAt = dateOf(city.now);
}

/** One follow-up on a kept answer, as askFollowup allows. */
function askFollowup(city: City, answer: Answer): void {
  const { row } = answer;
  const stillKept = row.decision === "keep" && row.decidedAt !== null && city.now < row.decidedAt.getTime() + KEEP_DAYS * DAY;
  if (!stillKept || row.followupText !== null) return;
  row.followupText = city.random.pick(FOLLOWUP_PRESETS);
  row.followupAskedAt = dateOf(city.now);
  if (city.random.chance(SHARE_FOLLOWUP_REPLIED)) {
    plan(city, city.now + after(city.random, FOLLOWUP_REPLY_AFTER), { kind: "followup_replied", answer });
  }
}

/** His reply is the bank answer's "more" line, written to fit any follow-up. */
function replyToFollowup(city: City, answer: Answer): void {
  const { row } = answer;
  if (row.followupAskedAt === null || row.followupReply !== null) return;
  if (city.now > row.followupAskedAt.getTime() + FOLLOWUP_REPLY_HOURS * HOUR) return;
  row.followupReply = answer.bank.more;
  row.followupRepliedAt = dateOf(city.now);
}

// ======================================================================
// Introductions
// ======================================================================

function offerIntroduction(city: City, answer: Answer): void {
  const asker = answer.question.asker;
  const answerer = answer.answerer;
  const openingLine = city.random.pick(OPENING_LINES);
  const row: IntroductionRow = {
    id: newId(city),
    answerId: answer.row.id,
    questionId: answer.question.row.id,
    askerId: asker.member.id,
    answererId: answerer.member.id,
    openingLine,
    status: "offered",
    createdAt: dateOf(city.now),
    respondedAt: null,
    feeBasis: null,
    endedAt: null,
    endedBy: null,
    endReason: null,
    metAskerAt: null,
    metAnswererAt: null,
  };
  const introduction: Introduction = {
    row,
    asker,
    answerer,
    respondedAt: null,
    order: null,
    messagesSinceYes: 0,
    sheHasReplied: false,
  };
  city.rows.introductions.push(row);
  // Her opening line is the first message of the conversation, exactly as introduce() writes it.
  city.rows.messages.push({
    introductionId: row.id,
    senderId: asker.member.id,
    body: openingLine,
    createdAt: dateOf(city.now),
  });
  answerer.offersAwaiting += 1;

  const response = city.random.pickWeighted(RESPONSES);
  if (response === "lapse") {
    plan(city, city.now + RESPONSE_WINDOW_HOURS * HOUR, { kind: "offer_lapses", introduction });
  } else if (response === "withdrawn") {
    plan(city, city.now + after(city.random, WITHDRAW_OFFER_AFTER), { kind: "she_withdraws_offer", introduction });
  } else {
    const kind = response === "yes" ? "he_says_yes" : "he_steps_back";
    plan(city, city.now + after(city.random, city.random.pickWeighted(RESPONSE_AFTER)), { kind, introduction });
  }
}

function sayYes(city: City, introduction: Introduction): void {
  const { row, answerer } = introduction;
  if (row.status !== "offered") return;
  row.status = "open";
  row.respondedAt = dateOf(city.now);
  introduction.respondedAt = city.now;
  answerer.offersAwaiting -= 1;

  row.feeBasis = settleFee(city, answerer);
  if (row.feeBasis === "paid") {
    const order: OrderRow = {
      id: newId(city),
      userId: answerer.member.id,
      introductionId: row.id,
      amountInr: INTRODUCTION_FEE_INR,
      status: "paid",
      method: "test",
      createdAt: dateOf(city.now),
      refundedAt: null,
      refundReason: null,
    };
    introduction.order = order;
    city.rows.orders.push(order);
    plan(city, city.now + REFUND_IF_SILENT_DAYS * DAY, { kind: "silence_checked", introduction });
  }

  const conversation = planConversation(city, introduction);
  planEnding(city, introduction, conversation);
}

/**
 * The fee at his yes, settled as feeFor and respondYes settle it: his first
 * conversation is free, a later one may use his yearly waiver, and otherwise
 * he pays.
 */
function settleFee(city: City, answerer: Answerer): FeeBasis {
  const first = !answerer.hasTalkedBefore;
  answerer.hasTalkedBefore = true;
  if (FIRST_INTRODUCTION_FREE && first) return "first_free";
  const waiversThisYear = answerer.waiversAt.filter((at) => at > city.now - WAIVER_YEAR_DAYS * DAY).length;
  if (waiversThisYear < WAIVERS_PER_YEAR && city.random.chance(SHARE_USING_WAIVER)) {
    answerer.waiversAt.push(city.now);
    return "waiver";
  }
  return "paid";
}

/** He steps back. No penalty: an honest no in time is better for her than silence. */
function stepBack(city: City, introduction: Introduction): void {
  const { row } = introduction;
  if (row.status !== "offered") return;
  row.status = "declined";
  row.respondedAt = dateOf(city.now);
  row.endedAt = dateOf(city.now);
  row.endedBy = introduction.answerer.member.id;
  introduction.answerer.offersAwaiting -= 1;
}

/** She takes the introduction back before he has answered it. */
function withdrawOffer(city: City, introduction: Introduction): void {
  const { row } = introduction;
  if (row.status !== "offered") return;
  row.status = "withdrawn";
  row.endedAt = dateOf(city.now);
  row.endedBy = introduction.asker.member.id;
  introduction.answerer.offersAwaiting -= 1;
}

/** He said nothing for the whole window: the introduction lapses and he may not answer for a while. */
function lapse(city: City, introduction: Introduction): void {
  const { row, answerer } = introduction;
  if (row.status !== "offered") return;
  row.status = "lapsed";
  row.endedAt = dateOf(city.now);
  answerer.offersAwaiting -= 1;
  answerer.lockedOutUntil = city.now + NO_RESPONSE_LOCKOUT_DAYS * DAY;
}

// ======================================================================
// Conversations
// ======================================================================

/**
 * He writes first, just after his yes. Most of the time she replies within
 * two days and they talk for a few days, taking turns; sometimes she never
 * writes. Returns whether she replies and when the last message is due.
 */
function planConversation(city: City, introduction: Introduction): { sheReplies: boolean; lastMessageAt: Ms } {
  const random = city.random;
  const yes = city.now;
  const times = [yes + random.int(FIRST_MESSAGE_AFTER_MINUTES.min, FIRST_MESSAGE_AFTER_MINUTES.max) * MINUTE];
  const sheReplies = random.chance(SHARE_SHE_REPLIES);

  if (sheReplies) {
    const count = random.int(MESSAGES_IN_CONVERSATION.min, MESSAGES_IN_CONVERSATION.max);
    const end = yes + after(random, { min: CONVERSATION_DAYS.min * 24, max: CONVERSATION_DAYS.max * 24 });
    const latestReply = Math.min(yes + HER_FIRST_REPLY_WITHIN_HOURS * HOUR, yes + (end - yes) / 2);
    const reply = times[0] + random.int(20, Math.floor((latestReply - times[0]) / MINUTE)) * MINUTE;
    times.push(reply);
    const rest = Array.from(
      { length: count - 2 },
      () => reply + random.int(1, Math.max(1, Math.floor((end - reply) / MINUTE))) * MINUTE,
    ).sort((a, b) => a - b);
    // Strictly one after another, at least a minute apart.
    for (const at of rest) times.push(Math.max(at, times[times.length - 1] + MINUTE));
  }

  const his = linesFor(random, HIS_LINES, Math.ceil(times.length / 2));
  const hers = linesFor(random, HER_LINES, Math.floor(times.length / 2));
  times.forEach((at, index) => {
    const from: Side = index % 2 === 0 ? "answerer" : "asker";
    const body = from === "answerer" ? his[index / 2] : hers[(index - 1) / 2];
    plan(city, at, { kind: "message", introduction, from, body });
  });

  planMeeting(city, introduction, times);
  return { sheReplies, lastMessageAt: times[times.length - 1] };
}

/** An opener, then that many of the side's later lines in their written order. */
function linesFor(random: Random, pool: { openers: string[]; later: string[] }, count: number): string[] {
  const chosen = random
    .shuffle(pool.later.map((_, index) => index))
    .slice(0, Math.max(0, count - 1))
    .sort((a, b) => a - b);
  return [random.pick(pool.openers), ...chosen.map((index) => pool.later[index])];
}

/**
 * "We met" is possible only once a conversation is long enough for the
 * meeting-safely card to have appeared and has run for some days.
 */
function planMeeting(city: City, introduction: Introduction, times: readonly Ms[]): void {
  if (times.length < SAFETY_CARD_AFTER_MESSAGES) return;
  const outcome = city.random.pickWeighted(MET);
  if (outcome === "neither") return;
  const qualifiesAt = Math.max(times[SAFETY_CARD_AFTER_MESSAGES - 1], city.now + MET_AFTER_DAYS * DAY);
  const first = qualifiesAt + after(city.random, MET_AFTER);
  const firstSide: Side = city.random.chance(0.5) ? "asker" : "answerer";
  plan(city, first, { kind: "met", introduction, side: firstSide });
  if (outcome === "both") {
    const secondSide: Side = firstSide === "asker" ? "answerer" : "asker";
    plan(city, first + after(city.random, SECOND_MET_AFTER), { kind: "met", introduction, side: secondSide });
  }
}

function planEnding(
  city: City,
  introduction: Introduction,
  { sheReplies, lastMessageAt }: { sheReplies: boolean; lastMessageAt: Ms },
): void {
  const ending = city.random.pickWeighted(sheReplies ? ENDINGS_WHEN_TALKING : ENDINGS_WHEN_SILENT);
  if (ending === "withdrawn") {
    const at = city.now + after(city.random, city.random.pickWeighted(WITHDRAW_AFTER_YES));
    plan(city, at, { kind: "she_withdraws", introduction });
  } else if (ending === "closed") {
    const earliest = Math.max(city.now + CLOSE_AFTER_DAYS * DAY, lastMessageAt);
    const by: Side = city.random.chance(SHARE_CLOSED_BY_HER) ? "asker" : "answerer";
    plan(city, earliest + after(city.random, CLOSE_AFTER_LAST_MESSAGE), { kind: "conversation_closed", introduction, by });
  }
}

/** Messages are written only while the conversation is open. */
function sendMessage(city: City, introduction: Introduction, from: Side, body: string): void {
  if (introduction.row.status !== "open") return;
  const sender = from === "asker" ? introduction.asker : introduction.answerer;
  city.rows.messages.push({
    introductionId: introduction.row.id,
    senderId: sender.member.id,
    body,
    createdAt: dateOf(city.now),
  });
  introduction.messagesSinceYes += 1;
  if (from === "asker") introduction.sheHasReplied = true;
}

/**
 * She withdraws from a conversation. Within REFUND_IF_WITHDRAWN_HOURS of his
 * yes, a fee he paid goes back at once, as withdraw() returns it and in the
 * words it uses: an ending without a reply if she has not written since his
 * yes, otherwise an ending soon after it. Later than that, a fee goes back
 * only if she never wrote, and only at the check in refundIfSilent (the first
 * simplification in the header).
 */
function withdrawConversation(city: City, introduction: Introduction): void {
  const { row, order, respondedAt } = introduction;
  if (row.status !== "open") return;
  row.status = "withdrawn";
  row.endedAt = dateOf(city.now);
  row.endedBy = introduction.asker.member.id;
  if (order !== null && order.status === "paid" && respondedAt !== null) {
    if (city.now - respondedAt <= REFUND_IF_WITHDRAWN_HOURS * HOUR) {
      refund(city, order, introduction.sheHasReplied ? REFUND_REASONS.endedSoon : REFUND_REASONS.endedWithoutReply);
    }
  }
}

function closeConversation(city: City, introduction: Introduction, by: Side): void {
  const { row } = introduction;
  if (row.status !== "open") return;
  row.status = "closed";
  row.endedAt = dateOf(city.now);
  row.endedBy = (by === "asker" ? introduction.asker : introduction.answerer).member.id;
}

/**
 * As settleRefunds does: he paid to be answered and she never wrote after his
 * yes, so the fee goes back. That holds while the conversation is still open,
 * and equally once she has ended it herself (withdrawn or closed), whenever
 * she did: ending it is not a reply. The words are the ones settleRefunds
 * uses for each: the silence for an open conversation, an ending without a
 * reply for one she ended. The server would have refunded her ending at the
 * moment she ended it; refunding it here, at this check, is the first
 * simplification in the header. If he closed it before this check, nothing
 * goes back, as on the server.
 */
function refundIfSilent(city: City, introduction: Introduction): void {
  const { row, order } = introduction;
  if (introduction.sheHasReplied || order === null || order.status !== "paid") return;
  const endedByHer =
    (row.status === "withdrawn" || row.status === "closed") && row.endedBy === introduction.asker.member.id;
  if (row.status !== "open" && !endedByHer) return;
  refund(city, order, row.status === "open" ? REFUND_REASONS.silentForDays : REFUND_REASONS.endedWithoutReply);
}

function refund(city: City, order: OrderRow, reason: string): void {
  order.status = "refunded";
  order.refundedAt = dateOf(city.now);
  order.refundReason = reason;
}

/** As markMet allows: only once they have talked, and each side says it once. */
function sayWeMet(city: City, introduction: Introduction, side: Side): void {
  const { row, respondedAt } = introduction;
  if (row.status !== "open" && row.status !== "closed") return;
  if (introduction.messagesSinceYes < SAFETY_CARD_AFTER_MESSAGES) return;
  if (respondedAt === null || city.now - respondedAt < MET_AFTER_DAYS * DAY) return;
  if (side === "asker" && row.metAskerAt === null) row.metAskerAt = dateOf(city.now);
  if (side === "answerer" && row.metAnswererAt === null) row.metAnswererAt = dateOf(city.now);
}

// ======================================================================
// Small helpers
// ======================================================================

/** A delay inside a range of hours, as a whole number of minutes. */
function after(random: Random, hours: Hours): Ms {
  return random.int(Math.round(hours.min * 60), Math.round(hours.max * 60)) * MINUTE;
}

function dateOf(at: Ms): Date {
  return new Date(at);
}

function ageAt(member: WorldMember, at: Ms): number {
  return ageFrom(member.birthYear, dateOf(at));
}

function factsAt(member: WorldMember, at: Ms): PersonFacts {
  return {
    id: member.id,
    gender: member.gender,
    seeking: member.seeking,
    age: ageAt(member, at),
    city: member.city,
    intent: member.intent,
    languages: member.languages,
    homeState: member.homeState,
    college: member.college,
    employer: member.employer,
    hideFromCollege: member.hideFromCollege,
    hideFromEmployer: member.hideFromEmployer,
    hideFromHomeState: member.hideFromHomeState,
  };
}

/** A fresh id. A clash is vanishingly unlikely, but drawing again costs nothing and makes it impossible. */
function newId(city: City): string {
  let id = uuidFrom(city.random);
  while (city.idsGiven.has(id)) id = uuidFrom(city.random);
  city.idsGiven.add(id);
  return id;
}
