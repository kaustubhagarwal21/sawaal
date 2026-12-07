import "server-only";

import { and, asc, eq, gt, inArray } from "drizzle-orm";

import { INTENTS, type Intent } from "@/config/options";
import type { Db } from "@/db";
import { avoidList, elitmusDirectory, events, questions, users } from "@/db/schema";
import { keptApartByChoice, type KeepApartFacts } from "@/lib/eligibility";
import { orgKey } from "@/lib/orgs";

import { AVOID_LIST_CLEARED, hashEmail, keyedHash } from "./avoid";
import { findMember, type MemberRow } from "./facts";

/**
 * Keeping two people apart, and the one rule about time that makes it safe.
 *
 * Two kinds of choice keep people apart, and both work in both directions:
 * the avoid list (addresses of people a member never wants to meet) and the
 * three ticks ("never show me to, or show me, people from my college, my
 * employer or my home state").
 *
 * Applied as they stand at each moment, either would be a test. A man who
 * wants to know whether a woman he knows asked one of the open questions puts
 * her address on his list and watches which question disappears; or he types
 * "Infosys" as his employer, ticks the box, and learns which asker works
 * there. So the rule is:
 *
 *   A question is judged with the choices each person had when it reached
 *   them: the asker's when she posted it, the answerer's when it was posted,
 *   or when he finished joining if that was later. A change made after that
 *   applies to the questions posted after it, never to one already open.
 *
 * Then nothing a member changes can make an open question appear or
 * disappear for him, and there is nothing to learn by changing it. The same
 * judgement is made when the question is offered, when an answer is written
 * and when the asker introduces herself, so the three can never disagree.
 * After that, no later change opens or closes a profile: only a block does.
 * What her filters and her stub look at is treated the same way: his
 * languages and what he is looking for as they were when the question reached
 * him, her languages as they were when she posted it (see FilterFacts), and
 * his age in the year she posted it (eligibility.ts works ages out then).
 *
 * The rule holds only if every change after joining leaves a dated record of
 * what it replaced: a change with no record would have the questions already
 * open judged with the new value. (A change made while joining needs none:
 * a question reaches a member only once they have joined.) So here is what
 * the judge reads, and every place that writes it:
 *
 *   - the three ticks and the employer: setPrivacyChoices (members.ts), which
 *     records PRIVACY_CHOICES_SET;
 *   - the college: brought across only while joining (importFromElitmus), and
 *     removed only by withdrawing its consent (withdrawConsent), which records
 *     PRIVACY_CHOICES_SET like any other change of these choices;
 *   - the home state: written once, when joining starts (startMembership);
 *   - languages and intent (his, for her filters; hers, for her filters and
 *     her stub): updateProfile, which records PROFILE_UPDATED;
 *   - the avoid list: every address is dated when it is added
 *     (addToAvoidList); clearing is recorded for him and refused to her while
 *     the list guards her open question (clearAvoidList, avoid.ts); a deleted
 *     account takes its list with it, and its questions too;
 *   - the addresses a person is known by: the sign-in address, which nothing
 *     changes, and the eLitmus address, claimed only while joining;
 *   - when a member finished joining: the "joined" record (completeJoining).
 *
 * apart.test.ts checks this list against the code. One thing is outside it,
 * and it can change, part way through an open question's life, whether he is
 * shown it or what its stub says:
 *
 *   - the demo's reset of its evaluator personas (src/demo/evaluators.ts): it
 *     puts their ticks, employer, languages and intent back without a record,
 *     empties their avoid lists without recording a clearing, and deletes
 *     their records of profile edits and of clearing.
 */

/** A member, with the address they joined with. */
export type Party = { member: MemberRow; email: string };

/** The event setPrivacyChoices writes. It carries the choices it replaced, which is what this file reads. */
export const PRIVACY_CHOICES_SET = "privacy_choices_set";

/** Written when a member finishes joining. Questions posted before it reach the member at that moment. */
const JOINED = "joined";

/**
 * The employer as the small-world rule compares it, as a keyed hash of its
 * comparison key. A record of earlier choices holds only this, never a name,
 * and the employer as it is now is put in the same form before comparing.
 */
