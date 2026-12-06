import "server-only";

import { and, count, eq, getTableColumns, gt, inArray, lte, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import { DEMO_PASSWORD, FOUNDER_KEY, demoEmail } from "@/config/demo";
import type { AnswerTag, Decision, ReportAction, ReportCategory, ReportStatus } from "@/config/options";
import {
  ANSWERS_PER_QUESTION,
  DEMO_STEP_HOURS,
  FAIR_DRAW_HOURS,
  FAIR_DRAW_LOOKBACK_DAYS,
  FAIR_DRAW_SIZE,
  NO_RESPONSE_LOCKOUT_DAYS,
  WEEK_DAYS,
} from "@/config/rules";
import { findCard } from "@/content/question-cards";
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
  questionOffers,
  questions,
  reports,
  users,
} from "@/db/schema";
import { ageFrom } from "@/lib/age";
import { monogramAvatar } from "@/lib/avatar";
import { defaultAgeRange, isEligible, type PersonFacts, type WhoMayAnswer } from "@/lib/eligibility";
import { fairDraw, stableHash } from "@/lib/fair-draw";
import { poolSide, rolesFor } from "@/lib/roles";
import { addDays, addHours } from "@/lib/time";
import { hashPassword } from "@/server/auth/passwords";
import { CONSENT_ITEMS, NOTICE_VERSION } from "@/server/consents";
import { eligibleAnswerers } from "@/server/eligibility";
import { findMember } from "@/server/facts";
import { subjectRefFor } from "@/server/safety";

import { ANSWER_BANK } from "./answer-bank";
import { generateCity, type GeneratedMember } from "./generate-city";
import { EVALUATORS, NAMED_ANSWERERS, NAMED_ASKERS, type AskerPersona, type Persona } from "./personas";
import { createRandom } from "./random";
import {
  endOfStep,
  simulateCity,
  toWorldMember,
  uuidFrom,
  type AnswerRow,
  type IntroductionRow,
  type ProfileViewRow,
  type QuestionRow,
  type WorldMember,
  type WorldRows,
} from "./world";

/**
 * Fills an empty database with the demo city, and moves its background life
 * on as the demo clock moves.
 *
 * Who the people are comes from src/demo/personas.ts (written by hand) and
 * src/demo/generate-city.ts (invented); what the invented ones have done comes
 * from the simulation in src/demo/world.ts. This file turns those into rows.
 * The evaluator personas get their accounts here and nothing more: their
 * questions, answers and introductions are written by restoreEvaluators in
 * src/demo/evaluators.ts.
 *
 * Production seeding runs against a remote Postgres, so everything is worked
 * out in memory first and written in a few large statements inside one
 * transaction: a failure leaves nothing behind, and two requests cannot both
 * seed the city.
 */

// ======================================================================
// The shape of the city (RESUME S5)
// ======================================================================

const DEMO_CITY = "bengaluru";

/** The invented members. With the 25 hand-written accounts: 60 askers and 258 answerers. */
const GENERATED = { askers: 50, answerers: 243, waiting: 17 } as const;

/** The seed of the invented city and of its background life. Another number gives another, equally plausible, city. */
const CITY_SEED = 2026;

/** Ages are worked out in this year, so the same city is invented whenever it is seeded. */
const CITY_YEAR = 2026;

/** Four weeks of past life, at one step an evening. */
const BACKGROUND_STEPS = 56;

/**
 * Places. With 21 background questions in any seven days, the 8 named askers'
 * open questions and the one Meera holds (written by restoreEvaluators), the
 * city has room for 30 x 8 = 240 answerers. The first 240 by sign-up date have
 * a place: every invented answerer but the 17 who joined last, every named
 * answerer, Rohit and Imran. Vikram signed up among the last, and stands this
 * far down the queue.
 */
const VIKRAM_IN_QUEUE = 12;

/** How long before the background begins the hand-written members joined, in days. */
const JOINED_DAYS_BEFORE_EPOCH = { founder: 75, firstNamedAnswerer: 62, firstNamedAsker: 40, meera: 38, rohit: 45, imran: 50 };

/** Days between one named asker joining and the next. */
const NAMED_ASKERS_JOINED_DAYS_APART = 3;

/** Ananya joined two days ago and has not asked anything yet. */
const ANANYA_JOINED_DAYS_AGO = 2;

/** The answerers still waiting signed up in the last two days before the background begins, a while apart, in the order they are listed. */
const WAITING_SIGNED_UP_WITHIN_HOURS = 48;

/**
 * Askers go on joining while the city runs, as in any real pilot: about this
 * share of the invented askers signed up during the weeks of background life,
 * and the rest before it. Someone who joins to ask asks soon (see world.ts),
 * so the founder's Books show a real share asking within a week of joining.
 */
const SHARE_OF_ASKERS_JOINING_LATER = 0.5;

function joinsWhileTheCityRuns(key: string): boolean {
  return (stableHash(`joins-later:${key}`) % 1000) / 1000 < SHARE_OF_ASKERS_JOINING_LATER;
}

/** How old each named asker's open question is, in days: staggered across the last week. */
const NAMED_QUESTION_AGES_DAYS = [6.6, 5.9, 5.1, 4.3, 3.5, 2.7, 1.9, 1.1];

/** When the invented answers to a named asker's question arrived, in hours after it opened. */
const NAMED_ANSWER_AFTER_HOURS = [0.6, 2, 5, 11, 20, 33, 50];

/** Every named asker's question keeps at least this many places for real members to answer. */
const NAMED_PLACES_KEPT_FREE = 2;

/**
 * She has read most of the answers more than a day old, passing most and
 * keeping a few. Never an introduction: those are kept for real members.
 */
const NAMED_SHARE_READ = 0.7;
const NAMED_SHARE_KEPT = 0.2;
const NAMED_SHARE_TAGGED = 0.5;
const NAMED_READ_AFTER_HOURS = { min: 8, max: 22 };

/** The share of members who agreed to occasional product news when they joined. */
const SHARE_WANTING_NEWS = 0.4;

/** How many invented members have since taken back that consent, so that the consent log shows both. */
const CONSENTS_WITHDRAWN = 6;

