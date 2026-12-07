import "server-only";

import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, max, notInArray, or, sql } from "drizzle-orm";
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core";

import { DEMO_MODE, FOUNDER_KEY, demoEmail } from "@/config/demo";
import type { AnswerTag } from "@/config/options";
import { ANSWERS_PER_QUESTION, QUESTION_OPEN_DAYS, UNREAD_RETURN_DAYS, WEEK_DAYS } from "@/config/rules";
import type { Db } from "@/db";
import { answers, appMeta, blocks, introductions, members, messages, questions, users } from "@/db/schema";
import { isEligible } from "@/lib/eligibility";
import { stableHash } from "@/lib/fair-draw";
import { tidy } from "@/lib/text-checks";
import { addDays, addHours } from "@/lib/time";
import { decideAnswer, passTheRest, questionFullNotice, replyToFollowup, returnUnreadSlots } from "@/server/answers";
import { excludedByAvoidLists } from "@/server/avoid";
import { sendMessage } from "@/server/chat";
import { filtersOf } from "@/server/eligibility";
import { factsFromRow, type MemberRow } from "@/server/facts";
import { DEFAULT_OPENING_LINE, introduce, respondYes, settleLapses } from "@/server/introductions";
import { rebalanceRoles } from "@/server/members";
import { notify, recordEvent } from "@/server/notices";
import { settleRefunds } from "@/server/payments";
import { admitWaiting } from "@/server/places";
import { postQuestion } from "@/server/questions";
import { recordProfileView } from "@/server/visibility";

import { ANSWER_BANK, CARD_KEYWORDS, STOCK_ANSWERS } from "./answer-bank";
import { ANSWERER_CHAT, ASKER_CHAT, CONSIDERED_ANSWER_HINTS } from "./chat-lines";
import { EVALUATORS, NAMED_ANSWERERS, NAMED_ASKERS, type AskerPersona } from "./personas";
import { isSeeded, rollCity, seedCity } from "./seed";

/**
 * The demo engine: what makes the hand-written personas act.
 *
 * An evaluator tries the app alone, so whatever she does as a real member has
 * to be met by someone. The engine looks at the database and the app's clock
 * and does whatever the personas would have done by now: answers to her
 * question, a yes to her introduction, a reply in a conversation, a read of
 * his answer. Each action is dated at the moment it was due, never later than
 * now, except an act that starts a clock running on a real member (a named
 * asker keeping his answer and introducing herself), which is dated at the run
 * itself so that he always has his whole time. Each action changes the state
 * that made it due, so a second run at the same moment finds nothing left to do.
 *
 * A "real member" is an evaluator persona or an account a visitor created.
 * Background members and named personas never act towards each other here;
 * the background city has its own simulation (see world.ts and seed.ts).
 *
 * Every act goes through the product's own server functions, so the rules
 * stay enforced. The one exception is a named answerer's answer, which is
 * inserted directly: he would otherwise run out of his weekly allowance after
 * one evaluator's question. It still respects her filters, blocks and lists.
 */

/** The demo city. Every persona lives here. */
export const DEMO_CITY = "bengaluru";

/** The app_meta key holding the app time of the last restore of the evaluator personas. */
export const RESTORED_META_KEY = "demo_restored_at";

/**
 * The personas' pace. These are demonstration timings, not product rules:
 * quick enough that an evaluator sees a reply within minutes, slow enough to
 * read as people. Each is measured from the moment that prompts it. The
 * restored evaluator states (evaluators.ts) are dated with the same pace, as
 * if the engine had produced them.
 */
export const DEMO_PACE = {
  /** Minutes after a real member posts at which the named answerers' answers arrive, one each. */
  answerOffsetsMinutes: [1, 3, 8, 20, 45, 120, 300, 540],
  /** A named answerer says yes this many minutes after a real asker introduces herself... */
  yesAfterMinutes: 5,
  /** ...writes his first message this many minutes after his yes... */
  answererFirstLineAfterMinutes: 2,
  /** ...and each later one this many minutes after her latest message. */
  answererReplyAfterMinutes: 3,
  /** He replies to a follow-up question this many minutes after it was asked. */
  followupReplyAfterMinutes: 45,
  /**
   * A named asker reads a real member's answer this many hours after it was
   * written. Keeping a considered one, and introducing herself, are dated at
   * the run that does them, because they start clocks that run on him.
   */
  namedReadAfterHours: 3,
  /** A considered answer she kept earlier without introducing herself leads to her introduction this many minutes later at the soonest. */
  introduceAfterMinutes: 10,
  /** Her first message comes this many minutes after his yes... */
  askerFirstLineAfterMinutes: 5,
  /** ...and each later one this many minutes after his latest. */
  askerReplyAfterMinutes: 4,
  /** A background asker reads, and passes, a real member's answer this many hours after it was written. */
  backgroundReadAfterHours: 6,
} as const;

/** Missed weeks a named asker catches up on in one run, so that one run stays short after a long gap. */
const REPOSTS_PER_RUN = 3;

/** A named asker counts an answer as considered only from this length (see `isConsideredAnswer`). */
const CONSIDERED_MIN_CHARS = 100;

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

// ================================================================== the cast

/** The hand-written accounts, found by their demo email addresses. */
export type Cast = {
  /** Persona key to user id. */
  evaluators: Map<string, string>;
  namedAnswerers: Map<string, string>;
  namedAskers: Map<string, string>;
  /** Every hand-written account, the founder included. Any other demo account is a background member. */
  handWritten: Set<string>;
};

