import "server-only";

import { eq } from "drizzle-orm";

import type { Db } from "@/db";
import { members } from "@/db/schema";
import { ageFrom } from "@/lib/age";
import type { PersonFacts } from "@/lib/eligibility";

export type MemberRow = typeof members.$inferSelect;

/** Reduces a member's row to the facts that eligibility rules look at. */
export function factsFromRow(row: MemberRow, now: Date): PersonFacts {
  return {
    id: row.userId,
    gender: row.gender,
    seeking: row.seeking,
    age: ageFrom(row.birthYear, now),
    city: row.city,
    intent: row.intent,
    languages: row.languages,
    homeState: row.homeState,
    college: row.college,
    employer: row.employer,
    hideFromCollege: row.hideFromCollege,
    hideFromEmployer: row.hideFromEmployer,
    hideFromHomeState: row.hideFromHomeState,
  };
}

export async function findMember(db: Db, userId: string): Promise<MemberRow | null> {
  const rows = await db.select().from(members).where(eq(members.userId, userId)).limit(1);
  return rows[0] ?? null;
}

/** A member who has finished joining and is neither paused nor suspended. */
export function isActive(member: MemberRow | null): member is MemberRow {
  return member !== null && member.status === "active";
}
