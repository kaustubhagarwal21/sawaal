import "server-only";

import { and, eq, isNull } from "drizzle-orm";

import type { Db } from "@/db";
import { elitmusDirectory, members, users } from "@/db/schema";
import { stableHash } from "@/lib/fair-draw";

import { normaliseEmail } from "./auth/accounts";
import { CONSENT_ITEMS, recordConsent } from "./consents";
import { findMember } from "./facts";
import { recordEvent } from "./notices";
import { fail, type Result } from "./result";
import { inheritTombstone, isBarred } from "./tombstones";

/**
 * SIMULATED. Checking that a member is who they say they are.
 *
 * eLitmus's candidate records are not available to this prototype. A seeded
 * table (`elitmus_directory`) stands in for them, the one-time code is shown
 * on the screen instead of being emailed, and the check for invited members
 * is a stand-in for an identity and selfie check. Every screen that uses this
 * file says so.
 *
 * What is real is the shape of the promise: nothing is copied from a record
 * unless the member ticks that field, every tick and every refusal is written
 * to the consent ledger, and one record can verify only one account. There is
 * no test score here to import: the directory has no such column.
 */

const CANDIDATE_ID_DIGITS = 7;
const CODE_DIGITS = 6;

/** The fields without which the eLitmus-verified tick would mean nothing. */
const NEEDED_FOR_THE_TICK = ["import:name", "import:degree", "import:grad_year"] as const;

/**
 * One message for "no such candidate id" and for "that id belongs to a
 * different email". If the two differed, anyone could type ids into the form
 * and learn which ones exist.
 */
const NOT_FOUND_MESSAGE =
  "We could not find an eLitmus record with that candidate id and email. Please check both and try again.";

export type CandidateFields = { fullName: string; degree: string; college: string; gradYear: number };

type LookUpFailure = "bad_format" | "not_found" | "already_claimed";

export async function lookUpCandidate(
  db: Db,
  candidateId: string,
  email: string,
): Promise<Result<{ candidateId: string; fields: CandidateFields }, LookUpFailure>> {
  const id = candidateId.trim();
  if (!new RegExp(`^\\d{${CANDIDATE_ID_DIGITS}}$`).test(id)) {
    return fail("bad_format", `A candidate id is ${CANDIDATE_ID_DIGITS} digits.`);
  }

  const rows = await db.select().from(elitmusDirectory).where(eq(elitmusDirectory.candidateId, id)).limit(1);
  const record = rows[0];
  if (!record || normaliseEmail(record.email) !== normaliseEmail(email)) {
    return fail("not_found", NOT_FOUND_MESSAGE);
  }
  // Said only to someone who already knows both the id and its email.
  if (record.claimedBy !== null) {
    return fail("already_claimed", "That eLitmus record has already been used to verify an account.");
  }

  return {
    ok: true,
    candidateId: id,
    fields: { fullName: record.fullName, degree: record.degree, college: record.college, gradYear: record.gradYear },
  };
}

/**
 * The one-time code for a candidate id. A real service would email a random
 * code to the registered address. No email is sent in this prototype, so the
 * code is computed from the id, and the screen shows it and says why.
 */
export function demoCodeFor(candidateId: string): string {
  const number = stableHash(`one-time-code:${candidateId.trim()}`) % 10 ** CODE_DIGITS;
  return String(number).padStart(CODE_DIGITS, "0");
}

export type ElitmusImport = {
  candidateId: string;
  email: string;
  code: string;
  /** The consent items the member ticked, as sent by the form. Only the import items are looked at. */
  items: readonly string[];
};

export type Imported = { firstName: string; degree: string; gradYear: number; college: string | null };

type ImportFailure =
  | "no_membership"
  | "already_verified"
  | LookUpFailure
  | "wrong_code"
  | "missing_required"
  | "barred";

/**
 * Copies the ticked fields from the member's eLitmus record and marks them
 * verified.
 *
 * The form's earlier steps are not trusted: the record, the email and the
 * code are all checked again here, because this is the step that writes.
 *
 * A record whose earlier account was deleted brings with it what that account
 * left behind (tombstones.ts): a suspension refuses the join, and everything
 * else (blocks, fee history, a lockout, reports waiting for review) passes to
 * the new account in the same transaction as the claim.
 */