export async function loadCast(db: Db): Promise<Cast> {
  const keys = [...EVALUATORS, ...NAMED_ANSWERERS, ...NAMED_ASKERS].map((persona) => persona.key);
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(and(inArray(users.email, [...keys, FOUNDER_KEY].map(demoEmail)), eq(users.isDemo, true)));
  const idByEmail = new Map(rows.map((row) => [row.email, row.id]));
  const pick = (list: readonly { key: string }[]) => {
    const found = new Map<string, string>();
    for (const persona of list) {
      const id = idByEmail.get(demoEmail(persona.key));
      if (id) found.set(persona.key, id);
    }
    return found;
  };
  return {
    evaluators: pick(EVALUATORS),
    namedAnswerers: pick(NAMED_ANSWERERS),
    namedAskers: pick(NAMED_ASKERS),
    handWritten: new Set(rows.map((row) => row.id)),
  };
}

function keyOf(map: Map<string, string>, userId: string): string | undefined {
  for (const [key, id] of map) if (id === userId) return key;
  return undefined;
}

/** True for an evaluator persona or a visitor's own account: the people the personas respond to. */
function isRealMember(id: AnyPgColumn, isDemo: AnyPgColumn, cast: Cast) {
  return or(eq(isDemo, false), inArray(id, [...cast.evaluators.values()]));
}

// =================================================== what the answerers write

/** Where a question's demo answers come from: the bank for one card, or each man's all-purpose answer. */
export type AnswerSource = { kind: "card"; cardId: string } | { kind: "stock" };

/**
 * The card a question in her own words is nearest to: the one whose keywords
 * appear most often among its words, the first card on a tie. Null when no
 * keyword appears at all, and then each man gives his all-purpose answer,
 * which says plainly that he cannot answer a question he has not seen.
 */
export function nearestCard(text: string): string | null {
  const words = new Set(text.toLowerCase().split(/[^a-z]+/).filter(Boolean));
  let best: string | null = null;
  let bestHits = 0;
  for (const [cardId, keywords] of Object.entries(CARD_KEYWORDS)) {
    const hits = keywords.filter((keyword) => words.has(keyword)).length;
    if (hits > bestHits) {
      best = cardId;
      bestHits = hits;
    }
  }
  return best;
}

export function answerSourceFor(question: { cardId: string | null; text: string }): AnswerSource {
  if (question.cardId !== null && ANSWER_BANK[question.cardId]) return { kind: "card", cardId: question.cardId };
  const nearest = nearestCard(question.text);
  return nearest === null ? { kind: "stock" } : { kind: "card", cardId: nearest };
}

/** What one named answerer writes to a question from this source, and what he says if asked a follow-up. */
export function namedAnswerFor(
  source: AnswerSource,
  key: string,
): { text: string; pasted: boolean; quality: AnswerTag | null; more: string } | null {
  if (source.kind === "card") {
    const banked = ANSWER_BANK[source.cardId]?.[key];
    return banked ? { text: banked.text, pasted: banked.pasted === true, quality: banked.quality, more: banked.more } : null;
  }
  const stock = STOCK_ANSWERS[key];
  return stock ? { text: stock.text, pasted: false, quality: null, more: stock.more } : null;
}

/**
 * The named answerers in the order they are wanted for one question.
 *
 * The mix is deliberate (see answer-bank.ts): both generic answers (one of
 * them pasted in), the one that runs on too long and one funny answer always
 * come, so that an evaluator sees at once what the labels and tags are for.
 * The specific and thoughtful answers fill the rest. Ties are broken by a hash
 * of the question, so a question always draws the same men and different
 * questions draw different ones.
 */
export function rankNamedAnswerers(questionId: string, source: AnswerSource, keys: readonly string[]): string[] {
  const byHash = [...keys].sort((a, b) => stableHash(`${questionId}:${a}`) - stableHash(`${questionId}:${b}`));
  if (source.kind === "stock") return byHash;
  const quality = (key: string) => ANSWER_BANK[source.cardId]?.[key]?.quality;
  const wanted = [
    ...byHash.filter((key) => quality(key) === "generic"),
    ...byHash.filter((key) => quality(key) === "too_long"),
    ...byHash.filter((key) => quality(key) === "funny").slice(0, 1),
    ...byHash.filter((key) => quality(key) === "specific" || quality(key) === "thoughtful"),
  ];
  return [...wanted, ...byHash.filter((key) => !wanted.includes(key))];
}

/**
 * The order in which the chosen men's answers arrive: shuffled by a hash, so
 * the weak ones do not all come first, followed by the men held in reserve.
 */
function arrivalOrder(questionId: string, ranked: readonly string[]): string[] {
  const chosen = ranked
    .slice(0, ANSWERS_PER_QUESTION)
    .sort((a, b) => stableHash(`${questionId}:arrival:${a}`) - stableHash(`${questionId}:arrival:${b}`));
  return [...chosen, ...ranked.slice(ANSWERS_PER_QUESTION)];
}

/**
 * Whether a named asker treats an answer as considered: long enough to say
 * something, with at least one concrete detail (a number, or a name or a
 * place written with a capital in mid-sentence), and none of the stock
 * phrases that would fit anyone. It is a simple check standing in for a
 * person reading, and the demo pages say so.
 */
export function isConsideredAnswer(text: string): boolean {
  const tidied = tidy(text);
  if (tidied.length < CONSIDERED_MIN_CHARS) return false;
  const lower = tidied.toLowerCase();
  if (CONSIDERED_ANSWER_HINTS.stockPhrases.some((phrase) => lower.includes(phrase))) return false;
  return hasConcreteDetail(tidied);
}

