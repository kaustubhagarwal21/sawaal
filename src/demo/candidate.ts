import "server-only";

import { randomInt } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";

import { DEMO_MODE } from "@/config/demo";
import type { Db } from "@/db";
import { elitmusDirectory, members, users } from "@/db/schema";
import { stableHash } from "@/lib/fair-draw";
import { fail, type Result } from "@/server/result";

/**
 * DEMO ONLY. A stand-in eLitmus record for someone trying the joining steps.
 *
 * Joining checks a candidate id and its registered email against a table
 * that stands in for eLitmus's candidate records (see
 * src/server/verification.ts). Someone trying the demonstration is not in
 * that table, so this makes them a record: their own email, their first name
 * with an invented surname, and an invented college, degree and year. They
 * then type the id into the ordinary form, which checks it exactly as it
 * would check any other record.
 */

/** Invented surnames, so that the record holds a full name, as a real one would. */
const SURNAMES = ["Rao", "Sharma", "Iyer", "Das", "Patel", "Menon", "Singh", "Reddy", "Kulkarni", "Banerjee"] as const;

/**
 * Invented studies. Only fields a member can choose to import are made up:
 * the table has no score column, so a demo record has no score either.
 */
const STUDIES = [
  { college: "University Visvesvaraya College of Engineering, Bengaluru", degree: "B.E., Computer Science and Engineering" },
  { college: "Pune Institute of Computer Technology", degree: "B.E., Information Technology" },
  { college: "Government College of Technology, Coimbatore", degree: "B.E., Electronics and Communication Engineering" },
  { college: "Madan Mohan Malaviya University of Technology, Gorakhpur", degree: "B.Tech, Computer Science and Engineering" },
  { college: "Jawaharlal Nehru Technological University, Hyderabad", degree: "B.Tech, Information Technology" },
  { college: "College of Engineering, Thiruvananthapuram", degree: "B.Tech, Electrical and Electronics Engineering" },
] as const;

/** Most people finish a four-year degree at about this age, so the year on the record fits the member's age. */
const GRADUATION_AGE = 22;

/** Candidate ids are seven digits and never start with a zero. */
const LOWEST_ID = 1_000_000;
const HIGHEST_ID = 9_999_999;

/** Two random ids clashing once is rare; clashing this many times in a row means something is broken. */
const ID_ATTEMPTS = 5;

type IssueFailure = "demo_only" | "not_joining" | "already_verified";

/**
 * Makes a record for the account, or gives back the one made earlier if it
 * has not been used yet. Only someone part-way through joining and not yet
 * verified can have one: nobody else has a use for it.
 */
export async function issueDemoCandidate(
  db: Db,
  userId: string,
  now: Date,
): Promise<Result<{ candidateId: string; email: string }, IssueFailure>> {
  if (!DEMO_MODE) return fail("demo_only", "Demo records are made only in the demonstration.");

  const rows = await db
    .select({
      email: users.email,
      displayName: users.displayName,
      birthYear: members.birthYear,
      verification: members.verification,
    })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(eq(members.userId, userId))
    .limit(1);
  const account = rows[0];
  if (!account) {
    return fail("not_joining", "Please start joining first. A demo record is for the step that checks who you are.");
  }
  if (account.verification !== "none") {
    return fail("already_verified", "Your account is already verified, so it needs no demo record.");
  }

  // Asking again gives back the same record while it is unused, so pressing
  // the button twice, or after reloading the page, never piles up records.
  const unused = await db
    .select({ candidateId: elitmusDirectory.candidateId })
    .from(elitmusDirectory)
    .where(and(eq(elitmusDirectory.email, account.email), isNull(elitmusDirectory.claimedBy)))
    .limit(1);
  if (unused[0]) return { ok: true, candidateId: unused[0].candidateId, email: account.email };

  const studies = pick(STUDIES, `studies:${userId}`);
  const record = {
    email: account.email,
    fullName: `${account.displayName.trim()} ${pick(SURNAMES, `surname:${userId}`)}`,
    college: studies.college,
    degree: studies.degree,
    gradYear: Math.min(account.birthYear + GRADUATION_AGE, now.getUTCFullYear()),
  };

  for (let attempt = 0; attempt < ID_ATTEMPTS; attempt += 1) {
    const candidateId = String(randomInt(LOWEST_ID, HIGHEST_ID + 1));
    // The id is the table's key: an id already in use is refused by the
    // database, nothing is written, and we go round again with a new one.
    const inserted = await db
      .insert(elitmusDirectory)
      .values({ candidateId, ...record })
      .onConflictDoNothing()
      .returning({ candidateId: elitmusDirectory.candidateId });
    if (inserted.length > 0) return { ok: true, candidateId, email: account.email };
  }
  throw new Error("Could not find an unused candidate id.");
}

/** The same choice from the list every time for the same seed, so one account always gets the same invented details. */
function pick<Choice>(list: readonly Choice[], seed: string): Choice {
  return list[stableHash(seed) % list.length];
}
