import { LANGUAGES, type Intent } from "@/config/options";

import {
  ABOUT_LOOKING_FOR,
  ABOUT_SURPRISE,
  ABOUT_WEEKEND,
  BRANCHES,
  COLLEGES,
  EARLY_ROLE_MAX_YEARS,
  EMPLOYERS,
  MEN_NAMES,
  ROLES_ANY,
  ROLES_EARLY,
  ROLES_SENIOR,
  SENIOR_ROLE_MIN_YEARS,
  STATE_PROFILES,
  WOMEN_NAMES,
  type College,
  type NameEntry,
  type StateProfile,
} from "./city-data";
import { createRandom, type Random } from "./random";

/**
 * Invents the people of the demo city.
 *
 * A reviewer has five minutes and no other members to meet, so the city is
 * filled with invented ones. This file only decides who they are. It touches
 * no database and no clock: it returns a plain list, and another module turns
 * that list into rows. Every choice comes from one seeded random number
 * generator, so the same options always give exactly the same people.
 */

export type GeneratedMember = {
  /** A short stable name for this person within the demo, for example "f-001". */
  key: string;
  firstName: string;
  email: string;
  gender: "woman" | "man";
  seeking: "men" | "women";
  birthYear: number;
  city: string;
  homeState: string;
  languages: string[];
  intent: Intent;
  roleTitle: string;
  employer: string;
  college: string;
  degree: string;
  gradYear: number;
  showCollege: boolean;
  aboutWeekend: string;
  aboutSurprise: string;
  aboutLookingFor: string;
  /** The seven-digit id this person would have in the simulated eLitmus directory. */
  candidateId: string;
  role: "asker" | "answerer";
  /** False only for answerers who are waiting for a place. Askers never wait, so theirs is always true. */
  admitted: boolean;
  joinedDaysAgo: number;
};

export type CityOptions = {
  city: string;
  askers: number;
  answerers: number;
  /** How many of the answerers are still waiting for a place. */
  waiting: number;
  seed: number;
  /** The year the ages are worked out in. Passed in, never read from the clock. */
  year: number;
  /**
   * Keys and candidate ids already used by the hand-written personas, which
   * must not be given out again. Their first names may be listed too, so that
   * a reviewer never reads answers from two different people called Rohit.
   */
  reserved?: { keys: string[]; candidateIds: string[]; firstNames?: string[] };
};

/** Demo addresses end in ".example", a domain reserved so that it can never receive mail. */
const EMAIL_DOMAIN = "demo.sawaal.example";

/** What differs between the two sides of the city. */
type Side = {
  role: "asker" | "answerer";
  gender: "woman" | "man";
  seeking: "men" | "women";
  keyPrefix: string;
  names: readonly NameEntry[];
  minAge: number;
  maxAge: number;
  /**
   * The graduating batches invited, as years before the current year.
   * With the year 2026 the askers' 0 to 6 means the batches of 2026 back to
   * 2020, and the answerers' 3 to 10 means 2023 back to 2016.
   */
  newestBatchYearsAgo: number;
  oldestBatchYearsAgo: number;
};

/**
 * Women mostly choose men a few years older than themselves, so the two sides
 * are invited from different batches: askers from the seven newest, answerers
 * from eight older ones. Each new graduating batch then refills the asking side.
 */
const ASKERS: Side = {
  role: "asker",
  gender: "woman",
  seeking: "men",
  keyPrefix: "f",
  names: WOMEN_NAMES,
  minAge: 21,
  maxAge: 28,
  newestBatchYearsAgo: 0,
  oldestBatchYearsAgo: 6,
};

const ANSWERERS: Side = {
  role: "answerer",
  gender: "man",
  seeking: "women",
  keyPrefix: "m",
  names: MEN_NAMES,
  minAge: 24,
  maxAge: 32,
  newestBatchYearsAgo: 3,
  oldestBatchYearsAgo: 10,
};

/** The age at which people finish a four-year degree, with how common each is. */
const GRADUATION_AGES: readonly (readonly [number, number])[] = [
  [21, 2],
  [22, 5],
  [23, 2],
];

/** What members say they are looking for, in the proportions the demo shows. */
const INTENT_MIX: readonly (readonly [Intent, number])[] = [
  ["long_term", 55],
  ["marriage_soon", 25],
  ["open", 20],
];

/** The share of members who choose to show their college on their profile. */
const SHARE_SHOWING_COLLEGE = 0.6;

/** Most people choose a college in the state they grew up in; the rest look across the country. */
const SHARE_STUDYING_IN_HOME_STATE = 0.75;

/** Members with a place joined between this many days ago... */
const JOINED_DAYS_AGO_MIN = 3;
const JOINED_DAYS_AGO_MAX = 60;
/** ...and those still waiting all joined more recently than that, because places are given in sign-up order. */
const WAITING_JOINED_DAYS_AGO_MAX = 2;

const KEY_DIGITS = 3;