function hasConcreteDetail(text: string): boolean {
  if (/\d/.test(text)) return true;
  const words = text.split(" ");
  for (let index = 1; index < words.length; index += 1) {
    // A capital after a full stop only starts a sentence.
    if (/[.!?]["')]*$/.test(words[index - 1])) continue;
    const word = words[index].replace(/^[^A-Za-z]+/, "");
    if (/^[A-Z][a-z]/.test(word) || /^[A-Z]{2,}/.test(word)) return true;
  }
  return false;
}

// ======================================= named answerers answer real questions

type QuestionRow = typeof questions.$inferSelect;

/** A named answerer with what eligibility looks at. */
export type NamedAnswerer = { key: string; member: MemberRow; email: string };

async function loadNamedAnswerers(db: Db, cast: Cast): Promise<NamedAnswerer[]> {
  const ids = [...cast.namedAnswerers.values()];
  if (ids.length === 0) return [];
  const rows = await db
    .select({ member: members, email: users.email })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(inArray(members.userId, ids));
  return rows.flatMap((row) => {
    const key = keyOf(cast.namedAnswerers, row.member.userId);
    return key ? [{ key, member: row.member, email: row.email }] : [];
  });
}

/**
 * The named answerers who may answer this question: active, passing her
 * filters (with ages as they were when she posted), not blocked either way,
 * on neither side of an avoid list, and not already in a live introduction
 * with her. Only the allowance and the fair draw are set aside.
 */
export async function namedAnswerersWhoMayAnswer(db: Db, cast: Cast, question: QuestionRow): Promise<NamedAnswerer[]> {
  const askerRows = await db
    .select({ member: members, email: users.email })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(eq(members.userId, question.askerId))
    .limit(1);
  const asker = askerRows[0];
  if (!asker || asker.member.status !== "active" || asker.member.hiddenPendingReview) return [];

  const at = question.openedAt;
  const passing = (await loadNamedAnswerers(db, cast)).filter(
    ({ member }) =>
      member.status === "active" &&
      member.canAnswer &&
      !member.hiddenPendingReview &&
      isEligible(factsFromRow(member, at), factsFromRow(asker.member, at), filtersOf(question)),
  );
  if (passing.length === 0) return [];
  const ids = passing.map(({ member }) => member.userId);

  const blocked = await db
    .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, question.askerId), inArray(blocks.blockedId, ids)),
        and(eq(blocks.blockedId, question.askerId), inArray(blocks.blockerId, ids)),
      ),
    );
  const avoided = await excludedByAvoidLists(
    db,
    { id: question.askerId, email: asker.email },
    passing.map(({ member, email }) => ({ id: member.userId, email })),
  );
  const live = await db
    .select({ answererId: introductions.answererId })
    .from(introductions)
    .where(
      and(
        eq(introductions.askerId, question.askerId),
        inArray(introductions.answererId, ids),
        inArray(introductions.status, ["offered", "open"]),
      ),
    );

  const excluded = new Set([
    ...blocked.flatMap((row) => [row.blockerId, row.blockedId]),
    ...avoided,
    ...live.map((row) => row.answererId),
  ]);
  return passing.filter(({ member }) => !excluded.has(member.userId));
}

/**
 * Writes one named answerer's answer, with exactly the columns `submitAnswer`
 * writes and the same event, so that nothing downstream can tell it apart.
 */
export async function writeNamedAnswer(
  db: Db,
  entry: { questionId: string; answererId: string; text: string; pasted: boolean; at: Date },
): Promise<string> {
  const [row] = await db
    .insert(answers)
    .values({
      questionId: entry.questionId,
      answererId: entry.answererId,
      text: entry.text,
      pasted: entry.pasted,
      createdAt: entry.at,
    })
    .returning({ id: answers.id });
  await recordEvent(db, {
    type: "answer_written",
    userId: entry.answererId,
    meta: { questionId: entry.questionId, answerId: row.id, pasted: entry.pasted },
    now: entry.at,
  });
  return row.id;
}

/** The notice `submitAnswer` sends when the last place on a question is taken. */
async function notifyQuestionFull(db: Db, question: QuestionRow, at: Date): Promise<void> {
  await notify(db, { toUserId: question.askerId, ...questionFullNotice(question.id), now: at });
}

/**
 * Adds every named answer to this question that is due by `now`. The n-th
 * named answer arrives at the n-th offset after posting; real members' answers
 * take places too, and the question never holds more than its eight. The row
 * is locked, as `submitAnswer` locks it, so two runs cannot both take a place.
 * Returns how many answers were added.
 */
export async function addNamedAnswers(db: Db, cast: Cast, questionId: string, now: Date): Promise<number> {
  return db.transaction(async (tx) => {
    const locked = await tx.select().from(questions).where(eq(questions.id, questionId)).for("update");
    const question = locked[0];
    if (!question || question.status !== "open") return 0;
    if (addDays(question.openedAt, QUESTION_OPEN_DAYS) <= now) return 0;

    const written = await tx
      .select({ answererId: answers.answererId })
      .from(answers)
      .where(eq(answers.questionId, questionId));
    const answered = new Set(written.flatMap((row) => keyOf(cast.namedAnswerers, row.answererId) ?? []));
    let total = written.length;
    let namedSoFar = answered.size;
    const offsets = DEMO_PACE.answerOffsetsMinutes.slice(0, ANSWERS_PER_QUESTION);
    // The usual case on a page load: nothing is due yet, so stop before the heavier reads.
    if (total >= ANSWERS_PER_QUESTION || namedSoFar >= offsets.length) return 0;
    if (addMinutes(question.openedAt, offsets[namedSoFar]) > now) return 0;

    const allowed = await namedAnswerersWhoMayAnswer(tx, cast, question);
    const byKey = new Map(allowed.map((person) => [person.key, person]));
    const source = answerSourceFor(question);
    // Men who have already answered stay in the plan, so that who comes next does not shift between runs.
    const planned = [...cast.namedAnswerers.keys()].filter((key) => byKey.has(key) || answered.has(key));
    const order = arrivalOrder(question.id, rankNamedAnswerers(question.id, source, planned));

    let added = 0;
    for (const key of order) {
      if (total >= ANSWERS_PER_QUESTION || namedSoFar >= offsets.length) break;
      const person = byKey.get(key);
      if (answered.has(key) || !person) continue;
      const at = addMinutes(question.openedAt, offsets[namedSoFar]);
      if (at > now) break;
      const answer = namedAnswerFor(source, key);
      if (!answer) continue;

      await writeNamedAnswer(tx, {
        questionId,
        answererId: person.member.userId,
        text: answer.text,
        pasted: answer.pasted,
        at,
      });
      total += 1;
      namedSoFar += 1;
      added += 1;
      if (total === ANSWERS_PER_QUESTION) await notifyQuestionFull(tx, question, at);
    }
    return added;
  });
}