/** Invented surnames for the simulated eLitmus directory, which holds full names. Never shown to members. */
const SURNAMES = ["Rao", "Sharma", "Iyer", "Das", "Patel", "Menon", "Singh", "Reddy", "Kulkarni", "Banerjee", "Nair", "Joshi"];

/** Invented members get a password hash that no password can ever match: nobody signs in as them. */
const NO_PASSWORD = "!background-member-no-sign-in";

/** Member codes look like those the joining step gives out: SW- and five characters that are hard to misread. */
const CODE_ALPHABET = [..."ABCDEFGHJKLMNPQRSTUVWXYZ23456789"];
const CODE_LENGTH = 5;

/** Rows per insert statement: few round trips, and well inside Postgres's limit on parameters. */
const CHUNK_ROWS = 400;

/** Separate streams of the seeded generator, one for each thing drawn here, so that changing one changes nothing else. */
const STREAM = { withdrawals: 1, namedQuestions: 2, reports: 3 } as const;

const SEEDED_KEY = "demo_seeded";
const EPOCH_KEY = "world_epoch";
const SEED_KEY = "world_seed";
const STEPS_KEY = "world_steps_done";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// ======================================================================
// The public functions
// ======================================================================

export type SeedResult = {
  /** False when the city was already there, or another request seeded it first. */
  seeded: boolean;
  accounts: number;
  questions: number;
  answers: number;
  introductions: number;
  messages: number;
  orders: number;
  reports: number;
};

/** One cheap read: has the demo city been seeded? */
export async function isSeeded(db: Db): Promise<boolean> {
  const rows = await db.select({ key: appMeta.key }).from(appMeta).where(eq(appMeta.key, SEEDED_KEY)).limit(1);
  return rows.length > 0;
}

/**
 * Seeds the demo city as it stands at `now`, once. Does nothing if the city
 * is already there. The claim on app_meta is the first statement of the same
 * transaction that writes everything else, so of two requests only one can
 * seed, and a failure halfway leaves the database as it was.
 */
export async function seedCity(db: Db, now: Date): Promise<SeedResult> {
  const nothing: SeedResult = {
    seeded: false,
    accounts: 0,
    questions: 0,
    answers: 0,
    introductions: 0,
    messages: 0,
    orders: 0,
    reports: 0,
  };
  if (await isSeeded(db)) return nothing;

  const plan = planCity(now, await hashPassword(DEMO_PASSWORD));

  return db.transaction(async (tx) => {
    const claimed = await tx
      .insert(appMeta)
      .values({ key: SEEDED_KEY, value: now.toISOString(), updatedAt: now })
      .onConflictDoNothing()
      .returning({ key: appMeta.key });
    if (claimed.length === 0) return nothing;

    await inChunks(plan.users, (part) => tx.insert(users).values(part));
    await inChunks(plan.members, (part) => tx.insert(members).values(part));
    await inChunks(plan.photos, (part) => tx.insert(memberPhotos).values(part));
    await inChunks(plan.consents, (part) => tx.insert(consents).values(part));
    await inChunks(plan.directory, (part) => tx.insert(elitmusDirectory).values(part));
    await writeWorld(tx, plan.background);
    await inChunks(plan.namedQuestions, (part) => tx.insert(questions).values(part));
    await inChunks(plan.namedAnswers, (part) => tx.insert(answers).values(part));
    await inChunks(plan.reports, (part) => tx.insert(reports).values(part));
    // The named askers' questions are all past their first day (NAMED_QUESTION_AGES_DAYS).
    await drawOffers(tx, plan.background.questions, now);
    await tx.insert(appMeta).values([
      { key: EPOCH_KEY, value: plan.epoch.toISOString(), updatedAt: now },
      { key: SEED_KEY, value: String(CITY_SEED), updatedAt: now },
      { key: STEPS_KEY, value: String(BACKGROUND_STEPS), updatedAt: now },
    ]);

    return {
      seeded: true,
      accounts: plan.users.length,
      questions: plan.background.questions.length + plan.namedQuestions.length,
      answers: plan.background.answers.length + plan.namedAnswers.length,
      introductions: plan.background.introductions.length,
      messages: plan.background.messages.length,
      orders: plan.background.orders.length,
      reports: plan.reports.length,
    };
  });
}

/**
 * Moves the background city on to `now`: the whole steps that are fully in
 * the past and not yet written. The simulation is run to the last step
 * written and to the last step due, and only the difference is written: new
 * rows inserted, changed rows brought up to date. A background answer whose
 * question real members have filled in the meantime is left out (see
 * `rowsThatStillFit`). Returns how many steps were applied.
 *
 * Safe to call on every page load: with no step due it costs one read. The
 * step count is claimed inside the transaction that writes the rows, so two
 * calls at once cannot apply the same steps twice.
 */
export async function rollCity(db: Db, now: Date): Promise<number> {
  const world = await readWorld(db);
  if (world === null) return 0;
  const due = Math.floor((now.getTime() - world.epoch.getTime()) / (DEMO_STEP_HOURS * HOUR));
  if (due <= world.stepsDone) return 0;

  const { members: background } = backgroundCity(world.epoch, world.seed);
  const city = { members: background, epoch: world.epoch, seed: world.seed };
  const before = simulateCity({ ...city, steps: world.stepsDone });
  const after = simulateCity({ ...city, steps: due });
  const rolledFrom = endOfStep(world.epoch, world.stepsDone);
  // The roll runs before the product's clock jobs (see runEngine), so they
  // never act on a background that is behind; what they or anyone else
  // really changed since is kept (see writeWorld and rowsThatStillFit).
  const changes = differenceOf(before, after, rolledFrom);

  return db.transaction(async (tx) => {
    const claimed = await tx
      .update(appMeta)
      .set({ value: String(due), updatedAt: now })
      .where(and(eq(appMeta.key, STEPS_KEY), eq(appMeta.value, String(world.stepsDone))))
      .returning({ key: appMeta.key });
    if (claimed.length === 0) return 0;

    const fitting = await rowsThatStillFit(tx, changes, after, rolledFrom);
    await writeWorld(tx, fitting, { update: true });
    await drawOffers(tx, fitting.questions, now);

    // A lapse in these steps locks its answerer out, as the server's own lapse
    // would. Only introductions in the database count: one left out never happened.
    const touched = new Set(fitting.introductions.map((introduction) => introduction.answererId));
    const theirs = after.introductions.filter((introduction) => touched.has(introduction.answererId));
    const written = await storedIds(tx, introductions, theirs.map((introduction) => introduction.id));
    const lockouts = lockoutsFrom(theirs.filter((introduction) => written.has(introduction.id)), now);
    for (const answererId of touched) {
      // A member who is no longer active (paused, or suspended by the founder) is left as he is.
      await tx
        .update(members)
        .set({ lockedOutUntil: lockouts.get(answererId) ?? null })
        .where(and(eq(members.userId, answererId), eq(members.status, "active")));
    }
    return due - world.stepsDone;
  });
}