export function employerKeyOf(employer: string | null): string | null {
  const key = orgKey(employer);
  return key === null ? null : keyedHash(`employer:${key}`);
}

/** The college in the same form as the employer, for the same reasons. */
export function collegeKeyOf(college: string | null): string | null {
  const key = orgKey(college);
  return key === null ? null : keyedHash(`college:${key}`);
}

/**
 * The choices a member can change after joining: the three ticks, the
 * employer, and the college, which can be withdrawn but never added. The home
 * state is fixed by then.
 */
export type ChangeableChoices = Pick<
  KeepApartFacts,
  "collegeKey" | "employerKey" | "hideFromCollege" | "hideFromEmployer" | "hideFromHomeState"
>;

/** What a member's record of a change keeps about the choices being replaced. */
export function choicesReplacedBy(member: MemberRow): ChangeableChoices {
  return {
    collegeKey: collegeKeyOf(member.college),
    employerKey: employerKeyOf(member.employer),
    hideFromCollege: member.hideFromCollege,
    hideFromEmployer: member.hideFromEmployer,
    hideFromHomeState: member.hideFromHomeState,
  };
}

/**
 * What one stored record says it replaced. A record written before records
 * kept the college has no `collegeKey`: the change it records left the
 * college as it was, so the college must be read from a later record.
 */
type Replaced = Omit<ChangeableChoices, "collegeKey"> & { collegeKey?: string | null };

/** The replaced choices in a stored event, or null if it carries none (it was written before they were kept). */
function replacedIn(meta: unknown): Replaced | null {
  if (typeof meta !== "object" || meta === null || !("before" in meta)) return null;
  const before: unknown = meta.before;
  if (typeof before !== "object" || before === null) return null;
  const { collegeKey, employerKey, hideFromCollege, hideFromEmployer, hideFromHomeState } = before as Record<
    string,
    unknown
  >;
  if (employerKey !== null && typeof employerKey !== "string") return null;
  if (typeof hideFromCollege !== "boolean" || typeof hideFromEmployer !== "boolean") return null;
  if (typeof hideFromHomeState !== "boolean") return null;
  const choices = { employerKey, hideFromCollege, hideFromEmployer, hideFromHomeState };
  if (!("collegeKey" in before)) return choices;
  if (collegeKey !== null && typeof collegeKey !== "string") return null;
  return { ...choices, collegeKey };
}

function choicesNow(member: MemberRow): KeepApartFacts {
  return { ...choicesReplacedBy(member), homeState: member.homeState };
}

/** The event updateProfile writes. It carries the languages and intent it replaced. */
export const PROFILE_UPDATED = "profile_updated";

/**
 * The two facts about an answerer that her filters look at and that he can
 * change after joining. Changed freely, they would be a test of her filters:
 * drop a language and watch which question goes, and he has learnt the
 * languages she chose not to show. So her filters are applied to these as
 * they stood when the question reached him, like the choices above.
 *
 * Her own languages, which her shared-language filter and her stub read, are
 * read from the same records, as they stood when she posted the question:
 * read as they are now, a change to her profile would add her question to a
 * man's list, take it away or change its stub at that moment.
 */
export type FilterFacts = { languages: string[]; intent: Intent };

/** What a member's record of a profile edit keeps about the facts being replaced. */
export function filterFactsReplacedBy(member: MemberRow): FilterFacts {
  return { languages: member.languages, intent: member.intent };
}

/** The replaced facts in a stored event, or null if it carries none. */
function filterFactsIn(meta: unknown): FilterFacts | null {
  if (typeof meta !== "object" || meta === null || !("before" in meta)) return null;
  const before: unknown = meta.before;
  if (typeof before !== "object" || before === null) return null;
  const { languages, intent } = before as Record<string, unknown>;
  if (!Array.isArray(languages) || !languages.every((language) => typeof language === "string")) return null;
  if (!INTENTS.some((known) => known === intent)) return null;
  return { languages, intent: intent as Intent };
}