/**
 * Real members' open questions with a named answer due. A question that is
 * full, or has had all its named answers, is left out by the query itself,
 * so a run costs the same however many such questions there are.
 */
async function answerRealQuestions(db: Db, cast: Cast, now: Date): Promise<void> {
  const namedIds = [...cast.namedAnswerers.values()];
  if (namedIds.length === 0) return;
  const offsets = DEMO_PACE.answerOffsetsMinutes.slice(0, ANSWERS_PER_QUESTION);
  const named = sql<number>`count(${answers.id}) filter (where ${inArray(answers.answererId, namedIds)})`.mapWith(Number);
  const open = await db
    .select({ id: questions.id, openedAt: questions.openedAt, named })
    .from(questions)
    .innerJoin(users, eq(users.id, questions.askerId))
    .leftJoin(answers, eq(answers.questionId, questions.id))
    .where(
      and(
        eq(questions.status, "open"),
        gt(questions.openedAt, addDays(now, -QUESTION_OPEN_DAYS)),
        lte(questions.openedAt, now),
        isRealMember(users.id, users.isDemo, cast),
      ),
    )
    .groupBy(questions.id)
    .having(and(lt(count(answers.id), ANSWERS_PER_QUESTION), lt(named, offsets.length)))
    .orderBy(asc(questions.openedAt));
  for (const question of open) {
    // The next named answer arrives at its offset after posting.
    if (addMinutes(question.openedAt, offsets[question.named]) > now) continue;
    await addNamedAnswers(db, cast, question.id, now);
  }
}

// ============================================================ conversations

/** Which side of a conversation the persona is on, the lines it has, and how quickly it writes them. */
type Speaker = {
  side: "answerer" | "asker";
  /** Persona user id to its lines, in order. */
  lines: Map<string, readonly string[]>;
  firstAfterMinutes: number;
  replyAfterMinutes: number;
};

/** A conversation in which a persona's next line has fallen due, and when, with how many messages it held when that was worked out. */
export type LineDue = { introductionId: string; personaId: string; line: string; at: Date; messagesSeen: number };

/**
 * The open conversations, between a persona and a real member, in which the
 * persona's next scripted line is due: the first a little after the yes, and
 * after that one each time the other person has written. A persona never
 * writes twice in a row, and falls quiet when its lines run out. All of that
 * is decided by the query, so a conversation waiting on the other person
 * costs a run nothing, however many there are.
 */
async function linesDue(db: Db, cast: Cast, speaker: Speaker, now: Date): Promise<LineDue[]> {
  const counts = [...speaker.lines].filter(([, lines]) => lines.length > 0);
  if (counts.length === 0) return [];
  const persona = speaker.side === "answerer" ? introductions.answererId : introductions.askerId;
  const otherSide = speaker.side === "answerer" ? introductions.askerId : introductions.answererId;
  const other = alias(users, "other_person");

  // Her opening line came before his yes and is not part of the turn-taking.
  const afterYes = sql`${messages.createdAt} > ${introductions.respondedAt}`;
  const sent = sql<number>`count(${messages.id}) filter (where ${messages.senderId} = ${persona} and ${afterYes})`.mapWith(Number);
  const personaLast = sql<Date | null>`max(${messages.createdAt}) filter (where ${messages.senderId} = ${persona} and ${afterYes})`.mapWith(messages.createdAt);
  const otherLast = sql<Date | null>`max(${messages.createdAt}) filter (where ${messages.senderId} <> ${persona} and ${afterYes})`.mapWith(messages.createdAt);
  const lineCount = sql`(case ${persona} ${sql.join(
    counts.map(([id, lines]) => sql`when ${id}::uuid then ${lines.length}::int`),
    sql` `,
  )} else 0 end)`;
  const by = (minutes: number) => sql`${addMinutes(now, -minutes).toISOString()}::timestamptz`;
  const firstDue = sql`${introductions.respondedAt} <= ${by(speaker.firstAfterMinutes)}`;
  const replyDue = sql`${otherLast} <= ${by(speaker.replyAfterMinutes)}`;
  const otherWroteLast = sql`${otherLast} is not null and (${personaLast} is null or ${otherLast} > ${personaLast})`;

  const rows = await db
    .select({
      introductionId: introductions.id,
      personaId: persona,
      respondedAt: introductions.respondedAt,
      sent,
      personaLast,
      otherLast,
      messagesSeen: count(messages.id),
    })
    .from(introductions)
    .innerJoin(other, eq(other.id, otherSide))
    .leftJoin(messages, eq(messages.introductionId, introductions.id))
    .where(
      and(
        eq(introductions.status, "open"),
        isNotNull(introductions.respondedAt),
        inArray(
          persona,
          counts.map(([id]) => id),
        ),
        isRealMember(other.id, other.isDemo, cast),
      ),
    )
    .groupBy(introductions.id)
    .having(
      sql`${sent} < ${lineCount} and (
        (${sent} = 0 and ${firstDue} and (${otherLast} is null or ${replyDue}))
        or (${sent} > 0 and ${otherWroteLast} and ${replyDue})
      )`,
    );

  return rows.flatMap((row) => {
    const line = speaker.lines.get(row.personaId)?.[row.sent];
    if (line === undefined || row.respondedAt === null) return [];
    let at = row.sent === 0 ? addMinutes(row.respondedAt, speaker.firstAfterMinutes) : null;
    if (row.otherLast !== null && (row.personaLast === null || row.otherLast > row.personaLast)) {
      const reply = addMinutes(row.otherLast, speaker.replyAfterMinutes);
      if (at === null || reply > at) at = reply;
    }
    if (at === null || at > now) return [];
    return [{ introductionId: row.introductionId, personaId: row.personaId, line, at, messagesSeen: row.messagesSeen }];
  });
}

