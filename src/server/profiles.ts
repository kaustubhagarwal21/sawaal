import "server-only";

import { eq } from "drizzle-orm";

import { INTENT_LABELS, cityName, type Verification } from "@/config/options";
import type { Db } from "@/db";
import { memberPhotos, members, users } from "@/db/schema";
import { ageFrom } from "@/lib/age";

import { profileAccess, recordProfileView } from "./visibility";

/**
 * What one member is shown of another.
 *
 * Nothing here decides WHETHER a person may be shown: that is `profileAccess`
 * in visibility.ts, and every function below asks it first. This file only
 * decides HOW MUCH is shown for each answer it gives.
 *
 * The reveal is staged. When she introduces herself he sees enough to decide
 * (her name, age, city, photo and her three lines) and nothing that would let
 * him look her up elsewhere. What she does, where she studied and where she is
 * from appear only after his yes, when he has committed to a conversation.
 */

/** What he sees while an introduction is waiting for his response. */
export type IntroProfile = {
  userId: string;
  firstName: string;
  age: number;
  cityName: string;
  aboutWeekend: string;
  aboutSurprise: string;
  aboutLookingFor: string;
  hasPhoto: boolean;
  verified: boolean;
  /** Seeded demo personas are labelled as such wherever they appear. */
  isDemo: boolean;
};

/**
 * The whole profile. There is deliberately no employer, email address or
 * member code in either shape: the employer is kept only to keep colleagues
 * apart, and the other two identify an account, not a person.
 */
export type FullProfile = IntroProfile & {
  roleTitle: string | null;
  degree: string | null;
  gradYear: number | null;
  /** Null unless the member has chosen to show it. */
  college: string | null;
  homeState: string;
  languages: string[];
  intentLabel: string;
  verificationLabel: string;
};

export type ProfileView =
  | { access: "intro"; profile: IntroProfile }
  | { access: "full" | "self"; profile: FullProfile };

/**
 * The product claims only that identity and degree were checked, and both
 * checks are stand-ins in this prototype, so the wording says so.
 */
const VERIFICATION_LABELS: Record<Verification, string> = {
  elitmus: "Identity and degree checked against an eLitmus record (simulated)",
  invited: "Identity checked by invitation (simulated)",
  none: "Not yet checked",
};

/** People are introduced by first name only, whatever name the account holds. */
export function firstNameOf(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? "";
}

/**
 * The profile of `subjectId` as `viewerId` may see it now, or null when they
 * may see nothing. Pass `recordView: true` when a person has actually opened
 * the profile, so that it shows in the subject's "Seen by" list.
 */
export async function getProfileFor(
  db: Db,
  viewerId: string,
  subjectId: string,
  now: Date,
  options: { recordView?: boolean } = {},
): Promise<ProfileView | null> {
  const access = await profileAccess(db, viewerId, subjectId, now);
  if (access === "none") return null;

  // Columns are named one by one so that the employer, the email address and
  // the member code are never even read on the way to a profile page.
  const rows = await db
    .select({
      displayName: users.displayName,
      isDemo: users.isDemo,
      birthYear: members.birthYear,
      city: members.city,
      aboutWeekend: members.aboutWeekend,
      aboutSurprise: members.aboutSurprise,
      aboutLookingFor: members.aboutLookingFor,
      verification: members.verification,
      verifiedAt: members.verifiedAt,
      roleTitle: members.roleTitle,
      degree: members.degree,
      gradYear: members.gradYear,
      college: members.college,
      showCollege: members.showCollege,
      homeState: members.homeState,
      languages: members.languages,
      intent: members.intent,
    })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(eq(members.userId, subjectId))
    .limit(1);
  const row = rows[0];
  // An account that never started a profile (the founder, for one) has nothing to show.
  if (!row) return null;

  const photo = await db
    .select({ userId: memberPhotos.userId })
    .from(memberPhotos)
    .where(eq(memberPhotos.userId, subjectId))
    .limit(1);

  const intro: IntroProfile = {
    userId: subjectId,
    firstName: firstNameOf(row.displayName),
    age: ageFrom(row.birthYear, now),
    cityName: cityName(row.city),
    aboutWeekend: row.aboutWeekend,
    aboutSurprise: row.aboutSurprise,
    aboutLookingFor: row.aboutLookingFor,
    hasPhoto: photo.length > 0,
    verified: row.verification !== "none" && row.verifiedAt !== null,
    isDemo: row.isDemo,
  };

  // Looking at your own profile is not a view anyone needs to be told about.
  if (options.recordView === true && access !== "self") {
    await recordProfileView(db, viewerId, subjectId, now);
  }

  if (access === "intro") return { access, profile: intro };

  return {
    access,
    profile: {
      ...intro,
      roleTitle: row.roleTitle,
      degree: row.degree,
      gradYear: row.gradYear,
      college: row.showCollege ? row.college : null,
      homeState: row.homeState,
      languages: row.languages,
      intentLabel: INTENT_LABELS[row.intent],
      verificationLabel: VERIFICATION_LABELS[row.verification],
    },
  };
}

export type Photo = { contentType: string; data: string };

/**
 * A member's photo, under exactly the same rule as the profile. Photos are
 * never blurred or held back once someone has introduced herself, so the
 * first stage of the reveal is enough to see one.
 */
export async function getPhotoFor(db: Db, viewerId: string, subjectId: string, now: Date): Promise<Photo | null> {
  if ((await profileAccess(db, viewerId, subjectId, now)) === "none") return null;

  const rows = await db
    .select({ contentType: memberPhotos.contentType, data: memberPhotos.data })
    .from(memberPhotos)
    .where(eq(memberPhotos.userId, subjectId))
    .limit(1);
  return rows[0] ?? null;
}
