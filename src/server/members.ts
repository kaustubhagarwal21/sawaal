import "server-only";

import { randomBytes } from "node:crypto";

import { and, count, eq } from "drizzle-orm";

import {
  CITIES,
  GENDERS,
  HOME_STATES,
  INTENTS,
  INTENT_LABELS,
  LANGUAGES,
  SEEKING,
  cityName,
  type Gender,
  type Intent,
  type MemberStatus,
  type Seeking,
  type Verification,
} from "@/config/options";
import { ABOUT_MAX_CHARS, EMPLOYER_MAX_CHARS, MIN_AGE, ROLE_TITLE_MAX_CHARS } from "@/config/rules";
import type { Db } from "@/db";
import { members, users } from "@/db/schema";
import { ageFrom, isCertainlyAdult } from "@/lib/age";
import { poolSide, rolesFor, type Person, type PoolSide, type Roles } from "@/lib/roles";
import { findContactDetails, tidy } from "@/lib/text-checks";

import { PRIVACY_CHOICES_SET, PROFILE_UPDATED, choicesReplacedBy, filterFactsReplacedBy } from "./apart";
import { hasConsent, missingRequiredConsents, recordConsent } from "./consents";
import { findMember } from "./facts";
import { recordEvent } from "./notices";
import { admitWaiting } from "./places";
import { fail, type Failure, type Result } from "./result";

/**
 * A member's own record: starting to join, filling in the profile, finishing,
 * pausing, and the roles the city's numbers give them.
 *
 * Every function acts on the member whose id it is given and on nobody else,
 * so there is no way to use this file to read or change another person.
 */

const NO_MEMBERSHIP = "You have not started joining yet.";

// ----------------------------------------------------------------- joining

/**
 * Member codes are read aloud to support staff and typed back, so the
 * alphabet leaves out the characters people confuse: 0 and O, 1 and I.
 */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
/** Two codes clashing once is rare; clashing this many times in a row means something is broken. */
const CODE_ATTEMPTS = 5;

/** A birth year further back than this is a slip of the finger, not an age. */
const OLDEST_PLAUSIBLE_AGE = 100;

export function newMemberCode(): string {
  // The alphabet has 32 characters and a byte has 256 values, an exact
  // multiple, so taking the remainder favours no character over another.
  const characters = Array.from(randomBytes(CODE_LENGTH), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]);
  return `SW-${characters.join("")}`;
}

function isOneOf<Choice extends string>(choices: readonly Choice[], value: string): value is Choice {
  return (choices as readonly string[]).includes(value);
}

/** The chosen languages in the catalogue's order, without repeats; null if any is not in the catalogue or none was chosen. */
function checkedLanguages(chosen: readonly string[]): string[] | null {
  if (chosen.length === 0 || !chosen.every((language) => isOneOf(LANGUAGES, language))) return null;
  return LANGUAGES.filter((language) => chosen.includes(language));
}

/**
 * Tidies a short piece of text the member wrote about themselves and checks
 * it against its length limit. A profile is read by people who have not been
 * introduced, so it may not carry a phone number, an email, a payment id or a
 * link: that would be a way round the rule that she decides who can reach her.
 */
function checkedLine(raw: string, what: string, maxChars: number): { ok: true; text: string } | Failure<"bad_text"> {
  const text = tidy(raw);
  if (text.length > maxChars) {
    return fail("bad_text", `${what} can be at most ${maxChars} characters.`);
  }
  if (findContactDetails(text).length > 0) {
    return fail("bad_text", `${what} cannot include a phone number, email, payment id or link.`);
  }
  return { ok: true, text };
}

/** As typed into the first joining form. Checked here, never trusted. */
export type MembershipInput = {
  gender: string;
  seeking: string;
  birthYear: number;
  city: string;
  homeState: string;
  languages: readonly string[];
  intent: string;
  roleTitle?: string;
  employer?: string;
};

type StartFailure = "consent_needed" | "already_started" | "too_young" | "invalid";

/**
 * Creates the member's row, in status "onboarding": they exist, but are shown
 * to nobody and can do nothing until they have finished joining.
 */