/**
 * Sends every persona line that is due on this side. Lines are written to
 * make sense after anything, because a persona cannot read what was said to
 * it (see chat-lines.ts).
 */
async function sendLinesDue(db: Db, cast: Cast, speaker: Speaker, now: Date): Promise<void> {
  for (const due of await linesDue(db, cast, speaker, now)) await sendLineIfUnchanged(db, due);
}

/**
 * Sends a persona's line only if the conversation still holds exactly the
 * messages it was chosen from. If anything was added since (by another run of
 * the engine, or by the other person), the line is left for the next run to
 * work out again, so a persona never repeats a line or writes twice in a row.
 * The introduction is locked, so two runs cannot both pass the check.
 * Returns whether the line was sent.
 */
export async function sendLineIfUnchanged(db: Db, due: LineDue): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.select({ id: introductions.id }).from(introductions).where(eq(introductions.id, due.introductionId)).for("update");
    const [held] = await tx.select({ n: count() }).from(messages).where(eq(messages.introductionId, due.introductionId));
    if (held.n !== due.messagesSeen) return false;
    const sent = await sendMessage(tx, due.personaId, due.introductionId, { body: due.line }, due.at);
    return sent.ok;
  });
}

/** Named answerers say yes to a real asker's introduction, talk, and reply to follow-up questions. */
async function answerersRespond(db: Db, cast: Cast, now: Date): Promise<void> {
  const namedIds = [...cast.namedAnswerers.values()];
  if (namedIds.length === 0) return;

  const waiting = await db
    .select({ id: introductions.id, answererId: introductions.answererId, createdAt: introductions.createdAt })
    .from(introductions)
    .innerJoin(users, eq(users.id, introductions.askerId))
    .where(
      and(
        eq(introductions.status, "offered"),
        inArray(introductions.answererId, namedIds),
        isRealMember(users.id, users.isDemo, cast),
      ),
    );
  for (const introduction of waiting) {
    const at = addMinutes(introduction.createdAt, DEMO_PACE.yesAfterMinutes);
    if (at > now) continue;
    // He pays like anyone else once his first introduction has been used: the checkout is pretend.
    await respondYes(db, introduction.answererId, introduction.id, { useWaiver: false, simulatePayment: "success" }, at);
  }

  await sendLinesDue(
    db,
    cast,
    {
      side: "answerer",
      lines: new Map([...cast.namedAnswerers].map(([key, id]) => [id, ANSWERER_CHAT[key] ?? []])),
      firstAfterMinutes: DEMO_PACE.answererFirstLineAfterMinutes,
      replyAfterMinutes: DEMO_PACE.answererReplyAfterMinutes,
    },
    now,
  );

  const asked = await db
    .select({
      answerId: answers.id,
      answererId: answers.answererId,
      askedAt: answers.followupAskedAt,
      cardId: questions.cardId,
      questionText: questions.text,
    })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .innerJoin(users, eq(users.id, questions.askerId))
    .where(
      and(
        inArray(answers.answererId, namedIds),
        isNotNull(answers.followupAskedAt),
        isNull(answers.followupReply),
        isRealMember(users.id, users.isDemo, cast),
      ),
    );
  for (const followup of asked) {
    if (followup.askedAt === null) continue;
    const at = addMinutes(followup.askedAt, DEMO_PACE.followupReplyAfterMinutes);
    const key = keyOf(cast.namedAnswerers, followup.answererId);
    if (at > now || !key) continue;
    const source = answerSourceFor({ cardId: followup.cardId, text: followup.questionText });
    const more = namedAnswerFor(source, key)?.more ?? STOCK_ANSWERS[key]?.more;
    if (more) await replyToFollowup(db, followup.answererId, followup.answerId, more, at);
  }
}

// ===================================== named askers read real members' answers

function askerPersona(cast: Cast, userId: string): AskerPersona | undefined {
  const key = keyOf(cast.namedAskers, userId);
  return NAMED_ASKERS.find((persona) => persona.key === key);
}

/** Whether these two already have an introduction waiting for his response, or a conversation under way. */
async function haveLiveIntroduction(db: Db, askerId: string, answererId: string): Promise<boolean> {
  const live = await db
    .select({ id: introductions.id })
    .from(introductions)
    .where(
      and(
        eq(introductions.askerId, askerId),
        eq(introductions.answererId, answererId),
        inArray(introductions.status, ["offered", "open"]),
      ),
    )
    .limit(1);
  return live.length > 0;
}

/**
 * A named asker introduces herself to the writer of an answer she has kept,
 * at `now`. She never does so twice to someone she is already introduced to
 * (he would hold two introductions from one person), and a refusal (he
 * blocked her, the keep ran out, or the question has had its two
 * introductions) ends it with a pass.
 */