/**
 * The invented members as the background simulation sees them, rebuilt from
 * nothing but the epoch and the seed: the same people, ids and sign-up dates
 * every time, which is what lets rollCity work without reading the city back.
 * Exported so that tests can run the same simulation and compare.
 */
export function backgroundCity(
  epoch: Date,
  seed: number,
): { generated: GeneratedMember[]; members: WorldMember[]; joinedAt: Map<string, Date> } {
  const generated = generateCity({
    city: DEMO_CITY,
    ...GENERATED,
    seed,
    year: CITY_YEAR,
    reserved: {
      keys: [FOUNDER_KEY, ...PERSONAS.map((persona) => persona.key)],
      candidateIds: PERSONAS.map((persona) => persona.candidateId),
      firstNames: PERSONAS.map((persona) => persona.firstName),
    },
  });

  const joinedAt = new Map<string, Date>();
  const waiting = generated.filter((one) => !one.admitted);
  const apart = Math.floor((WAITING_SIGNED_UP_WITHIN_HOURS * 60) / Math.max(1, waiting.length));
  waiting.forEach((one, index) => {
    const minutes = Math.round((index + 0.5) * apart);
    joinedAt.set(one.key, new Date(epoch.getTime() - WAITING_SIGNED_UP_WITHIN_HOURS * HOUR + minutes * MINUTE));
  });
  // Askers who joined while the city ran, spread across its weeks, ending an hour before they end.
  const history = BACKGROUND_STEPS * DEMO_STEP_HOURS * 60 - 2 * 60;
  for (const one of generated) {
    if (!one.admitted) continue;
    if (one.role === "asker" && joinsWhileTheCityRuns(one.key)) {
      const minutes = 60 + (stableHash(`joined-later:${one.key}`) % history);
      joinedAt.set(one.key, new Date(epoch.getTime() + minutes * MINUTE));
      continue;
    }
    // On the day generate-city chose, at a time of day that differs from person to person.
    const minutes = 30 + (stableHash(`joined:${one.key}`) % 600);
    joinedAt.set(one.key, new Date(epoch.getTime() - one.joinedDaysAgo * DAY - minutes * MINUTE));
  }

  return {
    generated,
    members: generated.map((one) => toWorldMember(one, accountId(one.key), joinedAt.get(one.key) as Date)),
    joinedAt,
  };
}

// ======================================================================
// Who is in the city
// ======================================================================

const PERSONAS: readonly Persona[] = [...EVALUATORS, ...NAMED_ANSWERERS, ...NAMED_ASKERS];

/** Every seeded account's id follows from its key, so the city can be rebuilt in memory exactly. */
function accountId(key: string): string {
  return uuidFrom(createRandom(stableHash(`account:${key}`)));
}

type Profile = Persona & { joinedAt: Date; generated: boolean };

type Plan = {
  epoch: Date;
  users: (typeof users.$inferInsert)[];
  members: (typeof members.$inferInsert)[];
  photos: (typeof memberPhotos.$inferInsert)[];
  consents: (typeof consents.$inferInsert)[];
  directory: (typeof elitmusDirectory.$inferInsert)[];
  background: WorldRows;
  namedQuestions: (typeof questions.$inferInsert)[];
  namedAnswers: (typeof answers.$inferInsert)[];
  reports: (typeof reports.$inferInsert)[];
};

