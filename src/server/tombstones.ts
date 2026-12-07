import "server-only";

import { and, eq, isNotNull, isNull, or } from "drizzle-orm";

import type { Db } from "@/db";
import { blocks, elitmusDirectory, introductions, members, reports, tombstoneBlocks, tombstones } from "@/db/schema";

import { unsettledLockoutUntil } from "./lapses";
import { hiddenByAWaitingReport } from "./safety";

/**
 * Leaving and coming back.
 *
 * Deleting an account removes the person's profile, words and history (see
 * account.ts). A few facts must outlive it, or deleting and joining again
 * would be a way to wipe the slate: a suspension, the blocks between this
 * person and others, a free first introduction or a yearly waiver already
 * used, and a lockout still running. They are kept under the candidate id of
 * the eLitmus record the account was verified with, which is the one thing
 * that ties a new account to the same person. Joining again with that record
 * is refused after a suspension; otherwise the new account takes them over.
 *
 * An account verified by invitation has no such record, so nothing can be
 * carried for it; that limit is stated on the privacy page.
 */

/** The account that holds an eLitmus record right now, if any. */
async function accountHolding(db: Db, candidateId: string | null): Promise<string | null> {
  if (candidateId === null) return null;
  const rows = await db
    .select({ claimedBy: elitmusDirectory.claimedBy })
    .from(elitmusDirectory)
    .where(eq(elitmusDirectory.candidateId, candidateId))
    .limit(1);
  return rows[0]?.claimedBy ?? null;
}

/** The candidate id of the record an account was verified with, if any. */
async function candidateIdOf(db: Db, userId: string): Promise<string | null> {
  const rows = await db
    .select({ candidateId: elitmusDirectory.candidateId })
    .from(elitmusDirectory)
    .where(eq(elitmusDirectory.claimedBy, userId))
    .limit(1);
  return rows[0]?.candidateId ?? null;
}

function earliest(...dates: (Date | null | undefined)[]): Date | null {
  const known = dates.filter((date): date is Date => date instanceof Date);
  return known.length === 0 ? null : new Date(Math.min(...known.map((date) => date.getTime())));
}

function latest(...dates: (Date | null | undefined)[]): Date | null {
  const known = dates.filter((date): date is Date => date instanceof Date);
  return known.length === 0 ? null : new Date(Math.max(...known.map((date) => date.getTime())));
}

/** Is joining with this record refused, because the account it verified was suspended? */
export async function isBarred(db: Db, candidateId: string): Promise<boolean> {
  const rows = await db
    .select({ suspendedAt: tombstones.suspendedAt })
    .from(tombstones)
    .where(eq(tombstones.candidateId, candidateId))
    .limit(1);
  return rows[0]?.suspendedAt != null;
}

/**
 * Writes what must outlive an account that is about to be deleted. Call it in
 * the same transaction as the deletion, while the account's rows still exist.
 * Nothing is written for an account that was never verified with a record.
 *
 * @param subjectRef the reference that reports about this account carry
 */
export async function writeTombstone(tx: Db, userId: string, subjectRef: string, now: Date): Promise<void> {
  const candidateId = await candidateIdOf(tx, userId);
  if (candidateId === null) return;

  const [member] = await tx
    .select({
      status: members.status,
      lockedOutUntil: members.lockedOutUntil,
      firstFreeUsedAt: members.firstFreeUsedAt,
      waiverUsedAt: members.waiverUsedAt,
    })
    .from(members)
    .where(eq(members.userId, userId))
    .limit(1);

  // His yeses: the first proves the free one was used, and the latest waiver dates the yearly one.
  const yeses = await tx
    .select({ feeBasis: introductions.feeBasis, respondedAt: introductions.respondedAt })
    .from(introductions)
    .where(and(eq(introductions.answererId, userId), isNotNull(introductions.feeBasis)));
  const waivers = yeses.filter((yes) => yes.feeBasis === "waiver").map((yes) => yes.respondedAt);

  const runningLockout = member?.lockedOutUntil && member.lockedOutUntil > now ? member.lockedOutUntil : null;
  const [kept] = await tx.select().from(tombstones).where(eq(tombstones.candidateId, candidateId)).limit(1);
  const values = {
    candidateId,
    subjectRef,
    suspendedAt: kept?.suspendedAt ?? (member?.status === "suspended" ? now : null),
    firstFreeUsedAt: earliest(kept?.firstFreeUsedAt, member?.firstFreeUsedAt, ...yeses.map((yes) => yes.respondedAt)),
    waiverUsedAt: latest(kept?.waiverUsedAt, member?.waiverUsedAt, ...waivers),
    lockedOutUntil: latest(kept?.lockedOutUntil, runningLockout, await unsettledLockoutUntil(tx, userId, now)),
    deletedAt: now,
  };
  await tx.insert(tombstones).values(values).onConflictDoUpdate({ target: tombstones.candidateId, set: values });

  // Blocks in both directions, each with the other person's account and record.
  const held = await tx
    .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId, at: blocks.at })
    .from(blocks)
    .where(or(eq(blocks.blockerId, userId), eq(blocks.blockedId, userId)));
  for (const block of held) {
    const madeByDeleted = block.blockerId === userId;
    const otherUserId = madeByDeleted ? block.blockedId : block.blockerId;
    if (otherUserId === userId) continue;
    await tx.insert(tombstoneBlocks).values({
      candidateId,
      otherUserId,
      otherCandidateId: await candidateIdOf(tx, otherUserId),
      madeByDeleted,
      at: block.at,
    });
  }
}