export async function startMembership(
  db: Db,
  userId: string,
  input: MembershipInput,
  now: Date,
): Promise<Result<{ memberCode: string }, StartFailure>> {
  // Gender and who someone is looking for are sensitive personal data. The
  // consent must already be in the ledger before either is stored.
  if (!(await hasConsent(db, userId, "process:gender_and_seeking"))) {
    return fail(
      "consent_needed",
      "We need your consent before we can store your gender and who you are looking for.",
    );
  }
  if (await findMember(db, userId)) return fail("already_started", "You have already started joining.");

  if (!Number.isInteger(input.birthYear) || ageFrom(input.birthYear, now) > OLDEST_PLAUSIBLE_AGE) {
    return fail("invalid", "Please check your year of birth.");
  }
  if (!isCertainlyAdult(input.birthYear, now)) {
    return fail(
      "too_young",
      `Members must be ${MIN_AGE} or over. We keep only your year of birth, so you can join from the year after you turn ${MIN_AGE}.`,
    );
  }

  if (!CITIES.some((city) => city.id === input.city)) return fail("invalid", "Please choose your city from the list.");
  if (!isOneOf(HOME_STATES, input.homeState)) return fail("invalid", "Please choose your home state from the list.");
  const languages = checkedLanguages(input.languages);
  if (!languages) return fail("invalid", "Please choose at least one language from the list.");
  if (!isOneOf(GENDERS, input.gender)) return fail("invalid", "Please choose your gender from the list.");
  if (!isOneOf(SEEKING, input.seeking)) return fail("invalid", "Please choose who you are looking for from the list.");
  if (!isOneOf(INTENTS, input.intent)) return fail("invalid", "Please choose what you are looking for from the list.");

  const roleTitle = checkedLine(input.roleTitle ?? "", "What you do", ROLE_TITLE_MAX_CHARS);
  if (!roleTitle.ok) return fail("invalid", roleTitle.message);
  const employer = tidy(input.employer ?? "");
  if (employer.length > EMPLOYER_MAX_CHARS) {
    return fail("invalid", `Your employer's name can be at most ${EMPLOYER_MAX_CHARS} characters.`);
  }

  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const memberCode = newMemberCode();
    const inserted = await db
      .insert(members)
      .values({
        userId,
        memberCode,
        gender: input.gender,
        seeking: input.seeking,
        birthYear: input.birthYear,
        city: input.city,
        homeState: input.homeState,
        languages,
        intent: input.intent,
        roleTitle: roleTitle.text || null,
        employer: employer || null,
        status: "onboarding",
        createdAt: now,
      })
      // The database refuses a second row for the same person and a second
      // use of the same code. Either way nothing is written and we look at why.
      .onConflictDoNothing()
      .returning({ memberCode: members.memberCode });

    if (inserted.length > 0) {
      await recordEvent(db, { type: "started_joining", userId, meta: { city: input.city }, now });
      return { ok: true, memberCode };
    }
    // The same form submitted twice at the same instant.
    if (await findMember(db, userId)) return fail("already_started", "You have already started joining.");
    // Otherwise the code was taken: go round again with a new one.
  }
  throw new Error("Could not find an unused member code.");
}

// ------------------------------------------------------------- the profile

export type ProfileInput = {
  aboutWeekend: string;
  aboutSurprise: string;
  aboutLookingFor: string;
  roleTitle: string;
  showCollege: boolean;
  languages?: readonly string[];
  intent?: string;
};