async function introduceOrPass(
  db: Db,
  askerId: string,
  answer: { id: string; answererId: string },
  persona: AskerPersona,
  now: Date,
): Promise<void> {
  if (await haveLiveIntroduction(db, askerId, answer.answererId)) {
    await decideAnswer(db, askerId, answer.id, { decision: "pass" }, now);
    return;
  }
  const made = await introduce(db, askerId, answer.id, persona.script.openingLine || DEFAULT_OPENING_LINE, now);
  if (!made.ok) await decideAnswer(db, askerId, answer.id, { decision: "pass" }, now);
}

/**
 * Named askers read what real members wrote to them and follow their script:
 * a considered answer is kept (with a look at his profile) and, if her script
 * says so, followed by her introduction; anything else is passed. Then they
 * talk to whoever said yes, except Tanvi, who goes silent, so that the refund
 * of his fee can be seen.
 */
async function namedAskersAct(db: Db, cast: Cast, now: Date): Promise<void> {
  const askerIds = [...cast.namedAskers.values()];
  if (askerIds.length === 0) return;
  const writer = alias(users, "writer");

  const unread = await db
    .select({
      id: answers.id,
      answererId: answers.answererId,
      askerId: questions.askerId,
      text: answers.text,
      createdAt: answers.createdAt,
    })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .innerJoin(writer, eq(writer.id, answers.answererId))
    .where(
      and(
        inArray(questions.askerId, askerIds),
        isNull(answers.decision),
        isNull(answers.slotReturnedAt),
        isRealMember(writer.id, writer.isDemo, cast),
      ),
    )
    .orderBy(asc(answers.createdAt));
  for (const answer of unread) {
    const at = addHours(answer.createdAt, DEMO_PACE.namedReadAfterHours);
    if (at > now) continue;
    const persona = askerPersona(cast, answer.askerId);
    const considered = isConsideredAnswer(answer.text);
    // An answer that has waited the whole time any asker has to decide is
    // past keeping: whatever her script says, she passes it.
    const tooLate = addDays(answer.createdAt, UNREAD_RETURN_DAYS) <= now;
    const wouldIntroduce =
      considered &&
      !tooLate &&
      persona?.script.whenAnswerIsConsidered === "introduce" &&
      !(await haveLiveIntroduction(db, answer.askerId, answer.answererId));
    if (wouldIntroduce) {
      // A keep and an introduction start clocks that run on him, so they are
      // dated at this run and never in the past: after a quiet spell, an
      // introduction dated days ago could lapse, and lock him out, before he
      // ever saw it.
      await recordProfileView(db, answer.askerId, answer.answererId, now);
      await decideAnswer(db, answer.askerId, answer.id, { decision: "keep", tags: ["specific"] }, now);
      await introduceOrPass(db, answer.askerId, answer, persona, now);
    } else {
      await decideAnswer(db, answer.askerId, answer.id, { decision: "pass", tags: [considered ? "specific" : "generic"] }, at);
    }
  }

  const kept = await db
    .select({ id: answers.id, answererId: answers.answererId, askerId: questions.askerId, decidedAt: answers.decidedAt })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .innerJoin(writer, eq(writer.id, answers.answererId))
    .leftJoin(introductions, eq(introductions.answerId, answers.id))
    .where(
      and(
        inArray(questions.askerId, askerIds),
        eq(answers.decision, "keep"),
        isNull(introductions.id),
        // Not one its writer has since taken back: nothing more can be done
        // with it, so trying again on every run would only be refused again.
        isNull(answers.slotReturnedAt),
        isRealMember(writer.id, writer.isDemo, cast),
      ),
    )
    .orderBy(asc(answers.decidedAt));
  // A considered answer she kept in an earlier run and has not acted on yet.
  for (const answer of kept) {
    const persona = askerPersona(cast, answer.askerId);
    if (answer.decidedAt === null || persona?.script.whenAnswerIsConsidered !== "introduce") continue;
    if (addMinutes(answer.decidedAt, DEMO_PACE.introduceAfterMinutes) > now) continue;
    await introduceOrPass(db, answer.askerId, answer, persona, now);
  }

  // Tanvi has no lines: she goes silent.
  const lines = new Map(
    [...cast.namedAskers].map(([key, id]): [string, readonly string[]] => {
      const persona = NAMED_ASKERS.find((one) => one.key === key);
      return [id, !persona || persona.script.goesSilent ? [] : (ASKER_CHAT[key] ?? [])];
    }),
  );
  await sendLinesDue(
    db,
    cast,
    {
      side: "asker",
      lines,
      firstAfterMinutes: DEMO_PACE.askerFirstLineAfterMinutes,
      replyAfterMinutes: DEMO_PACE.askerReplyAfterMinutes,
    },
    now,
  );
}

/** Background askers read a real member's answer and pass it. Nobody can sign in as one, so nothing more is needed. */
async function backgroundAskersPass(db: Db, cast: Cast, now: Date): Promise<void> {
  const askerAccount = alias(users, "asker_account");
  const writer = alias(users, "writer");
  const unread = await db
    .select({ id: answers.id, askerId: questions.askerId, text: answers.text, createdAt: answers.createdAt })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .innerJoin(askerAccount, eq(askerAccount.id, questions.askerId))
    .innerJoin(writer, eq(writer.id, answers.answererId))
    .where(
      and(
        eq(askerAccount.isDemo, true),
        notInArray(askerAccount.id, [...cast.handWritten]),
        isNull(answers.decision),
        isNull(answers.slotReturnedAt),
        isRealMember(writer.id, writer.isDemo, cast),
      ),
    );
  for (const answer of unread) {
    const at = addHours(answer.createdAt, DEMO_PACE.backgroundReadAfterHours);
    if (at > now) continue;
    const tag: AnswerTag = isConsideredAnswer(answer.text) ? "specific" : "generic";
    await decideAnswer(db, answer.askerId, answer.id, { decision: "pass", tags: [tag] }, at);
  }
}

// ============================================================ weekly questions

