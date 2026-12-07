import type { Gender, Intent, Seeking } from "@/config/options";
import { DEFAULT_AGE_RANGE_ABOVE, DEFAULT_AGE_RANGE_BELOW, MIN_AGE } from "@/config/rules";

import { orgKey } from "./orgs";
import { compatible } from "./roles";

/**
 * Who may answer whose question.
 *
 * These checks are pure: they look only at the facts passed in. The server
 * loads the facts and adds the checks that need the database (blocks, the
 * avoid list, the weekly allowance, whether the question is still open).
 */

/** The facts about a member that eligibility depends on. */
export type PersonFacts = {
  id: string;
  gender: Gender;
  seeking: Seeking;
  age: number;
  city: string;
  intent: Intent;
  languages: readonly string[];
  homeState: string;
  college: string | null;
  employer: string | null;
  hideFromCollege: boolean;
  hideFromEmployer: boolean;
  hideFromHomeState: boolean;
};

/** The asker's "who may answer" choices. Caste, religion and salary cannot be expressed here at all. */
export type WhoMayAnswer = {
  minAge: number;
  maxAge: number;
  /** Allowed intents; empty means any. */
  intents: readonly string[];
  requireSharedLanguage: boolean;
  requireSameHomeState: boolean;
};

export type Refusal =
  | "not_compatible"
  | "different_city"
  | "age"
  | "intent"
  | "language"
  | "home_state"
  | "small_world";

/**
 * What the small-world rule compares about one person: the three ticks, and
 * the college and employer reduced to comparison keys. The server keeps a
 * member's earlier choices in this form, with the employer's key only as a
 * keyed hash (see src/server/apart.ts), so the rule works on keys alone. Two
 * people compared must have their keys made the same way.
 */
export type KeepApartFacts = {
  collegeKey: string | null;
  employerKey: string | null;
  homeState: string;
  hideFromCollege: boolean;
  hideFromEmployer: boolean;
  hideFromHomeState: boolean;
};

export function keepApartFactsOf(person: PersonFacts): KeepApartFacts {
  return {
    collegeKey: orgKey(person.college),
    employerKey: orgKey(person.employer),
    homeState: person.homeState,
    hideFromCollege: person.hideFromCollege,
    hideFromEmployer: person.hideFromEmployer,
    hideFromHomeState: person.hideFromHomeState,
  };
}

/** A college or employer is shared only when both people gave one and the two reduce to the same key. */
function shared(a: string | null, b: string | null): boolean {
  return a !== null && a === b;
}

/**
 * The small-world rule. A closed group of graduates is full of people who
 * know each other, so a member can ask never to meet anyone from their own
 * college, employer or home state. If either of two people has asked for
 * that, and they share it, they are never shown to each other in any way.
 */
export function keptApartByChoice(a: KeepApartFacts, b: KeepApartFacts): boolean {
  if ((a.hideFromCollege || b.hideFromCollege) && shared(a.collegeKey, b.collegeKey)) return true;
  if ((a.hideFromEmployer || b.hideFromEmployer) && shared(a.employerKey, b.employerKey)) return true;
  if ((a.hideFromHomeState || b.hideFromHomeState) && a.homeState === b.homeState) return true;
  return false;
}

/** The small-world rule applied to two people as they are now. */
export function smallWorldClash(a: PersonFacts, b: PersonFacts): boolean {
  return keptApartByChoice(keepApartFactsOf(a), keepApartFactsOf(b));
}

/**
 * Every check except the small-world rule: the two are right for each other
 * and he fits her filters. The server applies the small-world rule on its own,
 * with the choices each person had when the question reached them.
 */
export function whyOutsideFilters(
  answerer: PersonFacts,
  asker: PersonFacts,
  filters: WhoMayAnswer,
): Exclude<Refusal, "small_world"> | null {
  if (answerer.id === asker.id) return "not_compatible";
  if (!compatible(answerer, asker)) return "not_compatible";
  if (answerer.city !== asker.city) return "different_city";
  if (answerer.age < filters.minAge || answerer.age > filters.maxAge) return "age";
  if (filters.intents.length > 0 && !filters.intents.includes(answerer.intent)) return "intent";
  if (filters.requireSharedLanguage && !answerer.languages.some((language) => asker.languages.includes(language))) {
    return "language";
  }
  if (filters.requireSameHomeState && answerer.homeState !== asker.homeState) return "home_state";
  return null;
}

/** Returns the first reason this answerer may not answer this asker's question, or null if he may. */
export function whyNotEligible(answerer: PersonFacts, asker: PersonFacts, filters: WhoMayAnswer): Refusal | null {
  const outside = whyOutsideFilters(answerer, asker, filters);
  if (outside !== null) return outside;
  if (smallWorldClash(answerer, asker)) return "small_world";
  return null;
}

export function isEligible(answerer: PersonFacts, asker: PersonFacts, filters: WhoMayAnswer): boolean {
  return whyNotEligible(answerer, asker, filters) === null;
}

/** The age range a new question starts with: a year younger to six years older than the asker. */
export function defaultAgeRange(askerAge: number): { minAge: number; maxAge: number } {
  return {
    minAge: Math.max(MIN_AGE, askerAge - DEFAULT_AGE_RANGE_BELOW),
    maxAge: askerAge + DEFAULT_AGE_RANGE_ABOVE,
  };
}