export function generateCity(options: CityOptions): GeneratedMember[] {
  const random = createRandom(options.seed);
  const takenKeys = new Set(options.reserved?.keys ?? []);
  const takenCandidateIds = new Set(options.reserved?.candidateIds ?? []);

  /** The next unused key on one side: "f-001", "f-002" and so on, stepping over any that are reserved. */
  const counters = new Map<string, number>();
  function nextKey(prefix: string): string {
    let number = counters.get(prefix) ?? 0;
    let key: string;
    do {
      number += 1;
      key = `${prefix}-${String(number).padStart(KEY_DIGITS, "0")}`;
    } while (takenKeys.has(key));
    counters.set(prefix, number);
    takenKeys.add(key);
    return key;
  }

  /** Seven digits, never starting with zero, and never one that is already in use. */
  function nextCandidateId(): string {
    let id: string;
    do {
      id = String(random.int(1_000_000, 9_999_999));
    } while (takenCandidateIds.has(id));
    takenCandidateIds.add(id);
    return id;
  }

  /**
   * A name that is common in the member's home state. Among those, the names
   * given out least so far are preferred, so that a list of eighty names is
   * spread evenly and the city is not full of people called Rahul.
   */
  const timesUsed = new Map<string, number>();
  const namesToAvoid = new Set(options.reserved?.firstNames ?? []);
  function nextName(names: readonly NameEntry[], home: StateProfile): NameEntry {
    const fromHome = names.filter((entry) => entry.states.includes(home.state));
    const free = fromHome.filter((entry) => !namesToAvoid.has(entry.name));
    // If every name from a state were reserved, repeating one is better than having nobody from that state.
    const local = free.length > 0 ? free : fromHome;
    const fewest = Math.min(...local.map((entry) => timesUsed.get(entry.name) ?? 0));
    const name = random.pick(local.filter((entry) => (timesUsed.get(entry.name) ?? 0) === fewest));
    timesUsed.set(name.name, fewest + 1);
    return name;
  }

  function invent(side: Side, admitted: boolean): GeneratedMember {
    const key = nextKey(side.keyPrefix);

    // Home state first, because the name and the languages both follow from it.
    const home = random.pickWeighted(STATE_PROFILES.map((profile) => [profile, profile.weight] as const));
    const name = nextName(side.names, home);
    const { birthYear, gradYear } = pickYears(random, side, options.year);
    const college = pickCollege(random, home);

    return {
      key,
      firstName: name.name,
      email: `${key}@${EMAIL_DOMAIN}`,
      gender: side.gender,
      seeking: side.seeking,
      birthYear,
      city: options.city,
      homeState: home.state,
      languages: pickLanguages(random, home, name),
      intent: random.pickWeighted(INTENT_MIX),
      roleTitle: pickRole(random, options.year - gradYear),
      employer: random.pick(EMPLOYERS),
      college: college.name,
      degree: `${college.award} in ${random.pickWeighted(BRANCHES)}`,
      gradYear,
      showCollege: random.chance(SHARE_SHOWING_COLLEGE),
      aboutWeekend: random.pick(ABOUT_WEEKEND),
      aboutSurprise: random.pick(ABOUT_SURPRISE),
      aboutLookingFor: random.pick(ABOUT_LOOKING_FOR),
      candidateId: nextCandidateId(),
      role: side.role,
      admitted,
      joinedDaysAgo: admitted
        ? random.int(JOINED_DAYS_AGO_MIN, JOINED_DAYS_AGO_MAX)
        : random.int(0, WAITING_JOINED_DAYS_AGO_MAX),
    };
  }

  const members: GeneratedMember[] = [];
  for (let index = 0; index < options.askers; index += 1) {
    members.push(invent(ASKERS, true));
  }
  // The last answerers in the list are the ones without a place.
  const admittedAnswerers = Math.max(0, options.answerers - options.waiting);
  for (let index = 0; index < options.answerers; index += 1) {
    members.push(invent(ANSWERERS, index < admittedAnswerers));
  }
  return members;
}

/**
 * Picks a graduating batch, then an age at graduation that keeps the member
 * inside the side's age range. Doing it in this order means the two years can
 * never disagree: nobody graduates at fifteen or at thirty.
 */
function pickYears(random: Random, side: Side, year: number): { birthYear: number; gradYear: number } {
  const yearsSinceGraduating = random.int(side.newestBatchYearsAgo, side.oldestBatchYearsAgo);
  const possibleAges = GRADUATION_AGES.filter(([graduationAge]) => {
    const ageNow = graduationAge + yearsSinceGraduating;
    return ageNow >= side.minAge && ageNow <= side.maxAge;
  });
  const graduationAge = random.pickWeighted(possibleAges);
  const gradYear = year - yearsSinceGraduating;
  return { birthYear: gradYear - graduationAge, gradYear };
}

/** English plus the state's own languages, plus those that only some people from the state, or with the name, speak. */
function pickLanguages(random: Random, home: StateProfile, name: NameEntry): string[] {
  const spoken = new Set<string>(home.core);
  for (const [language, share] of home.sometimes) {
    if (random.chance(share)) spoken.add(language);
  }
  if (name.alsoSpeaks) spoken.add(name.alsoSpeaks);
  // Listed in the same order as the sign-up form, so every profile reads alike.
  return LANGUAGES.filter((language) => spoken.has(language));
}

/**
 * Most members studied in their home state. Those who looked further went to
 * one of the colleges that take students from everywhere, which may still
 * happen to be at home.
 */
function pickCollege(random: Random, home: StateProfile): College {
  const nearHome = COLLEGES.filter((college) => college.state === home.state);
  const drawingFromEverywhere = COLLEGES.filter((college) => college.national);
  const stayed = nearHome.length > 0 && random.chance(SHARE_STUDYING_IN_HOME_STATE);
  return random.pick(stayed ? nearHome : drawingFromEverywhere);
}

/** A title that fits how long the member has been working: nobody is a module lead in their first year. */
function pickRole(random: Random, yearsWorking: number): string {
  const titles = [...ROLES_ANY];
  if (yearsWorking <= EARLY_ROLE_MAX_YEARS) titles.push(...ROLES_EARLY);
  if (yearsWorking >= SENIOR_ROLE_MIN_YEARS) titles.push(...ROLES_SENIOR);
  return random.pick(titles);
}