/**
 * Hands what a deleted account left behind to the new account that has just
 * claimed the same record. Call it in the same transaction as the claim.
 *
 * Reports about the old account follow the person. The new profile is hidden
 * by the rule every review applies (`hiddenByAWaitingReport` in safety.ts):
 * only while a report that hid the old one at once is still waiting. A
 * waiting report that hid nobody when it was filed hides nobody now either,
 * whatever its kind, or leaving and coming back would hide a person on a
 * reporter's word after all. Blocks are put back between the two accounts
 * that now stand for the two people, including blocks with someone who has
 * also left and since come back; a block with someone who is still away
 * waits for them.
 */
export async function inheritTombstone(tx: Db, userId: string, candidateId: string, now: Date): Promise<void> {
  const [tombstone] = await tx.select().from(tombstones).where(eq(tombstones.candidateId, candidateId)).limit(1);
  if (tombstone) {
    await tx
      .update(reports)
      .set({ subjectId: userId })
      .where(and(isNull(reports.subjectId), eq(reports.subjectRef, tombstone.subjectRef)));
    // Read only once the reports name the new account.
    const hidden = await hiddenByAWaitingReport(tx, userId);
    await tx
      .update(members)
      .set({
        firstFreeUsedAt: tombstone.firstFreeUsedAt,
        waiverUsedAt: tombstone.waiverUsedAt,
        lockedOutUntil: tombstone.lockedOutUntil && tombstone.lockedOutUntil > now ? tombstone.lockedOutUntil : null,
        ...(hidden ? { hiddenPendingReview: true, lastOutOfViewAt: now } : {}),
      })
      .where(eq(members.userId, userId));
    // Everything in it now lives on the new account, which a later deletion would write down afresh.
    await tx.delete(tombstones).where(eq(tombstones.candidateId, candidateId));
  }

  const kept = await tx
    .select()
    .from(tombstoneBlocks)
    .where(or(eq(tombstoneBlocks.candidateId, candidateId), eq(tombstoneBlocks.otherCandidateId, candidateId)));
  for (const row of kept) {
    // `row.candidateId` is the person who left when this row was written.
    const leaverIsMe = row.candidateId === candidateId;
    const leaver = leaverIsMe ? userId : await accountHolding(tx, row.candidateId);
    const other = leaverIsMe ? (row.otherUserId ?? (await accountHolding(tx, row.otherCandidateId))) : userId;

    if (leaver === null || other === null || leaver === other) {
      // Nobody to put it back on yet. Keep it while it can still be matched
      // to a record; one that names neither an account nor a record never can.
      if (row.otherUserId === null && row.otherCandidateId === null) {
        await tx.delete(tombstoneBlocks).where(eq(tombstoneBlocks.id, row.id));
      }
      continue;
    }
    const [blockerId, blockedId] = row.madeByDeleted ? [leaver, other] : [other, leaver];
    await tx.insert(blocks).values({ blockerId, blockedId, at: row.at }).onConflictDoNothing();
    await tx.delete(tombstoneBlocks).where(eq(tombstoneBlocks.id, row.id));
  }
}