/** Everything the seed writes, worked out in memory. */
function planCity(now: Date, sharedHash: string): Plan {
  // The background ends at `now`, so the week before it holds exactly the questions the places were counted from.
  const end = new Date(Math.floor(now.getTime() / MINUTE) * MINUTE);
  const epoch = endOfStep(end, -BACKGROUND_STEPS);
  const city = backgroundCity(epoch, CITY_SEED);
  const background = simulateCity({ members: city.members, epoch, seed: CITY_SEED, steps: BACKGROUND_STEPS });

  const profiles = cityProfiles(city.generated, city.joinedAt, epoch, now);
  const ids = new Set([FOUNDER_KEY, ...profiles.map((profile) => profile.key)].map(accountId));
  if (ids.size !== profiles.length + 1) {
    throw new Error("Two demo accounts were given the same id. Change the way ids are made from keys.");
  }

  const sides = sideCounts(profiles);
  const waiting = new Set([...city.generated.filter((one) => !one.admitted).map((one) => one.key), "vikram"]);
  const codes = memberCodes([FOUNDER_KEY, ...profiles.map((profile) => profile.key)]);
  const lockouts = lockoutsFrom(background.introductions, now);

  const plan: Plan = {
    epoch,
    users: [
      {
        id: accountId(FOUNDER_KEY),
        email: demoEmail(FOUNDER_KEY),
        passwordHash: sharedHash,
        displayName: "Founder",
        role: "founder",
        isDemo: true,
        createdAt: new Date(epoch.getTime() - JOINED_DAYS_BEFORE_EPOCH.founder * DAY),
      },
    ],
    members: [],
    photos: [],
    consents: [],
    directory: [],
    background,
    namedQuestions: [],
    namedAnswers: [],
    reports: [],
  };

  for (const profile of profiles) {
    const id = accountId(profile.key);
    const joinedAt = profile.joinedAt;
    const roles = rolesFor(profile, sides(profile));
    plan.users.push({
      id,
      email: demoEmail(profile.key),
      passwordHash: profile.generated ? NO_PASSWORD : sharedHash,
      displayName: profile.firstName,
      role: "member",
      isDemo: true,
      createdAt: new Date(joinedAt.getTime() - 15 * MINUTE),
    });
    plan.members.push({
      userId: id,
      memberCode: codes.get(profile.key) as string,
      gender: profile.gender,
      seeking: profile.seeking,
      birthYear: profile.birthYear,
      city: DEMO_CITY,
      homeState: profile.homeState,
      languages: profile.languages,
      intent: profile.intent,
      roleTitle: profile.roleTitle,
      degree: profile.degree,
      college: profile.college,
      gradYear: profile.gradYear,
      showCollege: profile.showCollege,
      employer: profile.employer,
      aboutWeekend: profile.aboutWeekend,
      aboutSurprise: profile.aboutSurprise,
      aboutLookingFor: profile.aboutLookingFor,
      verification: "elitmus",
      verifiedAt: new Date(joinedAt.getTime() + 20 * MINUTE),
      singleDeclaredAt: new Date(joinedAt.getTime() + 10 * MINUTE),
      canAsk: roles.canAsk,
      canAnswer: roles.canAnswer,
      admittedAt: roles.canAnswer && !waiting.has(profile.key) ? new Date(joinedAt.getTime() + 30 * MINUTE) : null,
      status: "active",
      lockedOutUntil: lockouts.get(id) ?? null,
      hiddenPendingReview: false,
      hideFromCollege: false,
      hideFromEmployer: false,
      hideFromHomeState: false,
      createdAt: joinedAt,
    });
    plan.photos.push({
      userId: id,
      contentType: "image/svg+xml",
      data: monogramAvatar(profile.firstName, profile.key),
      updatedAt: joinedAt,
    });
    plan.consents.push(...consentsAtJoining(id, profile));
    plan.directory.push({
      candidateId: profile.candidateId,
      email: demoEmail(profile.key),
      fullName: `${profile.firstName} ${SURNAMES[stableHash(`surname:${profile.key}`) % SURNAMES.length]}`,
      college: profile.college,
      degree: profile.degree,
      gradYear: profile.gradYear,
      claimedBy: id,
    });
  }
  plan.consents.push(...consentsWithdrawnLater(profiles.filter((profile) => profile.generated), now));

  // The background a week and a half ahead, so that no invented answer to a
  // named asker's question crowds an answer the background will write later.
  const ahead = simulateCity({ members: city.members, epoch, seed: CITY_SEED, steps: BACKGROUND_STEPS + 15 });
  const named = namedAskersQuestions(now, ahead, city.members);
  plan.namedQuestions = named.questions;
  plan.namedAnswers = named.answers;
  plan.reports = reportsBetween(background, now);
  return plan;
}

/** The hand-written and the invented members, each with a sign-up date. */
function cityProfiles(
  generated: readonly GeneratedMember[],
  generatedJoinedAt: ReadonlyMap<string, Date>,
  epoch: Date,
  now: Date,
): Profile[] {
  const beforeEpoch = (days: number, hours: number) => new Date(epoch.getTime() - days * DAY - hours * HOUR);
  const evaluatorJoined: Record<string, Date> = {
    ananya: new Date(now.getTime() - ANANYA_JOINED_DAYS_AGO * DAY),
    meera: beforeEpoch(JOINED_DAYS_BEFORE_EPOCH.meera, 3),
    rohit: beforeEpoch(JOINED_DAYS_BEFORE_EPOCH.rohit, 5),
    imran: beforeEpoch(JOINED_DAYS_BEFORE_EPOCH.imran, 7),
    vikram: vikramJoinedAt(generated, generatedJoinedAt),
  };

  const profiles: Profile[] = [];
  for (const persona of EVALUATORS) {
    profiles.push({ ...persona, joinedAt: evaluatorJoined[persona.key], generated: false });
  }
  NAMED_ANSWERERS.forEach((persona, index) => {
    const days = JOINED_DAYS_BEFORE_EPOCH.firstNamedAnswerer - index;
    profiles.push({ ...persona, joinedAt: beforeEpoch(days, 2), generated: false });
  });
  NAMED_ASKERS.forEach((persona, index) => {
    const days = JOINED_DAYS_BEFORE_EPOCH.firstNamedAsker - NAMED_ASKERS_JOINED_DAYS_APART * index;
    profiles.push({ ...persona, joinedAt: beforeEpoch(days, 4), generated: false });
  });
  for (const one of generated) {
    profiles.push({ ...one, joinedAt: generatedJoinedAt.get(one.key) as Date, generated: true });
  }
  return profiles;
}

/** Halfway between the invented members just ahead of and just behind his place in the queue. */
function vikramJoinedAt(generated: readonly GeneratedMember[], joinedAt: ReadonlyMap<string, Date>): Date {
  const queue = generated
    .filter((one) => !one.admitted)
    .map((one) => (joinedAt.get(one.key) as Date).getTime())
    .sort((a, b) => a - b);
  const ahead = queue[Math.min(VIKRAM_IN_QUEUE - 2, queue.length - 1)];
  const behind = queue[Math.min(VIKRAM_IN_QUEUE - 1, queue.length - 1)];
  return new Date(Math.floor((ahead + behind) / 2 / MINUTE) * MINUTE);
}

/** The counts rolesFor needs: members on each side of the city's pool. */
function sideCounts(profiles: readonly Profile[]): (person: Profile) => { ownSide: number; otherSide: number } {
  const women = profiles.filter((profile) => poolSide(profile) === "women_seeking_men").length;
  const men = profiles.filter((profile) => poolSide(profile) === "men_seeking_women").length;
  return (person) => {
    const isWoman = poolSide(person) === "women_seeking_men";
    return { ownSide: isWoman ? women : men, otherSide: isWoman ? men : women };
  };
}