/**
 * Each named asker asks her card again once a week, so that a real answerer
 * always finds her question open. A real member's answer is never passed in
 * bulk: she waits until she has read it herself (above). The background
 * answers on her old question are passed in one tap, as any asker may.
 */
async function namedAskersRepost(db: Db, cast: Cast, now: Date): Promise<void> {
  const askerIds = [...cast.namedAskers.values()];
  if (askerIds.length === 0) return;
  const writer = alias(users, "writer");

  for (let round = 0; round < REPOSTS_PER_RUN; round += 1) {
    const latest = await db
      .selectDistinctOn([questions.askerId])
      .from(questions)
      .where(inArray(questions.askerId, askerIds))
      .orderBy(questions.askerId, desc(questions.openedAt));
    const due = latest.filter((question) => addDays(question.openedAt, WEEK_DAYS) <= now);
    if (due.length === 0) return;

    let posted = 0;
    for (const question of due) {
      const persona = askerPersona(cast, question.askerId);
      if (!persona) continue;
      const realWaiting = await db
        .select({ id: answers.id })
        .from(answers)
        .innerJoin(questions, eq(questions.id, answers.questionId))
        .innerJoin(writer, eq(writer.id, answers.answererId))
        .where(
          and(
            eq(questions.askerId, question.askerId),
            isNull(answers.decision),
            isNull(answers.slotReturnedAt),
            isRealMember(writer.id, writer.isDemo, cast),
          ),
        )
        .limit(1);
      if (realWaiting.length > 0) continue;

      const [lastDecision] = await db
        .select({ at: max(answers.decidedAt) })
        .from(answers)
        .where(eq(answers.questionId, question.id));
      const weekUp = addDays(question.openedAt, WEEK_DAYS);
      const at = lastDecision?.at && lastDecision.at > weekUp ? lastDecision.at : weekUp;
      if (at > now) continue;

      const undecided = await db
        .selectDistinct({ questionId: answers.questionId })
        .from(answers)
        .innerJoin(questions, eq(questions.id, answers.questionId))
        .where(and(eq(questions.askerId, question.askerId), isNull(answers.decision), isNull(answers.slotReturnedAt)));
      for (const row of undecided) await passTheRest(db, question.askerId, row.questionId, at);

      const result = await postQuestion(
        db,
        question.askerId,
        {
          cardId: persona.question.cardId,
          minAge: question.minAge,
          maxAge: question.maxAge,
          intents: question.intents,
          requireSharedLanguage: question.requireSharedLanguage,
          requireSameHomeState: question.requireSameHomeState,
          showLanguagesInStub: question.showLanguagesInStub,
        },
        at,
      );
      if (result.ok) posted += 1;
    }
    if (posted === 0) return;
  }
}

// ===================================================================== run

/**
 * Does everything the personas and the clock owe by `now`, in the order the
 * demo was designed in: answers to real members' questions; the named
 * answerers' yes, messages and follow-up replies; the named askers' reading,
 * introductions and messages (Tanvi stays silent); background askers' passes;
 * the weekly questions; the background city; the product's own clock jobs.
 *
 * The background city comes before the clock jobs. After a few quiet days its
 * rows are days behind: an introduction he said yes to in an evening not yet
 * written still looks unanswered, an answer read in one still looks unread.
 * Run first, the jobs would end those as if nobody had acted and send notices
 * about it to background members. Rolled first, the city is up to date, and
 * the new questions it brings are counted when places are given out.
 */
export async function runEngine(db: Db, now: Date): Promise<void> {
  const cast = await loadCast(db);
  if (cast.handWritten.size === 0) return;

  await answerRealQuestions(db, cast, now);
  await answerersRespond(db, cast, now);
  await namedAskersAct(db, cast, now);
  await backgroundAskersPass(db, cast, now);
  await namedAskersRepost(db, cast, now);

  await rollCity(db, now);

  await settleLapses(db, now);
  await settleRefunds(db, now);
  await returnUnreadSlots(db, now);
  await admitWaiting(db, DEMO_CITY, now);
  await rebalanceRoles(db, DEMO_CITY, now);
}

// ============================================================== ensureDemo

/** The app_meta key holding the engine's state: the app time of its last run, and the lease of a run in progress (see `engineValue`). */
export const ENGINE_META_KEY = "demo_engine_at";
/** The app_meta key holding the wall-clock time, in milliseconds, of the last visit that counted as using the demo. */
export const LAST_VISIT_META_KEY = "demo_last_visit_ms";

/** However many pages are opened, the engine runs at most once in this many seconds of app time. */
const ENGINE_INTERVAL_SECONDS = 60;
/** While one request runs the engine, others leave it alone for up to this many real minutes. */
const ENGINE_LEASE_MINUTES = 10;
/** After this many real minutes with nobody using the demo, the next visitor finds the evaluator personas fresh. */
export const IDLE_RESTORE_MINUTES = 45;
/** The last-visit mark is rewritten at most once in this many real seconds. */
const VISIT_MARK_SECONDS = 60;

/**
 * The real time, read here and nowhere else in the demo. Idleness is about
 * people, so it is measured by the wall clock and not by the app clock, which
 * "Let an evening pass" moves.
 */
function wallClockMs(): number {
  return Date.now();
}

async function readMeta(db: Db): Promise<Map<string, string>> {
  const rows = await db
    .select({ key: appMeta.key, value: appMeta.value })
    .from(appMeta)
    .where(inArray(appMeta.key, [RESTORED_META_KEY, ENGINE_META_KEY, LAST_VISIT_META_KEY]));
  return new Map(rows.map((row) => [row.key, row.value]));
}

async function writeMeta(db: Db, key: string, value: string, now: Date): Promise<void> {
  await db
    .insert(appMeta)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: appMeta.key, set: { value, updatedAt: now } });
}