export async function updateProfile(
  db: Db,
  userId: string,
  input: ProfileInput,
  now: Date,
): Promise<Result<object, "no_membership" | "bad_text" | "invalid">> {
  const member = await findMember(db, userId);
  if (!member) return fail("no_membership", NO_MEMBERSHIP);

  const aboutWeekend = checkedLine(input.aboutWeekend, "Each line about you", ABOUT_MAX_CHARS);
  if (!aboutWeekend.ok) return aboutWeekend;
  const aboutSurprise = checkedLine(input.aboutSurprise, "Each line about you", ABOUT_MAX_CHARS);
  if (!aboutSurprise.ok) return aboutSurprise;
  const aboutLookingFor = checkedLine(input.aboutLookingFor, "Each line about you", ABOUT_MAX_CHARS);
  if (!aboutLookingFor.ok) return aboutLookingFor;
  const roleTitle = checkedLine(input.roleTitle, "What you do", ROLE_TITLE_MAX_CHARS);
  if (!roleTitle.ok) return roleTitle;

  // While joining, the lines can be saved half done. Once the profile is in
  // use they are what an asker reads, so none of them may be emptied.
  const anyEmpty = [aboutWeekend, aboutSurprise, aboutLookingFor].some((line) => line.text === "");
  if (member.status !== "onboarding" && anyEmpty) {
    return fail("bad_text", "Each of the three lines about you needs something in it.");
  }

  // Left out: what is stored stays, as read from the row held below.
  let languages: string[] | undefined;
  if (input.languages !== undefined) {
    const checked = checkedLanguages(input.languages);
    if (!checked) return fail("invalid", "Please choose at least one language from the list.");
    languages = checked;
  }
  let intent: Intent | undefined;
  if (input.intent !== undefined) {
    if (!isOneOf(INTENTS, input.intent)) return fail("invalid", "Please choose what you are looking for from the list.");
    intent = input.intent;
  }

  // The change and its record are written together. The record is dated, so
  // that a report about what a profile said can be matched to when it was
  // written. The text itself is not copied into it; the languages and intent
  // it replaces are, because every question already open goes on being
  // judged with those: his, for her filters; hers, for her filters and her
  // stub (see src/server/apart.ts). A change standing without its record
  // would have those questions judged with the new values. The row is held
  // while it is read, as setPrivacyChoices does, so two saves at once cannot
  // both claim to replace the same languages, nor one undo the other's change.
  await db.transaction(async (tx) => {
    const [held] = await tx.select().from(members).where(eq(members.userId, userId)).for("update");
    const current = held ?? member;
    await tx
      .update(members)
      .set({
        aboutWeekend: aboutWeekend.text,
        aboutSurprise: aboutSurprise.text,
        aboutLookingFor: aboutLookingFor.text,
        roleTitle: roleTitle.text || null,
        showCollege: input.showCollege,
        languages: languages ?? current.languages,
        intent: intent ?? current.intent,
      })
      .where(eq(members.userId, userId));
    await recordEvent(tx, { type: PROFILE_UPDATED, userId, meta: { before: filterFactsReplacedBy(current) }, now });
  });
  return { ok: true };
}

export type PrivacyChoices = {
  hideFromCollege: boolean;
  hideFromEmployer: boolean;
  hideFromHomeState: boolean;
  /** Left out: keep what is stored. An empty string clears it. */
  employer?: string;
};

/**
 * "Never show me to, or show me, people from my college, employer or home
 * state." A closed group of graduates is full of people who know each other,
 * so these matter more here than on an open app.
 *
 * The employer's name is asked for only to make that exclusion work and is
 * never displayed. A tick that could not work would be a false comfort, so
 * hiding from colleagues is refused until an employer is known. `collegeKnown`
 * tells the screen whether the college tick can take effect yet: a college
 * comes only from the eLitmus import, and only if the member chose to import it.
 */
