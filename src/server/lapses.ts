import "server-only";

import { and, eq, gte, inArray, lt, lte, or, sql, type SQL } from "drizzle-orm";

import type { IntroductionStatus, MemberStatus, Verification } from "@/config/options";
import { NO_RESPONSE_LOCKOUT_DAYS, RESPONSE_WINDOW_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { consents, events, introductions, members, reports } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { requiredItemsFor } from "./consents";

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

/** What is needed of the asker to judge an offer: whether he owes it an answer now, and what a lapse costs him. */
export type AskerStanding = { status: MemberStatus; hiddenPendingReview: boolean; lastOutOfViewAt: Date | null };

/** Whether she can be seen by anyone right now: not paused, suspended or hidden for review. */
function inViewNow(asker: AskerStanding): boolean {
  return asker.status === "active" && !asker.hiddenPendingReview;
}

/** One of her offers to him, with what is needed to judge what letting it lapse costs him. */
export type OfferToJudge = {
  askerId: string;
  /** When she introduced herself, which is when his time began. */
  createdAt: Date;
  /** From her member row: the latest moment she went out of view, if she ever has. */
  lastOutOfViewAt: Date | null;
  /** How she was verified, which decides the consents her profile depends on. It never changes once she has joined. */
  verification: Verification;
};

/** The event `pauseMembership` (members.ts) writes when she pauses. */
const PAUSED = "paused";
/** The event every report writes when it is filed (safety.ts). It says whether the report hid its subject at once. */
const REPORT_FILED = "report_filed";

/**
 * Does letting this offer lapse cost him a lockout?
 *
 * Only if he could have answered it for the whole of its time. While she is
 * paused, suspended or hidden for review he cannot see her, so he cannot say
 * yes or step back, and silence is not his fault. She cannot introduce
 * herself while out of view, so she was in view when his time began: he
 * could not answer for part of it exactly when she went out of view at a
 * moment inside it. That is the only test, so the lockout is judged on his
 * time alone: her status now never counts, and a pause, a hide or a
 * suspension after his time must neither lift a lockout nor bring one back,
 * or he would learn about her account after their introduction had ended.
 *
 * Her member row keeps only the latest moment she went out of view. When
 * there is none, or it came before his time began, she was in view
 * throughout; when it falls inside his time, she was not. Only when it falls
 * after his time can it have written over a moment inside it, and then the
 * dated record of each time she went out of view is read instead
 * (`wentOutOfViewBetween`). So the answer is exact, and once his time is
 * over nothing can change it.
 */
export async function lapseLocksOut(db: Db, offer: OfferToJudge): Promise<boolean> {
  const offeredAt = offer.createdAt;
  const respondBy = respondByFor(offeredAt);
  const latest = offer.lastOutOfViewAt;
  if (latest === null || latest < offeredAt) return true;
  if (latest <= respondBy) return false;
  return !(await wentOutOfViewBetween(db, offer, offeredAt, respondBy));
}

/**
 * Did she go out of view at a moment from `from` to `to`, both included? Each
 * way of going out of view leaves a record dated with the moment it happened,
 * which nothing changes afterwards:
 *   - a pause writes a "paused" event (`pauseMembership`);
 *   - withdrawing a consent her profile depends on writes the withdrawal to
 *     the consent ledger, in the same step that pauses her (`withdrawConsent`).
 *     If she was already out of view, she had gone out inside this time
 *     anyway, because she was in view when it began;
 *   - a report that hides her at once writes a "report_filed" event that says
 *     so, beside the report that names her (`fileReport` in safety.ts).
 * A suspension needs no record of its own: it ends every introduction of hers
 * still inside its time there and then (`resolveReport`), so an offer whose
 * time it fell in never lapses. Nor does a hide when an account taken over at
 * joining again starts hidden (tombstones.ts): that comes before she can have
 * introduced herself.
 */
async function wentOutOfViewBetween(db: Db, offer: OfferToJudge, from: Date, to: Date): Promise<boolean> {
  const paused = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.type, PAUSED), eq(events.userId, offer.askerId), gte(events.at, from), lte(events.at, to)))
    .limit(1);
  if (paused.length > 0) return true;

  const withdrew = await db
    .select({ id: consents.id })
    .from(consents)
    .where(
      and(
        eq(consents.userId, offer.askerId),
        eq(consents.granted, false),
        inArray(consents.item, requiredItemsFor(offer.verification)),
        gte(consents.at, from),
        lte(consents.at, to),
      ),
    )
    .limit(1);
  if (withdrew.length > 0) return true;

  const hidden = await db
    .select({ id: events.id })
    .from(events)
    .innerJoin(reports, sql`${events.meta} ->> 'reportId' = ${reports.id}::text`)
    .where(
      and(
        eq(events.type, REPORT_FILED),
        sql`${events.meta} ->> 'hiddenNow' = 'true'`,
        eq(reports.subjectId, offer.askerId),
        gte(events.at, from),
        lte(events.at, to),
      ),
    )
    .limit(1);
  return hidden.length > 0;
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
      askerId: introductions.askerId,
      createdAt: introductions.createdAt,
      status: members.status,
      hiddenPendingReview: members.hiddenPendingReview,
      lastOutOfViewAt: members.lastOutOfViewAt,
      verification: members.verification,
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
  return lockoutOwedBy(db, await offersWaitingOn(db, answererId), now);
}

/**
 * The same, for offers already read. An offer is judged only once its time
 * is over and only if its lockout would still be running and would outlast
 * any found so far, so the dated records are read only when they could
 * change the answer.
 */
async function lockoutOwedBy(db: Db, offers: OfferToJudge[], now: Date): Promise<Date | null> {
  let until: Date | null = null;
  for (const offer of offers) {
    if (now <= respondByFor(offer.createdAt)) continue;
    const ends = lockoutEndsFor(offer.createdAt);
    if (ends <= now || (until !== null && ends <= until)) continue;
    if (await lapseLocksOut(db, offer)) until = ends;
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
  if ((await lockoutOwedBy(db, offers, now)) !== null) return "locked_out";
  return offers.some((offer) => now <= respondByFor(offer.createdAt) && inViewNow(offer)) ? "owes_response" : null;
}