/**
 * The engine's state as stored: the app time of the last run, then the
 * wall-clock moment (in milliseconds) until which a run in progress holds the
 * engine, 0 when none does. The lease is held in real time because the app
 * clock jumps: "Let an evening pass" moves it twelve hours at once, and a
 * lease in app time would then look long expired to the request that pressed
 * it, which would run the engine beside the run still under way.
 */
export function engineValue(lastRunAt: Date, leaseUntilMs: number): string {
  return `${lastRunAt.toISOString()} ${leaseUntilMs}`;
}

/** Reads `engineValue` back. A value from before the lease was kept with it holds no lease. */
function readEngineValue(value: string): { lastRunMs: number; leaseUntilMs: number } {
  const [at, until] = value.split(" ");
  return { lastRunMs: Date.parse(at), leaseUntilMs: Number(until ?? 0) || 0 };
}

/**
 * Takes the right to run the engine, atomically: the row is changed only if
 * it still holds what this request read, so of two requests that read the
 * same value only one can win. The value written holds the lease, a real time
 * until which others leave the engine alone.
 */
async function claimEngine(db: Db, seen: string | undefined, lease: string, now: Date): Promise<boolean> {
  if (seen === undefined) {
    const inserted = await db
      .insert(appMeta)
      .values({ key: ENGINE_META_KEY, value: lease, updatedAt: now })
      .onConflictDoNothing()
      .returning({ key: appMeta.key });
    return inserted.length > 0;
  }
  const updated = await db
    .update(appMeta)
    .set({ value: lease, updatedAt: now })
    .where(and(eq(appMeta.key, ENGINE_META_KEY), eq(appMeta.value, seen)))
    .returning({ key: appMeta.key });
  return updated.length > 0;
}

/** Gives the lease back, marking the run as done at `now`, unless someone has taken it since. */
async function releaseEngine(db: Db, lease: string, now: Date): Promise<void> {
  await db
    .update(appMeta)
    .set({ value: engineValue(now, 0), updatedAt: now })
    .where(and(eq(appMeta.key, ENGINE_META_KEY), eq(appMeta.value, lease)));
}

/**
 * The one entry point for pages and actions in demo mode.
 *
 * Seeds the city on first use, runs the engine, and then restores the
 * evaluator personas if that has never happened or if nobody has used the
 * demo for a while. It is cheap when nothing is due (one read, and at most one small
 * write a minute), and a claim on an app_meta row keeps two requests from
 * running the engine at once. It never throws: a page must render even if
 * the demo could not catch up, and the next request tries again.
 *
 * Only someone signed in is using the demo. A public page (the Board, and its
 * strip on the front page) passes `countsAsUse: false`: it lets the city
 * catch up, and on a fresh deployment it seeds the city and sets up the
 * personas, but it neither marks a visit nor restores the personas after an
 * idle spell. Otherwise anyone reading the Board every few minutes would
 * keep the last evaluator's changes in place for the next one.
 */
export async function ensureDemo(db: Db, now: Date, options: { countsAsUse?: boolean } = {}): Promise<void> {
  if (!DEMO_MODE) return;
  const countsAsUse = options.countsAsUse ?? true;
  try {
    const meta = await readMeta(db);
    const neverRestored = !meta.has(RESTORED_META_KEY);
    if (neverRestored) {
      await seedCity(db, now);
      // Another request is still seeding: leave the rest to whoever comes next.
      if (!(await isSeeded(db))) return;
    }

    const wall = wallClockMs();
    const lastVisit = Number(meta.get(LAST_VISIT_META_KEY));
    const idle = countsAsUse && Number.isFinite(lastVisit) && wall - lastVisit > IDLE_RESTORE_MINUTES * 60_000;
    const restoreDue = neverRestored || idle;
    const engineAt = meta.get(ENGINE_META_KEY);
    const engine = engineAt === undefined ? null : readEngineValue(engineAt);
    const waitMs = restoreDue ? 0 : ENGINE_INTERVAL_SECONDS * 1000;
    // A run still holding its lease is left alone, whatever the app clock now
    // says. A last run whose time cannot be read counts as long ago.
    const engineDue =
      engine === null ||
      (wall >= engine.leaseUntilMs && !(now.getTime() - engine.lastRunMs < waitMs));

    const lease = engineValue(now, wall + ENGINE_LEASE_MINUTES * 60_000);
    if (!engineDue || !(await claimEngine(db, engineAt, lease, now))) {
      // While a restore is due, the visit is marked only by the request that
      // restores, once it has: if that restore fails, the next request must
      // still find the demo idle and try again.
      if (countsAsUse && !restoreDue && (!Number.isFinite(lastVisit) || wall - lastVisit > VISIT_MARK_SECONDS * 1000)) {
        await writeMeta(db, LAST_VISIT_META_KEY, String(wall), now);
      }
      return;
    }

    let restored = false;
    try {
      // The city is brought up to date first: the background rolled on, the
      // named askers' weekly questions posted, the places given out. Only then
      // are the personas restored, so that Vikram's place in the queue and the
      // question Imran was introduced from are worked out against the city as
      // it stands now, and nothing that runs later at this moment moves them.
      await runEngine(db, now);
      if (restoreDue) {
        // Loaded only when needed: a restore is rare, and evaluators.ts itself uses this file.
        const { restoreEvaluators } = await import("./evaluators");
        await restoreEvaluators(db, now);
        restored = true;
      }
    } finally {
      await releaseEngine(db, lease, now);
      if (countsAsUse && (!restoreDue || restored)) await writeMeta(db, LAST_VISIT_META_KEY, String(wall), now);
    }
  } catch (error) {
    console.error("The demo could not catch up with the clock.", error);
  }
}