/** A member code for every key: unique, and the same every time the city is seeded. */
function memberCodes(keys: readonly string[]): Map<string, string> {
  const given = new Set<string>();
  const codes = new Map<string, string>();
  for (const key of keys) {
    const random = createRandom(stableHash(`code:${key}`));
    let code: string;
    do {
      code = `SW-${Array.from({ length: CODE_LENGTH }, () => random.pick(CODE_ALPHABET)).join("")}`;
    } while (given.has(code));
    given.add(code);
    codes.set(key, code);
  }
  return codes;
}

function wantsNews(key: string): boolean {
  return (stableHash(`news:${key}`) % 100) / 100 < SHARE_WANTING_NEWS;
}

/** One answer for every item a member is asked about, given in the minutes before the profile was started. */
function consentsAtJoining(userId: string, profile: Profile): (typeof consents.$inferInsert)[] {
  return CONSENT_ITEMS.map((item, index) => ({
    userId,
    item: item.id,
    granted: item.id === "email:product_news" ? wantsNews(profile.key) : true,
    noticeVersion: NOTICE_VERSION,
    at: new Date(profile.joinedAt.getTime() - (CONSENT_ITEMS.length - index) * MINUTE),
  }));
}

/** A few invented members who agreed to product news have since taken it back. */
function consentsWithdrawnLater(generated: readonly Profile[], now: Date): (typeof consents.$inferInsert)[] {
  const random = createRandom(CITY_SEED * 10 + STREAM.withdrawals);
  return random
    .shuffle(generated.filter((profile) => wantsNews(profile.key)))
    .slice(0, CONSENTS_WITHDRAWN)
    .map((profile) => {
      const joined = profile.joinedAt.getTime();
      const hoursSince = Math.floor((now.getTime() - joined) / HOUR);
      return {
        userId: accountId(profile.key),
        item: "email:product_news",
        granted: false,
        noticeVersion: NOTICE_VERSION,
        at: new Date(joined + random.int(1, Math.max(1, hoursSince - 1)) * HOUR),
      };
    });
}

/** Who is locked out at `now` for leaving one of these introductions to lapse, and until when. */
function lockoutsFrom(introductionRows: readonly IntroductionRow[], now: Date): Map<string, Date> {
  const until = new Map<string, Date>();
  for (const introduction of introductionRows) {
    if (introduction.status !== "lapsed" || introduction.endedAt === null) continue;
    const end = new Date(introduction.endedAt.getTime() + NO_RESPONSE_LOCKOUT_DAYS * DAY);
    const known = until.get(introduction.answererId);
    if (end > now && (!known || end > known)) until.set(introduction.answererId, end);
  }
  return until;
}

// ======================================================================
// The named askers' open questions
// ======================================================================

type NamedRows = { questions: (typeof questions.$inferInsert)[]; answers: (typeof answers.$inferInsert)[] };

/**
 * Each named asker holds one open question from her card, posted at some
 * point in the last week, with a few answers from invented members and places
 * left for real members. The invented answers obey the rules the background
 * obeys: each writer had a place, was free to answer then (no other answer of
 * his within a week either side, nobody waiting for his response, no lockout)
 * and passes her filters.
 */
function namedAskersQuestions(now: Date, ahead: WorldRows, background: readonly WorldMember[]): NamedRows {
  const random = createRandom(CITY_SEED * 10 + STREAM.namedQuestions);
  const answeredAt = new Map<string, number[]>();
  for (const answer of ahead.answers) {
    answeredAt.set(answer.answererId, [...(answeredAt.get(answer.answererId) ?? []), answer.createdAt.getTime()]);
  }
  const isFree = (answererId: string, at: number): boolean => {
    if ((answeredAt.get(answererId) ?? []).some((other) => Math.abs(other - at) < WEEK_DAYS * DAY)) return false;
    return !ahead.introductions.some((offer) => {
      if (offer.answererId !== answererId) return false;
      const made = offer.createdAt.getTime();
      const settled = (offer.respondedAt ?? offer.endedAt)?.getTime() ?? Infinity;
      const awaitingHim = made <= at && at < settled;
      const lapsedAt = offer.status === "lapsed" ? offer.endedAt?.getTime() : undefined;
      const lockedOut = lapsedAt !== undefined && lapsedAt <= at && at < lapsedAt + NO_RESPONSE_LOCKOUT_DAYS * DAY;
      return awaitingHim || lockedOut;
    });
  };

  const withAPlace = background.filter((one) => one.role === "answerer" && one.admitted);
  const written: NamedRows = { questions: [], answers: [] };

  NAMED_ASKERS.forEach((persona, index) => {
    const card = findCard(persona.question.cardId);
    const bank = ANSWER_BANK[persona.question.cardId];
    if (!card || !bank) throw new Error(`The card "${persona.question.cardId}" has no text or no answers.`);
    const ageDays = NAMED_QUESTION_AGES_DAYS[index % NAMED_QUESTION_AGES_DAYS.length];
    const openedAt = new Date(Math.floor((now.getTime() - ageDays * DAY) / MINUTE) * MINUTE);
    const filters: WhoMayAnswer = {
      ...defaultAgeRange(ageFrom(persona.birthYear, openedAt)),
      intents: [],
      requireSharedLanguage: false,
      requireSameHomeState: false,
    };
    const questionId = uuidFrom(random);
    written.questions.push({
      id: questionId,
      askerId: accountId(persona.key),
      city: DEMO_CITY,
      cardId: card.id,
      text: card.text,
      minAge: filters.minAge,
      maxAge: filters.maxAge,
      intents: [],
      requireSharedLanguage: false,
      requireSameHomeState: false,
      showLanguagesInStub: index % 3 === 0,
      status: "open",
      openedAt,
      closedAt: null,
    });

    // An older question has had time for more answers; every one keeps places free.
    const wanted = Math.min(ANSWERS_PER_QUESTION - NAMED_PLACES_KEPT_FREE, 2 + Math.floor(ageDays * 0.75));
    const texts = random.shuffle(Object.values(bank));
    const arrivals = NAMED_ANSWER_AFTER_HOURS.map((hours) => openedAt.getTime() + hours * HOUR + random.int(0, 40) * MINUTE)
      .filter((at) => at <= now.getTime() - 20 * MINUTE)
      .slice(0, wanted);

    arrivals.forEach((at, position) => {
      const when = new Date(at);
      const asker = askerFacts(persona, when);
      const able = withAPlace.filter(
        (one) =>
          one.joinedAt.getTime() <= at &&
          isFree(one.id, at) &&
          isEligible({ ...one, age: ageFrom(one.birthYear, when) }, asker, filters),
      );
      if (able.length === 0) return;
      const writer = random.pick(able);
      answeredAt.set(writer.id, [...(answeredAt.get(writer.id) ?? []), at]);

      const entry = texts[position];
      const read = at <= now.getTime() - DAY && random.chance(NAMED_SHARE_READ);
      const readAfter = random.int(NAMED_READ_AFTER_HOURS.min * 60, NAMED_READ_AFTER_HOURS.max * 60) * MINUTE;
      const readAt = read ? new Date(Math.min(at + readAfter, now.getTime() - HOUR)) : null;
      const decision: Decision | null = read ? (random.chance(NAMED_SHARE_KEPT) ? "keep" : "pass") : null;
      const tags: AnswerTag[] = read && random.chance(NAMED_SHARE_TAGGED) ? [entry.quality] : [];
      written.answers.push({
        id: uuidFrom(random),
        questionId,
        answererId: writer.id,
        text: entry.text,
        pasted: entry.pasted === true,
        createdAt: when,
        readAt,
        decision,
        decidedAt: readAt,
        tags,
        followupText: null,
        followupAskedAt: null,
        followupReply: null,
        followupRepliedAt: null,
        slotReturnedAt: null,
      });
    });
  });
  return written;
}