export async function setPrivacyChoices(
  db: Db,
  userId: string,
  choices: PrivacyChoices,
  now: Date,
): Promise<Result<{ collegeKnown: boolean }, "no_membership" | "employer_needed" | "invalid">> {
  const member = await findMember(db, userId);
  if (!member) return fail("no_membership", NO_MEMBERSHIP);

  let employer = member.employer;
  if (choices.employer !== undefined) {
    const typed = tidy(choices.employer);
    if (typed.length > EMPLOYER_MAX_CHARS) {
      return fail("invalid", `Your employer's name can be at most ${EMPLOYER_MAX_CHARS} characters.`);
    }
    employer = typed || null;
  }
  if (choices.hideFromEmployer && employer === null) {
    return fail(
      "employer_needed",
      "To keep colleagues away we need to know where you work. It is never shown to anyone.",
    );
  }

  // The change and its record are written together. The record is dated, so
  // that "I had that ticked" can be checked, and keeps the choices it
  // replaces: every question already open goes on being judged with those
  // (see src/server/apart.ts). The row is held while they are read, so two
  // saves at once cannot both claim to replace the same choices. The employer
  // is never copied into the record; the one replaced is kept only as a keyed
  // hash of its comparison key.
  await db.transaction(async (tx) => {
    const [held] = await tx.select().from(members).where(eq(members.userId, userId)).for("update");
    await tx
      .update(members)
      .set({
        hideFromCollege: choices.hideFromCollege,
        hideFromEmployer: choices.hideFromEmployer,
        hideFromHomeState: choices.hideFromHomeState,
        employer,
      })
      .where(eq(members.userId, userId));
    await recordEvent(tx, {
      type: PRIVACY_CHOICES_SET,
      userId,
      meta: {
        hideFromCollege: choices.hideFromCollege,
        hideFromEmployer: choices.hideFromEmployer,
        hideFromHomeState: choices.hideFromHomeState,
        before: choicesReplacedBy(held ?? member),
      },
      now,
    });
  });
  return { ok: true, collegeKnown: member.college !== null };
}

/**
 * The signed statement of not being married or engaged. Nobody can check
 * this, so the product claims only that it was declared, and keeps the
 * declaration in the consent ledger with its date.
 */
export async function declareSingle(
  db: Db,
  userId: string,
  now: Date,
): Promise<Result<{ declaredAt: Date }, "no_membership">> {
  const member = await findMember(db, userId);
  if (!member) return fail("no_membership", NO_MEMBERSHIP);

  // The ledger row and the date on the profile are one fact and are written together.
  await db.transaction(async (tx) => {
    await recordConsent(tx, userId, "declare:single", true, now);
    await tx.update(members).set({ singleDeclaredAt: now }).where(eq(members.userId, userId));
  });
  return { ok: true, declaredAt: now };
}

// ------------------------------------------------------------------- roles

type SideCounts = Record<PoolSide, number>;

/** Active members on each side of a city's two-sided pool. */
async function sideCounts(db: Db, city: string): Promise<SideCounts> {
  const rows = await db
    .select({ gender: members.gender, seeking: members.seeking, n: count() })
    .from(members)
    .where(and(eq(members.city, city), eq(members.status, "active")))
    .groupBy(members.gender, members.seeking);

  const counts: SideCounts = { women_seeking_men: 0, men_seeking_women: 0 };
  for (const row of rows) {
    const side = poolSide(row);
    if (side !== null) counts[side] += row.n;
  }
  return counts;
}

/**
 * The roles the city's numbers give one person.
 * @param alreadyCounted false for someone about to become active, who must
 *                       be added to their own side before comparing
 */
function rolesInCity(person: Person, counts: SideCounts, alreadyCounted: boolean): Roles {
  const side = poolSide(person);
  // Outside the two-sided pool nobody is scarcer than anybody else, and the counts are not looked at.
  if (side === null) return rolesFor(person, { ownSide: 0, otherSide: 0 });

  const otherSide: PoolSide = side === "women_seeking_men" ? "men_seeking_women" : "women_seeking_men";
  return rolesFor(person, {
    ownSide: counts[side] + (alreadyCounted ? 0 : 1),
    otherSide: counts[otherSide],
  });
}

type CompleteFailure =
  | "no_membership"
  | "already_joined"
  | "not_verified"
  | "declaration_needed"
  | "profile_incomplete"
  | "consent_needed";

/**
 * The last step of joining: the member becomes active and is given the roles
 * their city's numbers call for.
 *
 * `admitted` is about answering only: an answerer has a place when the city
 * has enough reading to go round, and otherwise waits for one. Someone who
 * only asks never waits, and for them it is false.
 */