export type KeptApart = {
  /** True when the two people's choices keep them apart on a question posted at `postedAt`. */
  apart(askerId: string, answererId: string, postedAt: Date): boolean;
  /**
   * True when the answerer has cleared his avoid list since a question posted
   * at `postedAt` reached him, so that it is no longer offered to him (see
   * clearAvoidList). Not a reason to refuse an introduction: clearing keeps
   * nobody apart.
   */
  clearedSince(answererId: string, postedAt: Date): boolean;
  /**
   * A member's languages and intent as they stood when a question posted at
   * `postedAt` reached them: for an answerer, what her filters look at; for
   * the asker herself, as they were when she posted it.
   */
  filterFactsAt(memberId: string, postedAt: Date): FilterFacts | null;
};

/**
 * Loads, in a few queries, what is needed to judge any two of `people` on a
 * question posted at or after `since`, and returns the judge.
 *
 * Choices in force at a moment are read as the choices replaced by the first
 * change after it, or, when there was no change since, the choices as they
 * are now. Each record says what it replaced, so a row written without a
 * record (as the demo's reset does) misjudges only the questions posted
 * before that write with no recorded change in between, never one posted
 * after it.
 */
export async function loadKeptApart(db: Db, people: readonly Party[], since: Date): Promise<KeptApart> {
  const byId = new Map(people.map((party) => [party.member.userId, party]));
  const ids = [...byId.keys()];
  if (ids.length === 0) return { apart: () => false, clearedSince: () => false, filterFactsAt: () => null };

  // Every address a person is known by: the one they joined with, and the
  // eLitmus one they proved they own. Someone who knows her work or college
  // address should be able to list that.
  const addressesOf = new Map<string, Set<string>>();
  const peopleAt = new Map<string, Set<string>>();
  const note = (id: string, email: string) => {
    const hash = hashEmail(email);
    addressesOf.set(id, (addressesOf.get(id) ?? new Set()).add(hash));
    peopleAt.set(hash, (peopleAt.get(hash) ?? new Set()).add(id));
  };
  for (const party of people) note(party.member.userId, party.email);
  const proved = await db
    .select({ email: elitmusDirectory.email, claimedBy: elitmusDirectory.claimedBy })
    .from(elitmusDirectory)
    .where(inArray(elitmusDirectory.claimedBy, ids));
  for (const row of proved) if (row.claimedBy !== null) note(row.claimedBy, row.email);

  // Who listed whom, and from when. Only lists that name one of these people matter.
  const listedSince = new Map<string, Date>();
  const entries = await db
    .select({ ownerId: avoidList.ownerId, emailHash: avoidList.emailHash, createdAt: avoidList.createdAt })
    .from(avoidList)
    .where(and(inArray(avoidList.ownerId, ids), inArray(avoidList.emailHash, [...peopleAt.keys()])));
  for (const entry of entries) {
    for (const listedId of peopleAt.get(entry.emailHash) ?? []) {
      const key = `${entry.ownerId} ${listedId}`;
      const earlier = listedSince.get(key);
      if (earlier === undefined || entry.createdAt < earlier) listedSince.set(key, entry.createdAt);
    }
  }

  // Changes since the earliest moment that can matter, oldest first.
  const changes = new Map<string, { at: Date; replaced: Replaced }[]>();
  const edits = new Map<string, { at: Date; replaced: FilterFacts }[]>();
  const lastCleared = new Map<string, Date>();
  const recorded = await db
    .select({ userId: events.userId, type: events.type, at: events.at, meta: events.meta })
    .from(events)
    .where(
      and(
        inArray(events.type, [PRIVACY_CHOICES_SET, AVOID_LIST_CLEARED, PROFILE_UPDATED]),
        inArray(events.userId, ids),
        gt(events.at, since),
      ),
    )
    .orderBy(asc(events.at), asc(events.id));
  for (const row of recorded) {
    if (row.userId === null) continue;
    if (row.type === AVOID_LIST_CLEARED) {
      lastCleared.set(row.userId, row.at);
    } else if (row.type === PROFILE_UPDATED) {
      const replaced = filterFactsIn(row.meta);
      if (replaced !== null) edits.set(row.userId, [...(edits.get(row.userId) ?? []), { at: row.at, replaced }]);
    } else {
      const replaced = replacedIn(row.meta);
      if (replaced !== null) changes.set(row.userId, [...(changes.get(row.userId) ?? []), { at: row.at, replaced }]);
    }
  }

  const joinedAt = new Map<string, Date>();
  const joined = await db
    .select({ userId: events.userId, at: events.at })
    .from(events)
    .where(and(eq(events.type, JOINED), inArray(events.userId, ids)));
  for (const row of joined) {
    if (row.userId === null) continue;
    const earlier = joinedAt.get(row.userId);
    if (earlier === undefined || row.at < earlier) joinedAt.set(row.userId, row.at);
  }

  /** When a question posted at `postedAt` reached this person: then, or when they finished joining if later. */
  const reachedAt = (id: string, postedAt: Date): Date => {
    const finished = joinedAt.get(id);
    return finished !== undefined && finished > postedAt ? finished : postedAt;
  };

  /**
   * This person's choices as they stood at `at`: what the first change after
   * it replaced, or what they are now if nothing has changed since. The
   * college comes from the first later record that kept one, because an
   * older record does not say, and the change it records left the college
   * as it was.
   */
  const choicesAt = (id: string, at: Date): KeepApartFacts | null => {
    const party = byId.get(id);
    if (party === undefined) return null;
    const current = choicesNow(party.member);
    const later = (changes.get(id) ?? []).filter((change) => change.at > at);
    const next = later[0];
    if (next === undefined) return current;
    const college = later.find((change) => change.replaced.collegeKey !== undefined)?.replaced.collegeKey;
    return {
      ...current,
      employerKey: next.replaced.employerKey,
      hideFromCollege: next.replaced.hideFromCollege,
      hideFromEmployer: next.replaced.hideFromEmployer,
      hideFromHomeState: next.replaced.hideFromHomeState,
      collegeKey: college === undefined ? current.collegeKey : college,
    };
  };

  /** Had `ownerId` listed an address of `otherId` by `at`? */
  const hadListed = (ownerId: string, otherId: string, at: Date): boolean => {
    const listedFrom = listedSince.get(`${ownerId} ${otherId}`);
    return listedFrom !== undefined && listedFrom <= at;
  };

  return {
    apart(askerId, answererId, postedAt) {
      const hers = reachedAt(askerId, postedAt);
      const his = reachedAt(answererId, postedAt);
      if (hadListed(askerId, answererId, hers) || hadListed(answererId, askerId, his)) return true;
      const herChoices = choicesAt(askerId, hers);
      const hisChoices = choicesAt(answererId, his);
      // Someone not loaded cannot be judged, and is kept apart rather than let through.
      if (herChoices === null || hisChoices === null) return true;
      return keptApartByChoice(herChoices, hisChoices);
    },
    clearedSince(answererId, postedAt) {
      const cleared = lastCleared.get(answererId);
      return cleared !== undefined && cleared > reachedAt(answererId, postedAt);
    },
    filterFactsAt(memberId, postedAt) {
      const party = byId.get(memberId);
      if (party === undefined) return null;
      const at = reachedAt(memberId, postedAt);
      const next = (edits.get(memberId) ?? []).find((edit) => edit.at > at);
      return next === undefined ? filterFactsReplacedBy(party.member) : next.replaced;
    },
  };
}

/** The member and their sign-in address, or null if either is missing. */
async function partyOf(db: Db, userId: string): Promise<Party | null> {
  const member = await findMember(db, userId);
  if (member === null) return null;
  const rows = await db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
  return rows[0] ? { member, email: rows[0].email } : null;
}

/**
 * Whether these two are kept apart on this question, judged as at its posting
 * like every other step. For introduce(): she can never be introduced to
 * someone their choices kept away from her question, whatever either of them
 * has changed since. Anyone who cannot be found counts as kept apart.
 */
export async function keptApartOnQuestion(
  db: Db,
  questionId: string,
  askerId: string,
  answererId: string,
): Promise<boolean> {
  const rows = await db
    .select({ openedAt: questions.openedAt })
    .from(questions)
    .where(eq(questions.id, questionId))
    .limit(1);
  const hers = await partyOf(db, askerId);
  const his = await partyOf(db, answererId);
  if (!rows[0] || hers === null || his === null) return true;

  const postedAt = rows[0].openedAt;
  return (await loadKeptApart(db, [hers, his], postedAt)).apart(askerId, answererId, postedAt);
}
