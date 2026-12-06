import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq, inArray, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import {
  AUTO_HIDE_CATEGORIES,
  REPORT_ACTIONS,
  REPORT_CATEGORIES,
  REPORT_CATEGORY_LABELS,
  type IntroductionStatus,
  type ReportAction,
  type ReportCategory,
  type ReportStatus,
} from "@/config/options";
import { GRIEVANCE_DAYS, REPORT_DETAILS_MAX_CHARS, TAKEDOWN_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { answers, blocks, introductions, members, questions, reports, users } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { isId } from "./eligibility";
import { notify, recordEvent } from "./notices";
import { refundIntroductionFee } from "./refunds";
import { fail, type Result } from "./result";

/**
 * Blocking, reporting, and the founder's review of reports.
 *
 * A block is private and immediate: the two people can never see each other
 * again and nobody is told why. A report goes to a person for review, and the
 * most serious kinds hide the reported profile at once, before anyone has
 * looked, because the law allows two hours and nobody is awake at 3 am.
 */

/** How much a member may write when describing what happened; the value lives in the rules. */
export { REPORT_DETAILS_MAX_CHARS };

/** An introduction that is still going: waiting for his answer, or in conversation. */
const LIVE: IntroductionStatus[] = ["offered", "open"];

export async function isFounder(db: Db, userId: string): Promise<boolean> {
  const rows = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
  return rows[0]?.role === "founder";
}

/**
 * A reference to a person that survives the deletion of their account.
 *
 * A report keeps this beside the member's id. If the member deletes their
 * account the id is cleared, but two reports about the same person can still
 * be recognised as such, so deleting an account is not a way to wipe the
 * slate. The hash cannot be turned back into an id, and ids are random, so
 * what remains identifies nobody.
 */
const SUBJECT_REF_PREFIX = "report-subject:";

export function subjectRefFor(userId: string): string {
  return createHash("sha256").update(`${SUBJECT_REF_PREFIX}${userId}`).digest("hex");
}

/** The pair of conditions "an introduction between these two, whoever asked". */
function introductionBetween(a: string, b: string) {
  return or(
    and(eq(introductions.askerId, a), eq(introductions.answererId, b)),
    and(eq(introductions.askerId, b), eq(introductions.answererId, a)),
  );
}

/** The person on the other side of an introduction from `memberId`. */
function otherSide(introduction: { askerId: string; answererId: string }, memberId: string): string {
  return introduction.askerId === memberId ? introduction.answererId : introduction.askerId;
}

/**
 * Tells someone that an introduction of theirs is over, and nothing more:
 * not that they were blocked, and not that the other person was reported.
 */
async function tellIntroductionEnded(db: Db, toUserId: string, now: Date): Promise<void> {
  await notify(db, {
    toUserId,
    subject: "An introduction has ended",
    body: "One of your introductions has ended. You can no longer see each other's profiles or write to each other.",
    link: "/introductions",
    now,
  });
}

// ---------------------------------------------------------------- blocking

export type BlockError = "cannot_block_self" | "not_found";

/**
 * Blocks a member. From then on neither can see the other, and any
 * introduction still going between them ends at once.
 *
 * The blocked person is told only that the introduction has ended.
 */
export async function blockMember(
  db: Db,
  blockerId: string,
  blockedId: string,
  now: Date,
): Promise<Result<{ introductionsEnded: number }, BlockError>> {
  if (blockerId === blockedId) return fail("cannot_block_self", "You cannot block yourself.");

  const known = await db.select({ id: users.id }).from(users).where(eq(users.id, blockedId)).limit(1);
  if (known.length === 0) return fail("not_found", "We could not find that member.");

  // The block and the ending of the introduction must both happen: a block
  // that left a conversation open would not be a block.
  const ended = await db.transaction(async (tx) => {
    await tx.insert(blocks).values({ blockerId, blockedId, at: now }).onConflictDoNothing();
    return tx
      .update(introductions)
      .set({ status: "closed", endedAt: now, endedBy: blockerId, endReason: "blocked" })
      .where(and(introductionBetween(blockerId, blockedId), inArray(introductions.status, LIVE)))
      .returning({ id: introductions.id });
  });

  if (ended.length > 0) await tellIntroductionEnded(db, blockedId, now);
  return { ok: true, introductionsEnded: ended.length };
}

/** The one refusal for an answer that is not the actor's, whether or not it exists. */
const ANSWER_NOT_FOUND = "We could not find that answer.";

/**
 * The person who asked the question that `answerId` replies to, but only when
 * `actorId` wrote that answer. Null for someone else's answer and for an id
 * that belongs to no answer alike, so a caller cannot tell the two apart.
 */
async function askerOfMyAnswer(db: Db, actorId: string, answerId: string): Promise<string | null> {
  if (!isId(answerId) || !isId(actorId)) return null;
  const rows = await db
    .select({ askerId: questions.askerId })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .where(and(eq(answers.id, answerId), eq(answers.answererId, actorId)))
    .limit(1);
  return rows[0]?.askerId ?? null;
}

/**
 * Blocks the person who asked the question an answer of mine replies to.
 *
 * An answerer must never hold the asker's id, so he names his own answer and
 * the server works out who asked. The result says nothing about her: the same
 * shape as `blockMember`, and the same refusal for an answer that is not his
 * as for one that does not exist.
 */
export async function blockByAnswer(
  db: Db,
  actorId: string,
  answerId: string,
  now: Date,
): Promise<Result<{ introductionsEnded: number }, BlockError>> {
  const askerId = await askerOfMyAnswer(db, actorId, answerId);
  if (askerId === null) return fail("not_found", ANSWER_NOT_FOUND);
  return blockMember(db, actorId, askerId, now);
}

// --------------------------------------------------------------- reporting

export type ReportInput = {
  subjectId: string;
  /** The introduction the complaint is about, if it arose in one. */
  introductionId?: string | null;
  category: string;
  details: string;
};

export type ReportError =
  | "unknown_category"
  | "details_too_long"
  | "cannot_report_self"
  | "not_your_introduction"
  | "no_contact";

function isReportCategory(value: string): value is ReportCategory {
  return (REPORT_CATEGORIES as readonly string[]).includes(value);
}

/**
 * Have these two ever met inside the product? True when either answered a
 * question the other asked, or there has been an introduction between them.
 */
async function haveHadContact(db: Db, a: string, b: string): Promise<boolean> {
  const answered = await db
    .select({ id: answers.id })
    .from(answers)
    .innerJoin(questions, eq(answers.questionId, questions.id))
    .where(
      or(
        and(eq(answers.answererId, a), eq(questions.askerId, b)),
        and(eq(answers.answererId, b), eq(questions.askerId, a)),
      ),
    )
    .limit(1);
  if (answered.length > 0) return true;

  const introduced = await db
    .select({ id: introductions.id })
    .from(introductions)
    .where(introductionBetween(a, b))
    .limit(1);
  return introduced.length > 0;
}

/**
 * Files a report about another member.
 *
 * Only someone who has had contact with a person can report them. Without
 * that check a report form would answer the question "is this id a member?"
 * for anyone, and would let a stranger hide a profile they have never seen.
 */
export async function reportMember(
  db: Db,
  reporterId: string,
  input: ReportInput,
  now: Date,
): Promise<Result<{ reportId: string; hiddenNow: boolean }, ReportError>> {
  return fileReport(db, reporterId, input, { mayHideAtOnce: true }, now);
}

/**
 * Checks and stores a report. `mayHideAtOnce` is false when the reporter must
 * not be able to take a profile down before a person has looked: the report
 * is then filed for review like any other, whatever its category.
 */
async function fileReport(
  db: Db,
  reporterId: string,
  input: ReportInput,
  options: { mayHideAtOnce: boolean },
  now: Date,
): Promise<Result<{ reportId: string; hiddenNow: boolean }, ReportError>> {
  const { subjectId, category } = input;
  const details = input.details.trim();
  const introductionId = input.introductionId ?? null;

  if (!isReportCategory(category)) return fail("unknown_category", "Please choose what the report is about.");
  if (details.length > REPORT_DETAILS_MAX_CHARS) {
    return fail("details_too_long", `Please keep the details to ${REPORT_DETAILS_MAX_CHARS} characters or fewer.`);
  }
  if (subjectId === reporterId) return fail("cannot_report_self", "You cannot report yourself.");

  // A named introduction can later have its fee refunded, so it must really
  // be one between these two people, not any id the form happened to send.
  if (introductionId !== null) {
    const named = await db
      .select({ id: introductions.id })
      .from(introductions)
      .where(and(eq(introductions.id, introductionId), introductionBetween(reporterId, subjectId)))
      .limit(1);
    if (named.length === 0) {
      return fail("not_your_introduction", "That introduction is not one between you and this member.");
    }
  }

  if (!(await haveHadContact(db, reporterId, subjectId))) {
    return fail("no_contact", "You can report only someone you have been in contact with here.");
  }

  const hiddenNow = options.mayHideAtOnce && AUTO_HIDE_CATEGORIES.includes(category);
  const reportId = await db.transaction(async (tx) => {
    const [report] = await tx
      .insert(reports)
      .values({
        reporterId,
        subjectId,
        subjectRef: subjectRefFor(subjectId),
        introductionId,
        category,
        details,
        status: "open",
        createdAt: now,
      })
      .returning({ id: reports.id });
    // Hidden in the same step as the report is stored, so there is no moment
    // at which the complaint exists and the profile is still on show.
    if (hiddenNow) {
      await tx.update(members).set({ hiddenPendingReview: true }).where(eq(members.userId, subjectId));
    }
    return report.id;
  });

  await recordEvent(db, { type: "report_filed", userId: reporterId, meta: { reportId, category, hiddenNow }, now });
  return { ok: true, reportId, hiddenNow };
}

/**
 * A report made through an answer: everything but the person and the
 * introduction, both of which the server works out from the answer.
 */
export type ReportByAnswerInput = Omit<ReportInput, "subjectId" | "introductionId">;

/**
 * Reports the person who asked the question an answer of mine replies to.
 *
 * As with `blockByAnswer`, the writer names his own answer and never learns
 * who asked: the result has the shape of `reportMember`'s, and an answer that
 * is not his is refused exactly like one that does not exist.
 *
 * If she has never introduced herself to him, he has seen nothing of her but
 * her question, so nothing she did can call for hiding her before a person
 * has looked. The report is filed for review and nothing is hidden: otherwise
 * anyone could take an asker's profile and question down by answering it,
 * and watch the question vanish to learn that it worked.
 *
 * The introduction the report is about is the one made through this answer,
 * if there is one, found here rather than taken from the form. Carrying it
 * means an upheld report can return the fee he paid for it.
 */
export async function reportByAnswer(
  db: Db,
  actorId: string,
  answerId: string,
  input: ReportByAnswerInput,
  now: Date,
): Promise<Result<{ reportId: string; hiddenNow: boolean }, ReportError | "not_found">> {
  const askerId = await askerOfMyAnswer(db, actorId, answerId);
  if (askerId === null) return fail("not_found", ANSWER_NOT_FOUND);

  const throughThisAnswer = await db
    .select({ id: introductions.id })
    .from(introductions)
    .where(eq(introductions.answerId, answerId))
    .limit(1);
  const introduced = await db
    .select({ id: introductions.id })
    .from(introductions)
    .where(introductionBetween(actorId, askerId))
    .limit(1);

  return fileReport(
    db,
    actorId,
    { ...input, subjectId: askerId, introductionId: throughThisAnswer[0]?.id ?? null },
    { mayHideAtOnce: introduced.length > 0 },
    now,
  );
}

// ------------------------------------------------------ the founder's queue

/** When a report must have been dealt with: two hours for the kinds that hide a profile, seven days otherwise. */
function dueByFor(category: ReportCategory, createdAt: Date): Date {
  return AUTO_HIDE_CATEGORIES.includes(category)
    ? addHours(createdAt, TAKEDOWN_HOURS)
    : addDays(createdAt, GRIEVANCE_DAYS);
}

export type ReportLine = {
  id: string;
  category: ReportCategory;
  categoryLabel: string;
  details: string;
  status: ReportStatus;
  action: ReportAction | null;
  createdAt: Date;
  dueBy: Date;
  /** Still waiting after its due time. */
  overdue: boolean;
  /** Null when the reported member has since deleted their account. */
  subjectId: string | null;
  subjectName: string | null;
  subjectHidden: boolean;
  /** Null when the reporter has since deleted their account. */
  reporterName: string | null;
};

/** Every report, newest first, for the founder's moderation page. */
export async function listReports(
  db: Db,
  founderId: string,
  now: Date,
): Promise<Result<{ reports: ReportLine[] }, "not_allowed">> {
  if (!(await isFounder(db, founderId))) return fail("not_allowed", "Only the founder can see reports.");

  // The users table is joined twice, once for each person in the report.
  const subject = alias(users, "subject");
  const reporter = alias(users, "reporter");
  const rows = await db
    .select({
      id: reports.id,
      category: reports.category,
      details: reports.details,
      status: reports.status,
      action: reports.action,
      createdAt: reports.createdAt,
      subjectId: reports.subjectId,
      subjectName: subject.displayName,
      subjectHidden: members.hiddenPendingReview,
      reporterName: reporter.displayName,
    })
    .from(reports)
    .leftJoin(subject, eq(subject.id, reports.subjectId))
    .leftJoin(members, eq(members.userId, reports.subjectId))
    .leftJoin(reporter, eq(reporter.id, reports.reporterId))
    .orderBy(desc(reports.createdAt));

  return {
    ok: true,
    reports: rows.map((row) => {
      const dueBy = dueByFor(row.category, row.createdAt);
      return {
        ...row,
        categoryLabel: REPORT_CATEGORY_LABELS[row.category],
        dueBy,
        overdue: row.status !== "resolved" && now > dueBy,
        subjectHidden: row.subjectHidden ?? false,
      };
    }),
  };
}

export type ResolveError = "not_allowed" | "unknown_action" | "not_found" | "already_resolved";

function isReportAction(value: string): value is ReportAction {
  return (REPORT_ACTIONS as readonly string[]).includes(value);
}

/**
 * The founder's decision on a report.
 *
 *   dismissed  nothing was wrong; the profile is shown again
 *   warned     the profile is shown again and the member is reminded of the rules
 *   suspended  the member is removed: nobody sees them, they see nobody, every
 *              introduction of theirs ends, and the fee of the introduction
 *              the report was about is returned
 *
 * The reporter is told only that the report was looked at. What happened to
 * the other person is that person's business.
 */
export async function resolveReport(
  db: Db,
  founderId: string,
  reportId: string,
  action: string,
  now: Date,
): Promise<Result<{ reportId: string; action: ReportAction; refundedInr: number }, ResolveError>> {
  if (!(await isFounder(db, founderId))) return fail("not_allowed", "Only the founder can decide on a report.");
  if (!isReportAction(action)) return fail("unknown_action", "Please choose dismiss, warn or suspend.");

  const outcome = await db.transaction(async (tx) => {
    // The row is locked so that two decisions made at the same moment cannot both be applied.
    const [report] = await tx.select().from(reports).where(eq(reports.id, reportId)).limit(1).for("update");
    if (!report) return { error: "not_found" as const };
    if (report.status === "resolved") return { error: "already_resolved" as const };

    await tx
      .update(reports)
      .set({ status: "resolved", action, resolvedAt: now, acknowledgedAt: report.acknowledgedAt ?? now })
      .where(eq(reports.id, reportId));

    let ended: { askerId: string; answererId: string }[] = [];
    // The subject id is empty when the reported member has deleted their
    // account. The report is still closed; there is nobody left to act on.
    if (report.subjectId !== null) {
      if (action === "suspended") {
        await tx.update(members).set({ status: "suspended" }).where(eq(members.userId, report.subjectId));
        // Ended by neither of the two people, so `endedBy` stays empty.
        ended = await tx
          .update(introductions)
          .set({ status: "closed", endedAt: now, endedBy: null, endReason: "member_suspended" })
          .where(
            and(
              or(eq(introductions.askerId, report.subjectId), eq(introductions.answererId, report.subjectId)),
              inArray(introductions.status, LIVE),
            ),
          )
          .returning({ askerId: introductions.askerId, answererId: introductions.answererId });
      }

      // This review is over, so the profile need not stay hidden for it. It
      // stays hidden only if another serious report about the same person is
      // still waiting: closing one complaint must not undo the protection of
      // another.
      const stillWaiting = await tx
        .select({ id: reports.id })
        .from(reports)
        .where(
          and(
            eq(reports.subjectId, report.subjectId),
            ne(reports.status, "resolved"),
            inArray(reports.category, [...AUTO_HIDE_CATEGORIES]),
          ),
        )
        .limit(1);
      await tx
        .update(members)
        .set({ hiddenPendingReview: stillWaiting.length > 0 })
        .where(eq(members.userId, report.subjectId));
    }

    return { report, ended };
  });

  if ("error" in outcome) {
    return outcome.error === "not_found"
      ? fail("not_found", "We could not find that report.")
      : fail("already_resolved", "That report has already been decided.");
  }
  const { report, ended } = outcome;

  let refundedInr = 0;
  if (action === "suspended" && report.introductionId !== null) {
    refundedInr = await refundIntroductionFee(db, report.introductionId, "The introduction was ended after a review.", now);
  }

  if (report.subjectId !== null) {
    if (action === "warned") {
      await notify(db, {
        toUserId: report.subjectId,
        subject: "A complaint about you was reviewed",
        body:
          "Another member made a complaint about you and we have reviewed it. Please read the rules again: " +
          "be who you say you are, never ask anyone for money, never share or threaten to share anyone's pictures " +
          "or messages, and stop when someone asks you to. A further complaint may end your membership.",
        link: "/legal/rules",
        now,
      });
    }
    if (action === "suspended") {
      await notify(db, {
        toUserId: report.subjectId,
        subject: "Your membership has been suspended",
        body:
          "A complaint about you was reviewed and your membership has been suspended. Your introductions have " +
          "ended and other members can no longer see you. If you believe this is a mistake, write to the " +
          "Grievance Officer.",
        link: "/legal/grievance",
        now,
      });
      for (const introduction of ended) {
        await tellIntroductionEnded(db, otherSide(introduction, report.subjectId), now);
      }
    }
  }

  if (report.reporterId !== null) {
    await notify(db, {
      toUserId: report.reporterId,
      subject: "Your report was reviewed",
      body:
        "Thank you for telling us. A person has read your report and decided what to do under our rules. " +
        "To protect everyone's privacy we do not share what was decided about another member.",
      link: "/legal/rules",
      now,
    });
  }

  return { ok: true, reportId, action, refundedInr };
}