function askerFacts(persona: AskerPersona, at: Date): PersonFacts {
  return {
    id: accountId(persona.key),
    gender: persona.gender,
    seeking: persona.seeking,
    age: ageFrom(persona.birthYear, at),
    city: DEMO_CITY,
    intent: persona.intent,
    languages: persona.languages,
    homeState: persona.homeState,
    college: persona.college,
    employer: persona.employer,
    hideFromCollege: false,
    hideFromEmployer: false,
    hideFromHomeState: false,
  };
}

// ======================================================================
// Reports for the founder's moderation queue
// ======================================================================

type ReportPlan = {
  category: ReportCategory;
  status: ReportStatus;
  action: ReportAction | null;
  /** Who complained: the one who asked, or the one who answered. */
  by: "asker" | "answerer";
  details: string;
  hoursAgo: number;
};

/**
 * A handful of complaints between invented members, in every state the queue
 * can show. None is of a kind that hides its subject automatically, so the
 * city's numbers stay as they are.
 */
const REPORTS: readonly ReportPlan[] = [
  {
    category: "harassment",
    status: "open",
    action: null,
    by: "asker",
    details: "He kept pushing to move to another app after I said I would rather stay here.",
    hoursAgo: 9,
  },
  {
    category: "attached",
    status: "open",
    action: null,
    by: "asker",
    details: "He mentioned his fiancee in passing. I may have misunderstood, but it should be checked.",
    hoursAgo: 20,
  },
  {
    category: "asked_for_money",
    status: "acknowledged",
    action: null,
    by: "asker",
    details: "On the second day he asked whether I could lend him money for a family emergency.",
    hoursAgo: 40,
  },
  {
    category: "harassment",
    status: "resolved",
    action: "warned",
    by: "asker",
    details: "Rude messages after I said I was not ready to meet this week.",
    hoursAgo: 120,
  },
  {
    category: "other",
    status: "resolved",
    action: "dismissed",
    by: "answerer",
    details: "Her replies felt copied from somewhere. On a second read they seem genuine.",
    hoursAgo: 150,
  },
];

/** Each complaint is about a conversation under way when it was made, between two people not reported before. */
function reportsBetween(background: WorldRows, now: Date): (typeof reports.$inferInsert)[] {
  const random = createRandom(CITY_SEED * 10 + STREAM.reports);
  const used = new Set<string>();
  const written: (typeof reports.$inferInsert)[] = [];
  for (const plan of REPORTS) {
    const at = now.getTime() - plan.hoursAgo * HOUR;
    const candidates = background.introductions.filter(
      (one) =>
        one.feeBasis !== null &&
        one.respondedAt !== null &&
        one.respondedAt.getTime() <= at - 6 * HOUR &&
        (one.endedAt === null || one.endedAt.getTime() > at) &&
        !used.has(one.askerId) &&
        !used.has(one.answererId),
    );
    if (candidates.length === 0) continue;
    const introduction = random.pick(candidates);
    used.add(introduction.askerId);
    used.add(introduction.answererId);
    const reporterId = plan.by === "asker" ? introduction.askerId : introduction.answererId;
    const subjectId = plan.by === "asker" ? introduction.answererId : introduction.askerId;
    written.push({
      id: uuidFrom(random),
      reporterId,
      subjectId,
      subjectRef: subjectRefFor(subjectId),
      introductionId: introduction.id,
      category: plan.category,
      details: plan.details,
      status: plan.status,
      action: plan.action,
      createdAt: new Date(at),
      acknowledgedAt: plan.status === "open" ? null : new Date(at + 3 * HOUR),
      resolvedAt: plan.status === "resolved" ? new Date(at + 26 * HOUR) : null,
    });
  }
  return written;
}

// ======================================================================
// Reading and writing
// ======================================================================

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function readWorld(db: Db): Promise<{ epoch: Date; seed: number; stepsDone: number } | null> {
  const rows = await db
    .select({ key: appMeta.key, value: appMeta.value })
    .from(appMeta)
    .where(inArray(appMeta.key, [EPOCH_KEY, SEED_KEY, STEPS_KEY]));
  const value = new Map(rows.map((row) => [row.key, row.value]));
  const epoch = new Date(value.get(EPOCH_KEY) ?? Number.NaN);
  const seed = Number(value.get(SEED_KEY));
  const stepsDone = Number(value.get(STEPS_KEY));
  if (Number.isNaN(epoch.getTime()) || !Number.isInteger(seed) || !Number.isInteger(stepsDone)) return null;
  return { epoch, seed, stepsDone };
}

