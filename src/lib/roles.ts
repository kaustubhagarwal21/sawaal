import type { Gender, Seeking } from "@/config/options";
import { ROLE_RATIO_THRESHOLD } from "@/config/rules";

/** The two facts about a person that decide who they can be introduced to. */
export type Person = { gender: Gender; seeking: Seeking };

/** Would `a` want to be introduced to someone of `b`'s gender? */
export function seeks(a: Person, b: Person): boolean {
  if (a.seeking === "everyone") return true;
  if (a.seeking === "women") return b.gender === "woman";
  return b.gender === "man";
}

/** Two people can be introduced only when each is looking for the other. */
export function compatible(a: Person, b: Person): boolean {
  return seeks(a, b) && seeks(b, a);
}

export type PoolSide = "women_seeking_men" | "men_seeking_women";

/**
 * Most members belong to one side of a two-sided pool. Everyone else (people
 * seeking their own gender, people open to everyone, non-binary members) is
 * in a pool with no "sides", where nobody is scarcer than anybody else.
 */
export function poolSide(person: Person): PoolSide | null {
  if (person.gender === "woman" && person.seeking === "men") return "women_seeking_men";
  if (person.gender === "man" && person.seeking === "women") return "men_seeking_women";
  return null;
}

export type Roles = { canAsk: boolean; canAnswer: boolean };

const BOTH: Roles = { canAsk: true, canAnswer: true };

/** A pool smaller than this is too small to call one side scarce. */
const SMALLEST_POOL_WITH_SIDES = 10;

/**
 * Who asks and who answers.
 *
 * The scarcer side of a city's pool asks; the other side answers. Inside a
 * band of 1.5 to 1 the pool counts as balanced and everyone may do both.
 * Nothing here mentions gender: if a city ever had more women than men, the
 * men would ask and the women would answer, under exactly the same rules.
 *
 * @param counts active members on this person's side and on the other side
 *               of their city's pool (counting this person)
 */
export function rolesFor(person: Person, counts: { ownSide: number; otherSide: number }): Roles {
  if (poolSide(person) === null) return BOTH;

  const { ownSide, otherSide } = counts;
  if (ownSide + otherSide < SMALLEST_POOL_WITH_SIDES) return BOTH;

  if (ownSide * ROLE_RATIO_THRESHOLD <= otherSide) return { canAsk: true, canAnswer: false };
  if (otherSide * ROLE_RATIO_THRESHOLD <= ownSide) return { canAsk: false, canAnswer: true };
  return BOTH;
}
