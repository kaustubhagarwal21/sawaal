import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq, ne, or, sql } from "drizzle-orm";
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
import { answers, blocks, events, introductions, members, questions, reports, tombstones, users } from "@/db/schema";
import { isId } from "@/lib/ids";
import { addDays, addHours } from "@/lib/time";

import { isLiveAt, liveIntroductionAt } from "./lapses";
import { notify, recordEvent } from "./notices";
import { REFUND_REASONS, refundIntroductionFee, refundWhenAnswererEnds, refundWhenAskerEnds } from "./refunds";
import { fail, type Result } from "./result";
import { outOfHerHands } from "./visibility";

/**
 * Blocking, reporting, and the founder's review of reports.
 *
 * A block is private and immediate: the two people can never see each other
 * again and nobody is told why. A report goes to a person for review, and the
 * most serious kinds can hide the reported profile at once, before anyone has
 * looked, because the law allows two hours and nobody is awake at 3 am
 * (`fileReport` decides when, and the grievance page lists the cases).
 */

/** How much a member may write when describing what happened; the value lives in the rules. */
export { REPORT_DETAILS_MAX_CHARS };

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
export async function tellIntroductionEnded(db: Db, toUserId: string, now: Date): Promise<void> {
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
 * introduction still going between them ends at once. (An offer whose time
 * had already run out is not going: it lapsed, and is left to be written
 * down as a lapse.)
 *
 * When she blocks someone who had said yes to her and paid, the refund rule
 * of a withdrawal applies (`refundWhenAskerEnds`): a block is one more way of
 * ending it, and must not be a way to keep his fee. When he blocks her, he
 * chose to end it, and nothing goes back, unless her silence had already
 * earned him the fee back (`refundWhenAnswererEnds`), as when he closes it: a
 * refund he was owed is paid here rather than lost.
 *
 * The blocked person is told only that the introduction has ended, and a
 * refund, if any, gives the same reasons as after a withdrawal or a close.
 */
export async function blockMember(
  db: Db,
  blockerId: string,
  blockedId: string,
  now: Date,
): Promise<Result<{ introductionsEnded: number }, BlockError>> {
  if (blockerId === blockedId) return fail("cannot_block_self", "You cannot block yourself.");
  const notFound = fail("not_found", "We could not find that member.");
  if (!isId(blockedId)) return notFound;

  const known = await db.select({ id: users.id }).from(users).where(eq(users.id, blockedId)).limit(1);
  if (known.length === 0) return notFound;

  // The block, the ending of the introduction and any refund must all happen:
  // a block that left a conversation open would not be a block.
  const ended = await db.transaction(async (tx) => {
    await tx.insert(blocks).values({ blockerId, blockedId, at: now }).onConflictDoNothing();
    // Held while the refund is decided, as a withdrawal holds it.
    const live = await tx
      .select()
      .from(introductions)
      .where(and(introductionBetween(blockerId, blockedId), liveIntroductionAt(now)))
      .for("update");
    for (const introduction of live) {
      const refundReason =
        introduction.askerId === blockerId
          ? await refundWhenAskerEnds(tx, introduction, now)
          : await refundWhenAnswererEnds(tx, introduction, now);
      await tx
        .update(introductions)
        .set({ status: "closed", endedAt: now, endedBy: blockerId, endReason: "blocked" })
        .where(eq(introductions.id, introduction.id));
      if (refundReason !== null) await refundIntroductionFee(tx, introduction.id, refundReason, now);
    }
    return live.length;
  });

  if (ended > 0) await tellIntroductionEnded(db, blockedId, now);
  return { ok: true, introductionsEnded: ended };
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
 * Whether an introduction she made through one of his answers has told him
 * who she is: it is still going (waiting for his reply, or a conversation),
 * or he replied to it (said yes or stepped back). It is the test that decides
 * whether his list of introductions shows her name (`summarise` in
 * introductions.ts), whichever of the two is out of view at the moment, and
 * whether his data export does (`exportMyData` in account.ts). An
 * introduction she withdrew, or that lapsed or was ended, before he replied
 * leaves her nameless to him, as if she had never made it.
 *
 * Whatever he does through that answer against the person who asked rests on
 * it: a block of the person (`blockByAnswer`), a report that hides her at once
 * (`reportByAnswer`), which answer the menu on her profile page names
 * (`myAnswerIntroducedBy` in introductions/lookups.ts), and whether "Stop
 * showing my profile" changes nothing (`takeBackAnswer`). So none of them can
 * act on someone his own screens have not named.
 */
export function introductionNamesHer(
  introduction: { status: IntroductionStatus; createdAt: Date; respondedAt: Date | null },
  now: Date,
): boolean {
  return isLiveAt(introduction, now) || introduction.respondedAt !== null;
}

/** The introduction she made through this answer, if any: one answer can lead to one introduction at most. */
async function introductionThrough(db: Db, answerId: string) {
  const [through] = await db
    .select({
      id: introductions.id,
      status: introductions.status,
      createdAt: introductions.createdAt,
      respondedAt: introductions.respondedAt,
    })
    .from(introductions)
    .where(eq(introductions.answerId, answerId))
    .limit(1);
  return through;
}

/**
 * Whether Block, in a menu that names one of his answers, would block the
 * person who asked: only once she has introduced herself through that very
 * answer and it names her to him (`introductionNamesHer`). Otherwise he has
 * not been told who she is, and pressing it takes the answer back instead
 * (`blockByAnswer`), so a menu must not offer it as a block. False for an
 * answer that is not his.
 */
export async function blockThroughAnswerNamesHer(db: Db, actorId: string, answerId: string, now: Date): Promise<boolean> {
  if ((await askerOfMyAnswer(db, actorId, answerId)) === null) return false;
  const through = await introductionThrough(db, answerId);
  return through !== undefined && introductionNamesHer(through, now);
}

/**
 * Takes one of his answers back, unless an introduction through it names her
 * to him. Stored in the column that already means the answer has left her
 * hands, `slotReturnedAt`: from then on it shows her nothing of him and
 * nothing more can be done with it (`wasTakenBack`, src/lib/answer-return.ts).
 * The slot it used stays used.
 *
 * Nothing is written for an answer already out of her hands (`outOfHerHands`):
 * one taken back before, or an undecided one whose days are up, whether or not
 * the job that returns slots (`returnUnreadSlots`) has marked it yet. Such an
 * answer shows her nothing of him already. Marking an unmarked one here would
 * also keep that job from giving its slot back and telling him that it was
 * not read in time, which is what happened to it. His page may have been
 * drawn a moment before its days were up, so this is reached; the result says
 * that the answer was taken back, which is true of it too.
 *
 * The answer's row is held while this is decided, as every change to an
 * answer holds it (answers.ts, and `introduce`, which holds it too). So an
 * introduction through it, a keep, or the job that returns slots, arriving at
 * the same moment, either lands first and is seen here, or waits and then
 * finds the answer taken back.
 *
 * Returns "gone" when the answer no longer exists.
 */
async function takeBackUnlessNamed(db: Db, answerId: string, now: Date): Promise<"taken_back" | "names_her" | "gone"> {
  return db.transaction(async (tx) => {
    const [held] = await tx
      .select({ decision: answers.decision, slotReturnedAt: answers.slotReturnedAt, createdAt: answers.createdAt })
      .from(answers)
      .where(eq(answers.id, answerId))
      .for("update");
    if (!held) return "gone";
    const through = await introductionThrough(tx, answerId);
    if (through !== undefined && introductionNamesHer(through, now)) return "names_her";
    if (!outOfHerHands(held, now)) {
      await tx.update(answers).set({ slotReturnedAt: now }).where(eq(answers.id, answerId));
    }
    return "taken_back";
  });
}

/** What pressing it did: blocked the person who asked, or took his answer back. */
export type BlockByAnswerOutcome = "blocked" | "taken_back";

/**
 * Block, pressed by the writer of an answer in the menu that names it (on the
 * page of an introduction made through it, or on the profile page of the
 * person who made it), against the person who asked the question it replies
 * to.
 *
 * An answerer must never hold the asker's id, so he names his own answer and
 * the server works out who asked. What happens depends on whether he has been
 * told who she is, and on nothing else:
 *
 *   - She introduced herself through this very answer and it names her to him
 *     (`introductionNamesHer`): he knows who she is, and she is blocked, as
 *     `blockMember` blocks anyone.
 *   - Otherwise he does not know who she is, so he cannot act on the person:
 *     he acts on his own answer and takes it back (`takeBackUnlessNamed`), as
 *     "Stop showing my profile" on his Seen-by list does (`takeBackAnswer`).
 *     No block is written, and nothing that exists through any other answer
 *     (an introduction, a conversation, a line of his Seen-by list) is
 *     touched. If a block of the person were written here, and the person who
 *     asked were someone he knows by name through another question, that
 *     conversation would end at that moment and he would learn who asked:
 *     any of his answers could be used as such a probe.
 *
 * Taking an answer back is not a block of the person: a question she asks
 * later can still reach him. That is the price of his not knowing who she is.
 *
 * The result says nothing about her: which of the two happened depends only
 * on his own answer, and an answer that is not his is refused exactly like
 * one that does not exist.
 */
export async function blockByAnswer(
  db: Db,
  actorId: string,
  answerId: string,
  now: Date,
): Promise<Result<{ outcome: BlockByAnswerOutcome; introductionsEnded: number }, BlockError>> {
  const askerId = await askerOfMyAnswer(db, actorId, answerId);
  if (askerId === null) return fail("not_found", ANSWER_NOT_FOUND);

  const takenBack = await takeBackUnlessNamed(db, answerId, now);
  if (takenBack === "gone") return fail("not_found", ANSWER_NOT_FOUND);
  if (takenBack === "taken_back") return { ok: true, outcome: "taken_back", introductionsEnded: 0 };

  const blocked = await blockMember(db, actorId, askerId, now);
  if (!blocked.ok) return blocked;
  return { ok: true, outcome: "blocked", introductionsEnded: blocked.introductionsEnded };
}

export type TakeBackError = "not_found" | "introduced";

/**
 * Why "Stop showing my profile" changed nothing. The words depend only on his
 * own answer, and his list of introductions already names the person, so they
 * tell him nothing new about who asked.
 */
const INTRODUCED_THROUGH_IT =
  "They have introduced themselves to you through this answer since you opened this page, so nothing was changed. " +
  "You will find them in your introductions.";

/**
 * "Stop showing my profile to this person", pressed on the Seen-by line of
 * someone whose question he answered and who had not introduced herself when
 * his list was drawn. It takes his answer back (`takeBackUnlessNamed`) and
 * does nothing else: no block is written, and nothing that exists through any
 * other answer is touched, as with Block for such an answer (`blockByAnswer`).
 *
 * It differs from Block in one case: an introduction through that answer
 * names her to him by the moment he presses (she introduced herself after the
 * list was drawn, and the page can stay open for hours). Block would then
 * block her. This button says beforehand that it is not a block, and a block
 * would end every introduction between the two of them, a paid conversation
 * through another question included. Nor may the answer be taken back from
 * under an introduction that is going. So nothing changes, and he is told that
 * they introduced themselves and where to find them: what to do next is his
 * to choose from his introductions, which now name her.
 *
 * Whether it refuses depends only on his own answer and on what his own list
 * of introductions shows him (`introductionNamesHer`), so neither the result
 * nor its words say anything about who asked. An answer that is not his is
 * refused exactly like one that does not exist.
 */
export async function takeBackAnswer(
  db: Db,
  actorId: string,
  answerId: string,
  now: Date,
): Promise<Result<object, TakeBackError>> {
  if ((await askerOfMyAnswer(db, actorId, answerId)) === null) return fail("not_found", ANSWER_NOT_FOUND);

  const takenBack = await takeBackUnlessNamed(db, answerId, now);
  if (takenBack === "gone") return fail("not_found", ANSWER_NOT_FOUND);
  if (takenBack === "names_her") return fail("introduced", INTRODUCED_THROUGH_IT);
  return { ok: true };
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

const NO_CONTACT = "You can report only someone you have been in contact with here.";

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

/** The event every report writes when it is filed, saying among other things whether it hid its subject. */
const REPORT_FILED = "report_filed";

/**
 * Joins a report to the event filed with it, when that event says the report
 * hid its subject at once.
 *
 * Whether a report hid someone has no column of its own, but it is written
 * down, in the same transaction as the report and the hide, in the event that
 * records the report. Reading it back from there is exact: the reporter's
 * standing, the once-per-person rule and the route the report came by are
 * all counted as they were at that moment.
 */
function eventSaysItHidAtOnce() {
  return and(
    eq(events.type, REPORT_FILED),
    sql`${events.meta} ->> 'reportId' = ${reports.id}::text`,
    sql`${events.meta} ->> 'hiddenNow' = 'true'`,
  );
}

/**
 * Whether a report that hid this member at once is still waiting for review.
 * While one is, the profile stays hidden. A waiting report that never hid
 * anyone (a second complaint from the same reporter, one made while its
 * reporter was paused, one made through an answer by a writer who has not
 * been told who asked) keeps nobody hidden: if it did, it would hide on the
 * reporter's word after all, only later.
 */
export async function hiddenByAWaitingReport(tx: Db, subjectId: string): Promise<boolean> {
  const waiting = await tx
    .select({ id: reports.id })
    .from(reports)
    .innerJoin(events, eventSaysItHidAtOnce())
    .where(and(eq(reports.subjectId, subjectId), ne(reports.status, "resolved")))
    .limit(1);
  return waiting.length > 0;
}

/**
 * Whether a report may hide its subject on the reporter's word alone, before
 * a person has looked. Hiding first is there to meet a two-hour legal clock,
 * not to hand anyone a switch: so only a member in good standing (active and
 * not hidden themselves) can trigger it, and only once for any one person.
 * Once a report of theirs has hidden someone, a later complaint by the same
 * reporter about the same person is still filed and reviewed, but hides
 * nothing; nor does any complaint from someone paused, suspended or hidden.
 *
 * Only a report that itself hid her uses up that once. One that hid nothing
 * (an ordinary complaint, one made while the reporter was paused, one made
 * through an answer by a writer who has not been told who asked) does not.
 * If a report through such an answer counted, a later report about someone
 * he knows by name would hide her, and say so, exactly when the earlier one
 * was not about her, which would tell him who asked.
 */
async function mayHideOnTheirWord(tx: Db, reporterId: string, subjectId: string): Promise<boolean> {
  const [reporter] = await tx
    .select({ status: members.status, hidden: members.hiddenPendingReview })
    .from(members)
    .where(eq(members.userId, reporterId))
    .limit(1);
  if (!reporter || reporter.status !== "active" || reporter.hidden) return false;
  const hidHerBefore = await tx
    .select({ id: reports.id })
    .from(reports)
    .innerJoin(events, eventSaysItHidAtOnce())
    .where(and(eq(reports.reporterId, reporterId), eq(reports.subjectId, subjectId)))
    .limit(1);
  return hidHerBefore.length === 0;
}

/**
 * The value for `lastOutOfViewAt` in a write that takes a member out of view
 * (a hide, a suspension): now, if she was in view until this moment, and
 * otherwise the moment already stored. The column means the last moment she
 * went out of view, and a lapse of an introduction she made is judged by it
 * (`lapseLocksOut`): a second hide, or a suspension while she is hidden or
 * paused, is not such a moment, and dating it would make her look in view
 * until then. In an UPDATE every column named here still holds the value it
 * had before the write, so the test reads her standing as it was.
 */
function wentOutOfViewAt(now: Date) {
  return sql`case when ${members.status} = 'active' and not ${members.hiddenPendingReview} then ${now.toISOString()}::timestamptz else ${members.lastOutOfViewAt} end`;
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
  // Ids come from a form. One that is not even shaped like an id belongs to
  // nobody, and gets the same answer as a person never met.
  if (!isId(subjectId)) return fail("no_contact", NO_CONTACT);

  // A named introduction can later have its fee refunded, so it must really
  // be one between these two people, not any id the form happened to send.
  if (introductionId !== null) {
    if (!isId(introductionId)) {
      return fail("not_your_introduction", "That introduction is not one between you and this member.");
    }
    const named = await db
      .select({ id: introductions.id })
      .from(introductions)
      .where(and(eq(introductions.id, introductionId), introductionBetween(reporterId, subjectId)))
      .limit(1);
    if (named.length === 0) {
      return fail("not_your_introduction", "That introduction is not one between you and this member.");
    }
  }

  if (!(await haveHadContact(db, reporterId, subjectId))) return fail("no_contact", NO_CONTACT);

  const outcome = await db.transaction(async (tx) => {
    // The reported member's row is held first, as the founder's review holds
    // it, so a hide and a review of another report never cross: neither can
    // undo the other.
    await tx.select({ userId: members.userId }).from(members).where(eq(members.userId, subjectId)).for("update");
    const hiddenNow =
      options.mayHideAtOnce &&
      AUTO_HIDE_CATEGORIES.includes(category) &&
      (await mayHideOnTheirWord(tx, reporterId, subjectId));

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
      await tx
        .update(members)
        .set({ hiddenPendingReview: true, lastOutOfViewAt: wentOutOfViewAt(now) })
        .where(eq(members.userId, subjectId));
    }
    // Recorded in the same step too: the event is where later reports and
    // reviews read whether this one hid its subject (`eventSaysItHidAtOnce`).
    await recordEvent(tx, {
      type: REPORT_FILED,
      userId: reporterId,
      meta: { reportId: report.id, category, hiddenNow },
      now,
    });
    return { reportId: report.id, hiddenNow };
  });

  return { ok: true, ...outcome };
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
 * Hiding her at once is allowed only when his own screens name her through
 * this very answer: while the introduction she made through it is still
 * going (waiting for his reply, or a conversation), or once he has replied
 * to it (said yes or stepped back). Then he already knows who she is, and
 * hiding her tells him nothing new. It is the test that decides whether his
 * list of introductions shows her name (`introductionNamesHer`), and the one
 * a block through an answer uses.
 *
 * Otherwise the report is filed for review, whatever its kind, and he is told
 * only that it was sent. Through an answer with no introduction he has seen
 * nothing of her but her question; an introduction she withdrew, or that
 * lapsed or was ended, before he replied leaves her nameless to him, as if
 * she had never made it. Nothing she did can then call for hiding her before
 * a person has looked, and hiding her would tell him who asked: anywhere he
 * knows her by name she would go dark at that moment. It would also let
 * anyone take an asker's profile and question down by answering it. An
 * introduction between the two through some other answer makes no
 * difference, for the same reason.
 *
 * The introduction the report is about is the one made through this answer,
 * if there is one, in whatever state, found here rather than taken from the
 * form. Carrying it means an upheld report can return the fee he paid for it.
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

  const throughThisAnswer = await introductionThrough(db, answerId);
  const namesHer = throughThisAnswer !== undefined && introductionNamesHer(throughThisAnswer, now);

  return fileReport(
    db,
    actorId,
    { ...input, subjectId: askerId, introductionId: throughThisAnswer?.id ?? null },
    { mayHideAtOnce: namesHer },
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
 *   suspended  the member is removed: nobody sees them, they see nobody, and
 *              every introduction of theirs ends
 *
 * Money. A warning or a suspension upholds the report, and an upheld report
 * returns the fee of the introduction it was about, but only when the person
 * reported is the one who introduced herself: then the one who paid is not
 * the one at fault. A member who is reported and paid gets nothing back for
 * the report. A suspension also returns the fee of every other conversation
 * it ends with someone who paid to talk to the suspended member. When the
 * member suspended is the one who paid, the ending returns nothing, as when
 * he closes it himself, with the same one exception: a refund her silence had
 * already earned him (`refundWhenAnswererEnds`) is paid here. It was owed
 * before the decision, and the job that pays such refunds (`settleRefunds`)
 * never looks at a conversation the service ended, so it would otherwise
 * depend on whether that job happened to run first. All of it is written in
 * the same transaction as the decision, so a decision can never stand with
 * its refunds missing.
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
  if (!isId(reportId)) return fail("not_found", "We could not find that report.");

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
    let refundedInr = 0;
    const subjectId = report.subjectId;

    if (subjectId === null) {
      // The reported member deleted their account before this review. There
      // is nobody left to act on, but a suspension is noted on what their
      // account left behind (if they had verified with an eLitmus record), so
      // that joining again with that record is refused.
      if (action === "suspended") {
        await tx.update(tombstones).set({ suspendedAt: now }).where(eq(tombstones.subjectRef, report.subjectRef));
      }
      return { report, ended, refundedInr };
    }

    if (action !== "dismissed" && report.introductionId !== null) {
      const [about] = await tx
        .select({ askerId: introductions.askerId })
        .from(introductions)
        .where(eq(introductions.id, report.introductionId));
      if (about?.askerId === subjectId) {
        refundedInr += await refundIntroductionFee(tx, report.introductionId, REFUND_REASONS.reportUpheld, now);
      }
    }

    if (action === "suspended") {
      // Introductions first, then the member, the same order the lapse job uses, so the two never wait on each other.
      const live = await tx
        .select({
          id: introductions.id,
          askerId: introductions.askerId,
          answererId: introductions.answererId,
          status: introductions.status,
          feeBasis: introductions.feeBasis,
          respondedAt: introductions.respondedAt,
        })
        .from(introductions)
        .where(
          and(
            or(eq(introductions.askerId, subjectId), eq(introductions.answererId, subjectId)),
            liveIntroductionAt(now),
          ),
        )
        .for("update");
      await tx
        .update(members)
        .set({ status: "suspended", lastOutOfViewAt: wentOutOfViewAt(now) })
        .where(eq(members.userId, subjectId));
      for (const introduction of live) {
        // Decided from the row as it was held, before it is closed.
        const refundReason =
          introduction.askerId === subjectId
            ? REFUND_REASONS.endedEarly
            : await refundWhenAnswererEnds(tx, introduction, now);
        // Ended by neither of the two people, so `endedBy` stays empty.
        await tx
          .update(introductions)
          .set({ status: "closed", endedAt: now, endedBy: null, endReason: "member_suspended" })
          .where(eq(introductions.id, introduction.id));
        if (refundReason !== null) {
          refundedInr += await refundIntroductionFee(tx, introduction.id, refundReason, now);
        }
      }
      ended = live;
    }

    // This review is over, so the profile need not stay hidden for it. It
    // stays hidden only if another report that hid it at once is still
    // waiting: closing one complaint must not undo the protection of another.
    // A waiting report that never hid her does not start hiding her now: a
    // report made through an answer by a writer who has not been told who
    // asked would otherwise hide her at the next review of anything about
    // her, and the writer, if he also knows her by name, would see her go and
    // learn who asked. The row is held before looking, so a serious report
    // filed at this moment either is seen here or hides the profile after this.
    await tx.select({ userId: members.userId }).from(members).where(eq(members.userId, subjectId)).for("update");
    await tx
      .update(members)
      .set({ hiddenPendingReview: await hiddenByAWaitingReport(tx, subjectId) })
      .where(eq(members.userId, subjectId));

    return { report, ended, refundedInr };
  });

  if ("error" in outcome) {
    return outcome.error === "not_found"
      ? fail("not_found", "We could not find that report.")
      : fail("already_resolved", "That report has already been decided.");
  }
  const { report, ended, refundedInr } = outcome;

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