/**
 * What changed between two runs of the simulation: rows that are new, and
 * rows with any column changed. Messages and profile views are only ever
 * added, so the new ones are those dated after the earlier run ended.
 */
function differenceOf(before: WorldRows, after: WorldRows, beforeEnded: Date): WorldRows {
  const changed = <T extends { id: string }>(old: readonly T[], next: readonly T[]): T[] => {
    const earlier = new Map(old.map((row) => [row.id, JSON.stringify(row)]));
    return next.filter((row) => earlier.get(row.id) !== JSON.stringify(row));
  };
  const cutoff = beforeEnded.getTime();
  return {
    questions: changed(before.questions, after.questions),
    answers: changed(before.answers, after.answers),
    introductions: changed(before.introductions, after.introductions),
    orders: changed(before.orders, after.orders),
    messages: after.messages.filter((row) => row.createdAt.getTime() > cutoff),
    profileViews: after.profileViews.filter((row) => row.at.getTime() > cutoff),
  };
}

/**
 * The rows of a roll that can still be written.
 *
 * The simulation leaves one place on every background question for real
 * members, but it cannot see them, and two or three may come. So a background
 * answer due in this roll goes in only while its question has room, as
 * submitAnswer would allow; one that finds the question full is left out,
 * and so is everything that hangs from it: her introduction, its messages
 * and its order, and her look at his profile while she read it. Whether a row
 * was written by an earlier roll is read from the database, not from the
 * simulation, so a row left out once stays out in every later roll.
 *
 * The same goes for what has really moved on: a new answer from someone who
 * is no longer active (he could not have written it), and a message or an
 * order dated after its introduction really ended.
 */
async function rowsThatStillFit(tx: Tx, changes: WorldRows, after: WorldRows, rolledFrom: Date): Promise<WorldRows> {
  const viewed = changes.profileViews.map(answerBeingRead(after));
  const stored = await storedIds(tx, answers, [
    ...changes.answers.map((answer) => answer.id),
    ...changes.introductions.map((introduction) => introduction.answerId),
    ...viewed.flatMap((answerId) => answerId ?? []),
  ]);
  const arriving = changes.answers.filter((answer) => !stored.has(answer.id) && answer.createdAt > rolledFrom);
  const active = await activeMembers(tx, arriving.map((answer) => answer.answererId));
  const admitted = await answersWithRoom(
    tx,
    arriving.filter((answer) => active.has(answer.answererId)),
  );
  const isWritten = (answerId: string) => stored.has(answerId) || admitted.has(answerId);

  const keptIntroductions = changes.introductions.filter((introduction) => isWritten(introduction.answerId));
  const endings = await storedEndings(
    tx,
    [...changes.messages, ...changes.orders].flatMap((row) => row.introductionId ?? []),
  );
  for (const introduction of keptIntroductions) {
    if (!endings.has(introduction.id)) endings.set(introduction.id, null);
  }
  // A row hangs from an introduction that is there, and is not dated after it really ended.
  const fitsItsIntroduction = (introductionId: string | null, at: Date) => {
    if (introductionId === null) return true;
    if (!endings.has(introductionId)) return false;
    const endedAt = endings.get(introductionId) ?? null;
    return endedAt === null || at <= endedAt;
  };

  return {
    questions: changes.questions,
    answers: changes.answers.filter((answer) => isWritten(answer.id)),
    introductions: keptIntroductions,
    messages: changes.messages.filter((message) => fitsItsIntroduction(message.introductionId, message.createdAt)),
    orders: changes.orders.filter((order) => fitsItsIntroduction(order.introductionId, order.createdAt)),
    profileViews: changes.profileViews.filter((_, index) => {
      const answerId = viewed[index];
      return answerId === undefined || isWritten(answerId);
    }),
  };
}

/**
 * Of the background answers arriving in this roll, those that find a place:
 * taken in the order they were written, while their question holds fewer than
 * ANSWERS_PER_QUESTION answers, whoever wrote them. The questions are locked
 * first, as submitAnswer locks them, so that a real member's answer cannot
 * slip in between the count and the write.
 */
async function answersWithRoom(tx: Tx, arriving: readonly AnswerRow[]): Promise<Set<string>> {
  const questionIds = [...new Set(arriving.map((answer) => answer.questionId))];
  if (questionIds.length === 0) return new Set();
  await tx.select({ id: questions.id }).from(questions).where(inArray(questions.id, questionIds)).for("update");
  const counted = await tx
    .select({ questionId: answers.questionId, taken: count() })
    .from(answers)
    .where(inArray(answers.questionId, questionIds))
    .groupBy(answers.questionId);
  const taken = new Map(counted.map((row) => [row.questionId, row.taken]));

  const admitted = new Set<string>();
  for (const answer of [...arriving].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const soFar = taken.get(answer.questionId) ?? 0;
    if (soFar >= ANSWERS_PER_QUESTION) continue;
    taken.set(answer.questionId, soFar + 1);
    admitted.add(answer.id);
  }
  return admitted;
}

/**
 * The answer she was reading when she looked at a profile. In the simulation
 * an asker opens a profile only while reading an answer from its owner, so
 * each look belongs to his latest answer to her by then. Undefined for a look
 * with no such answer, which the simulation never makes.
 */
function answerBeingRead(rows: WorldRows): (view: ProfileViewRow) => string | undefined {
  const askerOf = new Map(rows.questions.map((question) => [question.id, question.askerId]));
  const byPair = new Map<string, AnswerRow[]>();
  for (const answer of rows.answers) {
    const pair = `${askerOf.get(answer.questionId)}:${answer.answererId}`;
    const theirs = byPair.get(pair);
    if (theirs) theirs.push(answer);
    else byPair.set(pair, [answer]);
  }
  return (view) => {
    let latest: AnswerRow | undefined;
    for (const answer of byPair.get(`${view.viewerId}:${view.subjectId}`) ?? []) {
      if (answer.createdAt <= view.at && (latest === undefined || answer.createdAt >= latest.createdAt)) latest = answer;
    }
    return latest?.id;
  };
}