export async function completeJoining(
  db: Db,
  userId: string,
  now: Date,
): Promise<Result<{ canAsk: boolean; canAnswer: boolean; admitted: boolean; cityOpen: boolean }, CompleteFailure>> {
  const member = await findMember(db, userId);
  if (!member) return fail("no_membership", NO_MEMBERSHIP);
  // Without this check a suspended member could make themselves active again by repeating the last step.
  if (member.status !== "onboarding") return fail("already_joined", "You have already finished joining.");

  if (member.verification === "none") {
    return fail("not_verified", "Please verify who you are before finishing.");
  }
  if (member.singleDeclaredAt === null) {
    return fail("declaration_needed", "Please sign the declaration that you are not married or engaged.");
  }
  if ([member.aboutWeekend, member.aboutSurprise, member.aboutLookingFor].some((line) => tidy(line) === "")) {
    return fail("profile_incomplete", "Please write all three lines about yourself before finishing.");
  }
  if ((await missingRequiredConsents(db, userId, member.verification)).length > 0) {
    return fail("consent_needed", "One of the consents your profile depends on has been withdrawn. Please review them.");
  }

  const roles = rolesInCity(member, await sideCounts(db, member.city), false);
  // The status is checked again in the update itself: a second submit, or a
  // suspension, landing since the read above must not be written over.
  const joined = await db
    .update(members)
    .set({ status: "active", canAsk: roles.canAsk, canAnswer: roles.canAnswer })
    .where(and(eq(members.userId, userId), eq(members.status, "onboarding")))
    .returning({ userId: members.userId });
  if (joined.length === 0) return fail("already_joined", "You have already finished joining.");

  // Places are given in the order people joined, so this may admit others
  // who were waiting before this member, and may leave this member waiting.
  const admitted = roles.canAnswer ? (await admitWaiting(db, member.city, now)).includes(userId) : false;

  await recordEvent(db, { type: "joined", userId, meta: { city: member.city, ...roles, admitted }, now });
  return {
    ok: true,
    ...roles,
    admitted,
    cityOpen: CITIES.find((city) => city.id === member.city)?.open ?? false,
  };
}

/**
 * Recomputes who asks and who answers in a city. Roles follow the numbers,
 * so when the numbers change (people join, pause or leave) the roles must be
 * able to follow. Returns how many members' roles changed.
 */
export async function rebalanceRoles(db: Db, city: string, now: Date): Promise<number> {
  const counts = await sideCounts(db, city);
  const active = await db
    .select({
      userId: members.userId,
      gender: members.gender,
      seeking: members.seeking,
      canAsk: members.canAsk,
      canAnswer: members.canAnswer,
    })
    .from(members)
    .where(and(eq(members.city, city), eq(members.status, "active")));

  let changed = 0;
  for (const member of active) {
    const roles = rolesInCity(member, counts, true);
    if (roles.canAsk === member.canAsk && roles.canAnswer === member.canAnswer) continue;
    await db.update(members).set(roles).where(eq(members.userId, member.userId));
    changed += 1;
  }
  // Anyone who has just become an answerer needs a place like any other answerer.
  if (changed > 0) await admitWaiting(db, city, now);
  return changed;
}

// ------------------------------------------------------ pausing and resuming

/** A paused member is shown to nobody and sees nobody, until they resume. */
export async function pauseMembership(
  db: Db,
  userId: string,
  now: Date,
): Promise<Result<object, "no_membership" | "not_active">> {
  const member = await findMember(db, userId);
  if (!member) return fail("no_membership", NO_MEMBERSHIP);
  const notActive = fail("not_active", "Only a live profile can be paused.");
  if (member.status !== "active") return notActive;

  // Dated, because an introduction she made cannot be answered while she is
  // paused, and a lapse in that time costs him nothing (see lapses.ts). The
  // status is checked again in the update, so a suspension landing since the
  // read above is never turned into a pause the member could lift.
  const paused = await db
    .update(members)
    .set({ status: "paused", lastOutOfViewAt: now })
    .where(and(eq(members.userId, userId), eq(members.status, "active")))
    .returning({ userId: members.userId });
  if (paused.length === 0) return notActive;
  await recordEvent(db, { type: "paused", userId, now });
  return { ok: true };
}

/**
 * Makes a paused profile live again. Only "paused" can be resumed: a
 * suspended member cannot lift their own suspension this way. If the pause
 * came from withdrawing a required consent, that consent must be given again
 * first.
 */
