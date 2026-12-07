import "server-only";

import { and, eq, gte, lt, or, sql, type SQL } from "drizzle-orm";

import type { IntroductionStatus, MemberStatus } from "@/config/options";
import { NO_RESPONSE_LOCKOUT_DAYS, RESPONSE_WINDOW_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { introductions, members } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

/**
 * The one clock in the product, and what happens when it runs out.
 *
 * Once she introduces herself he has `RESPONSE_WINDOW_HOURS` to say yes or
 * step back. When that time is up the introduction is over, whatever its row
 * still says: the job that writes "lapsed" (`settleLapses`) runs only now and
 * then. Nothing may treat an offer as alive in between, or what a page shows
 * (her profile, a withdraw button, his duty to respond) would depend on when
 * the job last ran. So readers ask the functions here, not the status alone.
 */

/** The moment by which he must have said yes or stepped back. */
export function respondByFor(createdAt: Date): Date {
  return addHours(createdAt, RESPONSE_WINDOW_HOURS);
}

/** The status as it stands at `now`: an offer whose time is up has lapsed, written down or not. */
export function statusAt(row: { status: IntroductionStatus; createdAt: Date }, now: Date): IntroductionStatus {
  return row.status === "offered" && now > respondByFor(row.createdAt) ? "lapsed" : row.status;
}

/** Waiting for his response, or in conversation, as things stand at `now`. */
export function isLiveAt(row: { status: IntroductionStatus; createdAt: Date }, now: Date): boolean {
  const status = statusAt(row, now);
  return status === "offered" || status === "open";
}

/** The same test in a query: open, or offered and still inside its window. */
export function liveIntroductionAt(now: Date): SQL {
  const stillWaiting = and(
    eq(introductions.status, "offered"),
    gte(introductions.createdAt, addHours(now, -RESPONSE_WINDOW_HOURS)),
  );
  return or(eq(introductions.status, "open"), stillWaiting) as SQL;
}

/** `statusAt` in a query, for reading an introduction's status beside other rows (null where there is none). */
export function introductionStatusAt(now: Date): SQL<IntroductionStatus | null> {
  const timedOut = and(eq(introductions.status, "offered"), lt(introductions.createdAt, addHours(now, -RESPONSE_WINDOW_HOURS)));
  return sql<IntroductionStatus | null>`case when ${timedOut} then 'lapsed' else ${introductions.status} end`;
}

// ------------------------------------------------------------- the lockout

/** What is needed of the asker to judge a lapse. */
export type AskerStanding = { status: MemberStatus; hiddenPendingReview: boolean; lastOutOfViewAt: Date | null };

/** Whether she can be seen by anyone right now: not paused, suspended or hidden for review. */
function inViewNow(asker: AskerStanding): boolean {
  return asker.status === "active" && !asker.hiddenPendingReview;
}

/**
 * Does letting this offer lapse cost him a lockout?
 *
 * Only if he could have answered it for the whole of its time. While she is
 * paused, suspended or hidden for review he cannot see her, so he cannot say
 * yes or step back, and silence is not his fault. So the lapse costs him
 * nothing if she is out of view now, or has been out of view at any moment
 * since she introduced herself (she cannot introduce herself while out of
 * view, so a later date means it happened during his window, or after it,
 * which errs on his side).
 */
export function lapseLocksOut(asker: AskerStanding, offeredAt: Date): boolean {
  if (!inViewNow(asker)) return false;
  return asker.lastOutOfViewAt === null || asker.lastOutOfViewAt < offeredAt;
}

/**
 * When the lockout from a lapse ends: a fixed time after his window closed,
 * not after whenever the lapse happened to be written down.
 */
export function lockoutEndsFor(offeredAt: Date): Date {
  return addDays(respondByFor(offeredAt), NO_RESPONSE_LOCKOUT_DAYS);
}

/** His offers still marked as waiting, with what is needed of each asker to judge them. */
async function offersWaitingOn(db: Db, answererId: string) {
  return db
    .select({
      createdAt: introductions.createdAt,
      status: members.status,
      hiddenPendingReview: members.hiddenPendingReview,
      lastOutOfViewAt: members.lastOutOfViewAt,
    })
    .from(introductions)
    .innerJoin(members, eq(members.userId, introductions.askerId))
    .where(and(eq(introductions.answererId, answererId), eq(introductions.status, "offered")));
}

/**
 * The end of the longest lockout that offers he let lapse still owe him, if
 * `settleLapses` has not yet written it on his row, or null when none does.
 */
export async function unsettledLockoutUntil(db: Db, answererId: string, now: Date): Promise<Date | null> {
  return lockoutOwedBy(await offersWaitingOn(db, answererId), now);
}

function lockoutOwedBy(offers: (AskerStanding & { createdAt: Date })[], now: Date): Date | null {
  let until: Date | null = null;
  for (const offer of offers) {
    if (now <= respondByFor(offer.createdAt) || !lapseLocksOut(offer, offer.createdAt)) continue;
    const ends = lockoutEndsFor(offer.createdAt);
    if (ends > now && (until === null || ends > until)) until = ends;
  }
  return until;
}

/**
 * What his introductions say about writing a new answer right now:
 *   locked_out     an offer he let lapse is still costing him, even if the
 *                  lapse has not been written down yet
 *   owes_response  an offer is waiting for him, inside its time, from someone
 *                  he can see (he cannot answer someone out of view, so he
 *                  does not owe her an answer while she is)
 *   null           neither
 * The lockout that `settleLapses` has already written is on his member row,
 * and the caller checks that first.
 */
export async function standingFromOffers(
  db: Db,
  answererId: string,
  now: Date,
): Promise<"locked_out" | "owes_response" | null> {
  const offers = await offersWaitingOn(db, answererId);
  if (lockoutOwedBy(offers, now) !== null) return "locked_out";
  return offers.some((offer) => now <= respondByFor(offer.createdAt) && inViewNow(offer)) ? "owes_response" : null;
}