/**
 * The fair draw for the questions among these that are still in their first
 * hours at `now`, by the very rule a real question gets when it is posted
 * (postQuestion): of everyone who may answer, the FAIR_DRAW_SIZE whose
 * answers were read least in the lookback period before it opened. Without
 * offers a question is hidden from every answerer until the draw's hours are
 * over, which for a background question would mean its whole first day.
 */
async function drawOffers(tx: Tx, rows: readonly QuestionRow[], now: Date): Promise<void> {
  for (const question of rows) {
    if (question.status !== "open" || addHours(question.openedAt, FAIR_DRAW_HOURS) <= now) continue;
    const asker = await findMember(tx, question.askerId);
    if (!asker) continue;
    const filters: WhoMayAnswer = {
      minAge: question.minAge,
      maxAge: question.maxAge,
      intents: question.intents,
      requireSharedLanguage: question.requireSharedLanguage,
      requireSameHomeState: question.requireSameHomeState,
    };
    const candidates = await eligibleAnswerers(tx, asker, filters, question.openedAt);
    const reads = await readsBefore(tx, question.openedAt);
    const offered = fairDraw(
      candidates.map((candidate) => ({ id: candidate.userId, recentReads: reads.get(candidate.userId) ?? 0 })),
      question.id,
      FAIR_DRAW_SIZE,
    );
    if (offered.length === 0) continue;
    await tx
      .insert(questionOffers)
      .values(offered.map((memberId) => ({ questionId: question.id, memberId })))
      .onConflictDoNothing();
  }
}

/** For each member, how many of their answers were read in the fair draw's lookback period before this moment. */
async function readsBefore(tx: Tx, at: Date): Promise<Map<string, number>> {
  const rows = await tx
    .select({ answererId: answers.answererId, n: count() })
    .from(answers)
    .where(and(gt(answers.readAt, addDays(at, -FAIR_DRAW_LOOKBACK_DAYS)), lte(answers.readAt, at)))
    .groupBy(answers.answererId);
  return new Map(rows.map((row) => [row.answererId, row.n]));
}

/** Which of these members are active and on show, as anyone who writes an answer must be. */
async function activeMembers(tx: Tx, ids: readonly string[]): Promise<Set<string>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Set();
  const rows = await tx
    .select({ userId: members.userId })
    .from(members)
    .where(and(inArray(members.userId, wanted), eq(members.status, "active"), eq(members.hiddenPendingReview, false)));
  return new Set(rows.map((row) => row.userId));
}

/** For each of these introductions that is stored, when it ended (null while it has not). */
async function storedEndings(tx: Tx, ids: readonly string[]): Promise<Map<string, Date | null>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Map();
  const rows = await tx
    .select({ id: introductions.id, endedAt: introductions.endedAt })
    .from(introductions)
    .where(inArray(introductions.id, wanted));
  return new Map(rows.map((row) => [row.id, row.endedAt]));
}

/** Which of these ids are rows of the table already. */
async function storedIds(
  tx: Tx,
  table: typeof answers | typeof introductions,
  ids: readonly string[],
): Promise<Set<string>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Set();
  const rows = await tx.select({ id: table.id }).from(table).where(inArray(table.id, wanted));
  return new Set(rows.map((row) => row.id));
}

/**
 * Writes background rows in the order their foreign keys need. When rolling,
 * a row that is already there is brought up to the simulation's latest
 * state, with two exceptions where the database knows better: an
 * introduction that has really ended (a block, a suspension, a withdrawal
 * the simulation never planned) stays ended, and an order that has really
 * been refunded (an upheld report) stays refunded. Their own ending and their
 * own refund, which the simulation wrote in an earlier roll, are not
 * exceptions: those rows go on following it, a "we met" for instance.
 */
async function writeWorld(tx: Tx, rows: WorldRows, options: { update: boolean } = { update: false }): Promise<void> {
  const { update } = options;
  await inChunks(rows.questions, (part) => {
    const insert = tx.insert(questions).values(part);
    return update ? insert.onConflictDoUpdate({ target: questions.id, set: excludedValues(questions, "id") }) : insert;
  });
  await inChunks(rows.answers, (part) => {
    const insert = tx.insert(answers).values(part);
    return update ? insert.onConflictDoUpdate({ target: answers.id, set: excludedValues(answers, "id") }) : insert;
  });
  await inChunks(rows.introductions, (part) => {
    const insert = tx.insert(introductions).values(part);
    return update
      ? insert.onConflictDoUpdate({
          target: introductions.id,
          set: excludedValues(introductions, "id"),
          setWhere: sql`${introductions.endedAt} is null or (${introductions.status} = excluded.status and ${introductions.endedAt} = excluded.ended_at)`,
        })
      : insert;
  });
  await inChunks(rows.orders, (part) => {
    const insert = tx.insert(orders).values(part);
    return update
      ? insert.onConflictDoUpdate({
          target: orders.id,
          set: excludedValues(orders, "id"),
          setWhere: sql`${orders.status} <> 'refunded' or ${orders.refundedAt} = excluded.refunded_at`,
        })
      : insert;
  });
  await inChunks(rows.messages, (part) => tx.insert(messages).values(part));
  await inChunks(rows.profileViews, (part) => tx.insert(profileViews).values(part));
}

/** "Every column but the key takes the value this insert tried to write", for an upsert. */
function excludedValues<T extends PgTable>(
  table: T,
  key: keyof T["_"]["columns"],
): Partial<Record<keyof T["_"]["columns"], SQL>> {
  const set: Partial<Record<keyof T["_"]["columns"], SQL>> = {};
  for (const [name, column] of Object.entries(getTableColumns(table))) {
    if (name === key) continue;
    set[name as keyof T["_"]["columns"]] = sql`excluded.${sql.identifier(column.name)}`;
  }
  return set;
}

async function inChunks<T>(rows: readonly T[], write: (part: T[]) => PromiseLike<unknown>): Promise<void> {
  for (let start = 0; start < rows.length; start += CHUNK_ROWS) {
    await write(rows.slice(start, start + CHUNK_ROWS));
  }
}