export async function resumeMembership(
  db: Db,
  userId: string,
  now: Date,
): Promise<Result<object, "no_membership" | "not_paused" | "consent_needed">> {
  const member = await findMember(db, userId);
  if (!member) return fail("no_membership", NO_MEMBERSHIP);
  if (member.status !== "paused") return fail("not_paused", "Your profile is not paused.");
  if ((await missingRequiredConsents(db, userId, member.verification)).length > 0) {
    return fail("consent_needed", "Your profile depends on a consent you have withdrawn. Please give it again to resume.");
  }

  // Only a pause is lifted here: a suspension written since the read above stays.
  const resumed = await db
    .update(members)
    .set({ status: "active" })
    .where(and(eq(members.userId, userId), eq(members.status, "paused")))
    .returning({ userId: members.userId });
  if (resumed.length === 0) return fail("not_paused", "Your profile is not paused.");
  await recordEvent(db, { type: "resumed", userId, now });
  return { ok: true };
}

// ------------------------------------------------------------- own profile

/** Everything a member is shown about themselves. Never use this to show one member to another. */
export type OwnProfile = {
  userId: string;
  email: string;
  firstName: string;
  isDemo: boolean;
  memberCode: string;
  gender: Gender;
  seeking: Seeking;
  birthYear: number;
  age: number;
  city: string;
  cityName: string;
  homeState: string;
  languages: string[];
  intent: Intent;
  intentLabel: string;
  roleTitle: string | null;
  degree: string | null;
  college: string | null;
  gradYear: number | null;
  showCollege: boolean;
  employer: string | null;
  aboutWeekend: string;
  aboutSurprise: string;
  aboutLookingFor: string;
  verification: Verification;
  verifiedAt: Date | null;
  singleDeclaredAt: Date | null;
  canAsk: boolean;
  canAnswer: boolean;
  admittedAt: Date | null;
  status: MemberStatus;
  lockedOutUntil: Date | null;
  hiddenPendingReview: boolean;
  hideFromCollege: boolean;
  hideFromEmployer: boolean;
  hideFromHomeState: boolean;
  joinedAt: Date;
};

/**
 * The member's own record, for their own profile and account pages. It holds
 * their email, employer and member code because it is theirs. What another
 * person may see of them is decided by src/server/visibility.ts, never here.
 */
export async function getOwnProfile(db: Db, userId: string, now: Date): Promise<OwnProfile | null> {
  const rows = await db
    .select({ member: members, email: users.email, displayName: users.displayName, isDemo: users.isDemo })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(eq(members.userId, userId))
    .limit(1);
  if (rows.length === 0) return null;
  const { member, email, displayName, isDemo } = rows[0];

  return {
    userId: member.userId,
    email,
    firstName: displayName,
    isDemo,
    memberCode: member.memberCode,
    gender: member.gender,
    seeking: member.seeking,
    birthYear: member.birthYear,
    age: ageFrom(member.birthYear, now),
    city: member.city,
    cityName: cityName(member.city),
    homeState: member.homeState,
    languages: member.languages,
    intent: member.intent,
    intentLabel: INTENT_LABELS[member.intent],
    roleTitle: member.roleTitle,
    degree: member.degree,
    college: member.college,
    gradYear: member.gradYear,
    showCollege: member.showCollege,
    employer: member.employer,
    aboutWeekend: member.aboutWeekend,
    aboutSurprise: member.aboutSurprise,
    aboutLookingFor: member.aboutLookingFor,
    verification: member.verification,
    verifiedAt: member.verifiedAt,
    singleDeclaredAt: member.singleDeclaredAt,
    canAsk: member.canAsk,
    canAnswer: member.canAnswer,
    admittedAt: member.admittedAt,
    status: member.status,
    lockedOutUntil: member.lockedOutUntil,
    hiddenPendingReview: member.hiddenPendingReview,
    hideFromCollege: member.hideFromCollege,
    hideFromEmployer: member.hideFromEmployer,
    hideFromHomeState: member.hideFromHomeState,
    joinedAt: member.createdAt,
  };
}