export async function importFromElitmus(
  db: Db,
  userId: string,
  request: ElitmusImport,
  now: Date,
): Promise<Result<{ imported: Imported }, ImportFailure>> {
  const member = await findMember(db, userId);
  if (!member || member.status !== "onboarding") {
    return fail("no_membership", "Verification is a step of joining. Please start joining first.");
  }
  // One record verifies one account, and one account is verified once.
  if (member.verification !== "none") return fail("already_verified", "Your account is already verified.");

  const found = await lookUpCandidate(db, request.candidateId, request.email);
  if (!found.ok) return found;

  if (request.code.trim() !== demoCodeFor(found.candidateId)) {
    return fail("wrong_code", "That code does not match. Please check it and try again.");
  }
  if (!NEEDED_FOR_THE_TICK.every((item) => request.items.includes(item))) {
    return fail(
      "missing_required",
      "Your name, degree and graduation year are all needed for the eLitmus-verified tick. Your college is optional.",
    );
  }

  // Said only to someone who has proved both the record and its code.
  if (await isBarred(db, found.candidateId)) {
    return fail(
      "barred",
      "The account this eLitmus record verified before was suspended, so it cannot be used to join again. If you believe this is a mistake, write to the Grievance Officer.",
    );
  }

  const { fullName, degree, gradYear } = found.fields;
  const firstName = fullName.trim().split(/\s+/)[0];
  // An unticked field is not copied at all, not copied and hidden.
  const college = request.items.includes("import:college") ? found.fields.college : null;

  // Claiming the record, noting each consent and filling the profile must all
  // happen or none of them: a claimed record with no verified member would
  // lock that person out for good.
  return db.transaction(async (tx): Promise<Result<{ imported: Imported }, ImportFailure>> => {
    // The claim succeeds only if the record is still free, so of two people
    // submitting the same record at the same instant exactly one gets it.
    const claimed = await tx
      .update(elitmusDirectory)
      .set({ claimedBy: userId })
      .where(and(eq(elitmusDirectory.candidateId, found.candidateId), isNull(elitmusDirectory.claimedBy)))
      .returning({ candidateId: elitmusDirectory.candidateId });
    if (claimed.length === 0) {
      return fail("already_claimed", "That eLitmus record has already been used to verify an account.");
    }

    // One row per field, for a no as well as a yes, so the ledger shows what was declined.
    for (const item of CONSENT_ITEMS) {
      if (!item.id.startsWith("import:")) continue;
      await recordConsent(tx, userId, item.id, request.items.includes(item.id), now);
    }

    await tx
      .update(members)
      .set({ degree, gradYear, college, verification: "elitmus", verifiedAt: now })
      .where(eq(members.userId, userId));
    // Only the first name is kept: it is all that anyone is ever shown.
    await tx.update(users).set({ displayName: firstName }).where(eq(users.id, userId));
    await inheritTombstone(tx, userId, found.candidateId, now);
    await recordEvent(tx, { type: "verified", userId, meta: { method: "elitmus" }, now });

    return { ok: true, imported: { firstName, degree, gradYear, college } };
  });
}

/**
 * SIMULATED. For people outside the eLitmus base who were invited in. A real
 * service would check an identity document against a selfie here; this
 * prototype marks the member as checked, and the screen says so.
 */
export async function verifyAsInvited(
  db: Db,
  userId: string,
  now: Date,
): Promise<Result<{ verification: "invited" }, "no_membership" | "already_verified">> {
  const member = await findMember(db, userId);
  if (!member) return fail("no_membership", "Verification is a step of joining. Please start joining first.");
  if (member.verification !== "none") return fail("already_verified", "Your account is already verified.");

  await db.update(members).set({ verification: "invited", verifiedAt: now }).where(eq(members.userId, userId));
  await recordEvent(db, { type: "verified", userId, meta: { method: "invited" }, now });
  return { ok: true, verification: "invited" };
}
