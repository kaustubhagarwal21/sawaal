import "server-only";

import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, notInArray, or, sql } from "drizzle-orm";

import { ANSWERS_PER_QUESTION, FAIR_DRAW_HOURS, MAX_INTRODUCTIONS_PER_QUESTION, WEEK_DAYS } from "@/config/rules";
import { FOLLOWUP_PRESETS } from "@/content/question-cards";
import type { Db } from "@/db";
import {
  answers,
  appMeta,
  avoidList,
  blocks,
  consents,
  events,
  introductions,
  members,
  orders,
  outbox,
  profileViews,
  questionOffers,
  questions,
  reports,
  users,
} from "@/db/schema";
import { ageFrom } from "@/lib/age";
import { defaultAgeRange, isEligible } from "@/lib/eligibility";
import { addDays, addHours } from "@/lib/time";
import { askFollowup, decideAnswer, replyToFollowup, submitAnswer } from "@/server/answers";
import { sendMessage } from "@/server/chat";
import { NOTICE_VERSION } from "@/server/consents";
import { filtersOf } from "@/server/eligibility";
import { factsFromRow, findMember } from "@/server/facts";
import { closeIntroduction, introduce, respondYes } from "@/server/introductions";
import { cityNumbers } from "@/server/places";
import { postQuestion, type QuestionInput } from "@/server/questions";
import type { Result } from "@/server/result";
import { recordProfileView } from "@/server/visibility";

import { ANSWERER_CHAT } from "./chat-lines";
import {
  DEMO_CITY,
  DEMO_PACE,
  RESTORED_META_KEY,
  addMinutes,
  addNamedAnswers,
  answerSourceFor,
  loadCast,
  namedAnswerFor,
  namedAnswerersWhoMayAnswer,
  rankNamedAnswerers,
  writeNamedAnswer,
  type Cast,
} from "./engine";
import { EVALUATORS, NAMED_ASKERS } from "./personas";

/**
 * The five evaluator personas, put back where an evaluator should find them.
 *
 * The demo is one shared city, so whatever one evaluator did as Meera is
 * there for the next. "Reset the demo", and the automatic restore after a
 * quiet spell, remove everything the five accounts did and write their
 * starting states again, dated relative to the app's present:
 *
 *   Ananya  has asked nothing, so nobody at all can see her.
 *   Meera   has eight unread answers on her open question, and a conversation
 *           under way with Karthik from her first question (free for him).
 *   Rohit   has a place, one answer left this week, earlier answers read and
 *           not chosen (so a Readout with something in it), and no introduction.
 *   Imran   was introduced to a few hours ago by a named asker. His first
 *           introduction was free, so this one shows the test checkout.
 *   Vikram  is waiting for a place, about twelfth in the queue.
 *
 * The history is written through the product's own server functions, dated in
 * the past, so it obeys every rule a real history would. Accounts that
 * visitors created are never touched; only rows that involve one of the five
 * personas are removed.
 */

// ------------------------------------------------------------ the written past

/** Meera's first question, twelve days ago. No named asker uses this card, so its answers appear nowhere else. */
const MEERA_FIRST_CARD = "unasked-chore";
/** Her open question, holding eight answers she has not read. Not a named asker's card either. */
const MEERA_OPEN_CARD = "parents-disagree";
const FIRST_QUESTION_DAYS_AGO = 12;
const OPEN_QUESTION_HOURS_AGO = 30;

/** Hours after her first question at which Rohit's and Imran's answers to it were written: after the fair draw, so no offer was needed. */
const ROHIT_ANSWERED_AFTER_HOURS = FAIR_DRAW_HOURS + 2;
const IMRAN_ANSWERED_AFTER_HOURS = FAIR_DRAW_HOURS + 6;

/** How long ago the named asker introduced herself to Imran: "a few hours". */
const IMRAN_INTRODUCED_HOURS_AGO = 3;
/** Who that is, in order of preference. Divya first: her opening line was written for an answer about home. */
const IMRAN_ASKER_PREFERENCE = ["divya", "sneha", "ritika", "ipsita"];

/** Vikram's place in the queue of answerers waiting for a place. */
const VIKRAM_QUEUE_POSITION = 12;

const ASKING_EVALUATORS = new Set(["ananya", "meera"]);
const ADMITTED_EVALUATORS = new Set(["rohit", "imran"]);

const MEERA_TO_KARTHIK_OPENING =
  "Your answer about the water bottles made me laugh on a long day. I would like to meet the man who refills them.";
/** Meera's side of the conversation; Karthik's side is his own lines from chat-lines.ts, in order. */
const MEERA_TO_KARTHIK = [
  "Honestly, long. A quarterly report that refused to balance, and two early swims that kept me sane. Your answer about the water bottles was the best part of it.",
  "When a day goes badly I swim, or I call my grandmother in Thrissur, who reviews my week like a manager. Both work better than a bookshelf, I suspect.",
];

const MEERA_TO_IMRAN_OPENING = "Ironing someone else's shirts every week and never mentioning it says a lot. Hello.";
const IMRAN_AND_MEERA: { from: "imran" | "meera"; text: string }[] = [
  {
    from: "imran",
    text: "Hello, and thank you. In fairness, ironing is the only household skill I have. How long have you been in Bengaluru?",
  },
  { from: "meera", text: "Five years now. I came for a job and stayed for the weather, like everyone." },
  {
    from: "imran",
    text: "Almost the same for me. I still walk round Ulsoor Lake pretending it is the Upper Lake in Bhopal. It is not, but it is patient with me.",
  },
];

/** Imran's answers, by card: to Meera's first question, and to the named askers who might introduce themselves. */
const IMRAN_ANSWERS: Record<string, string> = {
  "unasked-chore":
    "Every Sunday night I iron my flatmate's office shirts along with mine. He has never asked and I have never mentioned it. My father did the same for my mother in Bhopal, and the smell of a hot iron still feels like home.",
  "miss-from-home":
    "The Upper Lake in Bhopal at dusk, when the whole city seems to slow down to look at it. Ulsoor Lake is my stand-in here, but nobody stops to watch it. And my mother's shami kebabs, which no restaurant here has come close to.",
  "last-sunday":
    "Up at 7 for a walk round Ulsoor Lake, then a long breakfast at a darshini with old film songs on my phone. Laundry, and a nap I am not proud of. In the evening a call to my parents in Bhopal, and a couplet I did not finish.",
  "first-month-here":
    "In my first week I took the wrong bus and ended up in Yelahanka near midnight. An auto driver called Ramesh drove me home for the normal fare and refused a tip, saying his son was also new in a big city. I still think of him.",
  "who-you-call":
    "My younger brother, Arif. When my father was admitted to hospital in Bhopal last year, I called him before I booked my ticket. He is twenty-three and was calmer than me, and he had already spoken to the doctors.",
};

/** Rohit's answer to Meera's first question, which she read and passed. */
const ROHIT_FIRST_ANSWER =
  "I clean the bathroom drain every Saturday before football, because my flatmate Ankit gags at it and I do not. Nobody asked me to. I think he believes the water drains better at weekends.";

/**
 * An earlier answer of Rohit's to a background asker, by card, with his reply
 * to her follow-up. She kept it and never introduced herself. Only these
 * cards are written; if no background question fits, he has one earlier answer.
 */
const ROHIT_EARLIER_ANSWERS: Record<string, { text: string; more: string }> = {
  "last-sunday": {
    text: "Slept till 9 because Saturday's football at the HSR turf was still in my legs. Idli at the darshini downstairs, laundry, then three hours making dalma for the week. Called home to Sambalpur and fell asleep during a match.",
    more: "The dalma is my mother's recipe, read out over the phone while I burnt the onions. I think she could hear them burning from Sambalpur.",
  },
  "one-dish": {
    text: "Dalma, the Odia dal with vegetables. My mother taught me on a video call in my first month here, holding her phone over the pot. I made it last Sunday for my flatmates, and Ankit asked for the recipe, which I count as a win.",
    more: "The secret is roasted cumin at the end and not too much water. I still call her when I make it, partly to check and partly for the company.",
  },
  "who-you-call": {
    text: "My elder sister, Smita. When my laptop was stolen on a bus last year with a release due the next morning, I called her before the police. She stayed on the phone while I filed the complaint and then booked me a cab home.",
    more: "She is a nurse in Bhubaneswar and calm in exactly the moments I am not. I have never told her she is my first call. Maybe I should.",
  },
  "first-month-here": {
    text: "My PG owner in BTM, a retired schoolteacher, saw me eating biscuits for dinner in my second week and started leaving a plate of dosa outside my door. She did it for a month and never once mentioned it.",
    more: "I visit her every Ugadi with sweets now. She still asks whether I am eating properly, and I still lie a little.",
  },
};
/** The earliest his earlier answer may be, so that it still counts in his Readout's four weeks. */
const ROHIT_EARLIER_ANSWER_MAX_DAYS_AGO = 26;
/** Hours after the background question opened at which he answered it, and after that at which she read it. */
const ROHIT_EARLIER_ANSWER_AFTER_HOURS = 20;
const ROHIT_EARLIER_ANSWER_READ_AFTER_HOURS = 14;

/** Events that record who a persona is, not anything an evaluator did, so a restore keeps them. */
const JOINING_EVENTS = ["started_joining", "joined", "verified", "privacy_choices_set"];

/** A server call in the restore failing means the demo data is inconsistent: a bug, so it stops the restore. */
function must<Value extends object>(result: Result<Value>, step: string): { ok: true } & Value {
  if (!result.ok) throw new Error(`Restoring the demo failed at ${step}: ${result.message}`);
  return result;
}

/** A question from a card with the default filters, as the ask screen offers them. */
function cardQuestion(cardId: string, birthYear: number, at: Date): QuestionInput {
  return {
    cardId,
    ...defaultAgeRange(ageFrom(birthYear, at)),
    intents: [],
    requireSharedLanguage: false,
    requireSameHomeState: false,
    showLanguagesInStub: false,
  };
}

// --------------------------------------------------------- clearing the slate

/**
 * Removes every row that involves an evaluator persona. Orders and reports go
 * first, because deleting an introduction would only clear their link to it;
 * events and notices that point at a removed question, answer or introduction
 * go too, so nothing refers to a past that no longer exists.
 */
async function clearActivity(tx: Db, ids: string[]): Promise<void> {
  const theirQuestions = (
    await tx.select({ id: questions.id }).from(questions).where(inArray(questions.askerId, ids))
  ).map((row) => row.id);
  const theirIntroductions = (
    await tx
      .select({ id: introductions.id })
      .from(introductions)
      .where(or(inArray(introductions.askerId, ids), inArray(introductions.answererId, ids)))
  ).map((row) => row.id);
  const theirAnswers = (
    await tx
      .select({ id: answers.id })
      .from(answers)
      .where(or(inArray(answers.answererId, ids), inArray(answers.questionId, theirQuestions)))
  ).map((row) => row.id);
  const links = [
    ...theirQuestions.flatMap((id) => [`/question/${id}`, `/answer/${id}`]),
    ...theirIntroductions.map((id) => `/chat/${id}`),
  ];

  await tx
    .delete(orders)
    .where(or(inArray(orders.userId, ids), inArray(orders.introductionId, theirIntroductions)));
  await tx
    .delete(reports)
    .where(
      or(
        inArray(reports.reporterId, ids),
        inArray(reports.subjectId, ids),
        inArray(reports.introductionId, theirIntroductions),
      ),
    );
  await tx
    .delete(events)
    .where(
      or(
        and(inArray(events.userId, ids), notInArray(events.type, JOINING_EVENTS)),
        inArray(sql`${events.meta} ->> 'questionId'`, theirQuestions),
        inArray(sql`${events.meta} ->> 'answerId'`, theirAnswers),
        inArray(sql`${events.meta} ->> 'introductionId'`, theirIntroductions),
      ),
    );
  await tx.delete(outbox).where(or(inArray(outbox.toUserId, ids), inArray(outbox.link, links)));
  // Messages go with their introduction; answers, offers and introductions with their question.
  await tx.delete(introductions).where(inArray(introductions.id, theirIntroductions));
  await tx.delete(questions).where(inArray(questions.id, theirQuestions));
  await tx.delete(answers).where(inArray(answers.answererId, ids));
  await tx.delete(questionOffers).where(inArray(questionOffers.memberId, ids));
  await tx
    .delete(profileViews)
    .where(or(inArray(profileViews.viewerId, ids), inArray(profileViews.subjectId, ids)));
  await tx.delete(blocks).where(or(inArray(blocks.blockerId, ids), inArray(blocks.blockedId, ids)));
  await tx.delete(avoidList).where(inArray(avoidList.ownerId, ids));
}

/**
 * Puts each persona's member row back as written in personas.ts: active, not
 * locked out or hidden, no privacy ticks, its own profile text, and the role
 * and place the demo needs. Facts that came from verification are left alone.
 */
async function resetMembers(tx: Db, cast: Cast, now: Date): Promise<void> {
  for (const persona of EVALUATORS) {
    const id = cast.evaluators.get(persona.key);
    const current = id ? await findMember(tx, id) : null;
    if (!id || !current) continue;
    const asks = ASKING_EVALUATORS.has(persona.key);
    await tx
      .update(members)
      .set({
        city: DEMO_CITY,
        languages: persona.languages,
        intent: persona.intent,
        roleTitle: persona.roleTitle,
        employer: persona.employer,
        showCollege: persona.showCollege,
        aboutWeekend: persona.aboutWeekend,
        aboutSurprise: persona.aboutSurprise,
        aboutLookingFor: persona.aboutLookingFor,
        verification: "elitmus",
        verifiedAt: current.verifiedAt ?? now,
        singleDeclaredAt: current.singleDeclaredAt ?? now,
        canAsk: asks,
        canAnswer: !asks,
        admittedAt: ADMITTED_EVALUATORS.has(persona.key) ? (current.admittedAt ?? now) : null,
        status: "active",
        lockedOutUntil: null,
        hiddenPendingReview: false,
        hideFromCollege: false,
        hideFromEmployer: false,
        hideFromHomeState: false,
      })
      .where(eq(members.userId, id));
  }

  // The named personas are on the other side of every exchange, so they must
  // be on show whatever an evaluator did to them: a report of certain kinds
  // hides a profile at once, and the founder's moderation can suspend one.
  const named = [...cast.namedAnswerers.values(), ...cast.namedAskers.values()];
  await tx
    .update(members)
    .set({ status: "active", hiddenPendingReview: false, lockedOutUntil: null })
    .where(inArray(members.userId, named));
}

/**
 * The consent ledger is never edited, so a choice an evaluator changed is put
 * back by adding a row with the persona's first answer, as a member would.
 */
async function resetConsents(tx: Db, ids: string[], now: Date): Promise<void> {
  const rows = await tx
    .select({ userId: consents.userId, item: consents.item, granted: consents.granted })
    .from(consents)
    .where(inArray(consents.userId, ids))
    .orderBy(asc(consents.id));
  const first = new Map<string, (typeof rows)[number]>();
  const latest = new Map<string, boolean>();
  for (const row of rows) {
    const key = `${row.userId} ${row.item}`;
    if (!first.has(key)) first.set(key, row);
    latest.set(key, row.granted);
  }
  const changed = [...first.entries()].filter(([key, row]) => latest.get(key) !== row.granted);
  if (changed.length === 0) return;
  await tx.insert(consents).values(
    changed.map(([, row]) => ({
      userId: row.userId,
      item: row.item,
      granted: row.granted,
      noticeVersion: NOTICE_VERSION,
      at: now,
    })),
  );
}

// ------------------------------------------------------------------ Meera

/**
 * Meera's past. Her first question, twelve days ago, drew answers from Karthik
 * and three other named answerers, and from Rohit and Imran. She introduced
 * herself to Karthik (they are still talking, and it is her turn) and to Imran
 * (they talked, and she closed it), and passed the rest. Thirty hours ago she
 * asked again, and eight answers came that she has not read.
 */
async function restoreMeera(tx: Db, cast: Cast, now: Date): Promise<void> {
  const meeraId = cast.evaluators.get("meera");
  const meera = meeraId ? await findMember(tx, meeraId) : null;
  if (!meeraId || !meera) return;
  const karthikId = cast.namedAnswerers.get("karthik");
  const rohitId = cast.evaluators.get("rohit");
  const imranId = cast.evaluators.get("imran");

  const start = addDays(now, -FIRST_QUESTION_DAYS_AGO);
  const first = must(
    await postQuestion(tx, meeraId, cardQuestion(MEERA_FIRST_CARD, meera.birthYear, start), start),
    "Meera's first question",
  );
  const [firstRow] = await tx.select().from(questions).where(eq(questions.id, first.questionId));
  const source = answerSourceFor(firstRow);

  // Karthik and three others, arriving at the engine's pace.
  const others = rankNamedAnswerers(
    first.questionId,
    source,
    (await namedAnswerersWhoMayAnswer(tx, cast, firstRow))
      .map((person) => person.key)
      .filter((key) => key !== "karthik"),
  ).slice(0, 3);
  const named = [...(karthikId ? ["karthik"] : []), ...others];
  const namedAnswerIds = new Map<string, string>();
  for (const [index, key] of named.entries()) {
    const answererId = cast.namedAnswerers.get(key);
    const answer = namedAnswerFor(source, key);
    if (!answererId || !answer) continue;
    const at = addMinutes(start, DEMO_PACE.answerOffsetsMinutes[index]);
    namedAnswerIds.set(key, await writeNamedAnswer(tx, { questionId: first.questionId, answererId, ...answer, at }));
  }

  const rohitAnswer = rohitId
    ? must(
        await submitAnswer(
          tx,
          rohitId,
          first.questionId,
          { text: ROHIT_FIRST_ANSWER, pasted: false },
          addHours(start, ROHIT_ANSWERED_AFTER_HOURS),
        ),
        "Rohit's answer to Meera",
      )
    : null;
  const imranAnswer = imranId
    ? must(
        await submitAnswer(
          tx,
          imranId,
          first.questionId,
          { text: IMRAN_ANSWERS[MEERA_FIRST_CARD], pasted: false },
          addHours(start, IMRAN_ANSWERED_AFTER_HOURS),
        ),
        "Imran's answer to Meera",
      )
    : null;

  // She passes the three others, tagged as a careful reader would.
  const readAt = addHours(start, IMRAN_ANSWERED_AFTER_HOURS + 3);
  for (const key of others) {
    const answerId = namedAnswerIds.get(key);
    const quality = namedAnswerFor(source, key)?.quality;
    if (answerId) {
      must(
        await decideAnswer(tx, meeraId, answerId, { decision: "pass", tags: quality ? [quality] : [] }, readAt),
        "Meera passing an answer",
      );
    }
  }

  // Karthik: introduced, said yes (his first, so free), and they have been talking since.
  const karthikAnswerId = namedAnswerIds.get("karthik");
  if (karthikId && karthikAnswerId) {
    const introducedAt = addHours(readAt, 1);
    await recordProfileView(tx, meeraId, karthikId, introducedAt);
    const made = must(
      await introduce(tx, meeraId, karthikAnswerId, MEERA_TO_KARTHIK_OPENING, introducedAt),
      "Meera introducing herself to Karthik",
    );
    const yesAt = addMinutes(introducedAt, DEMO_PACE.yesAfterMinutes);
    must(
      await respondYes(tx, karthikId, made.introductionId, { useWaiver: false, simulatePayment: "success" }, yesAt),
      "Karthik's yes",
    );
    const karthikLines = ANSWERER_CHAT.karthik ?? [];
    const herTimes = [addDays(yesAt, 1), addHours(now, -20)];
    let lastAt = addMinutes(yesAt, DEMO_PACE.answererFirstLineAfterMinutes);
    for (let turn = 0; turn <= MEERA_TO_KARTHIK.length && turn < karthikLines.length; turn += 1) {
      if (turn > 0) {
        const herAt = herTimes[turn - 1];
        must(
          await sendMessage(tx, meeraId, made.introductionId, { body: MEERA_TO_KARTHIK[turn - 1] }, herAt),
          "Meera's message",
        );
        lastAt = addMinutes(herAt, DEMO_PACE.answererReplyAfterMinutes);
      }
      must(
        await sendMessage(tx, karthikId, made.introductionId, { body: karthikLines[turn] }, lastAt),
        "Karthik's message",
      );
    }
  }

  // Imran: introduced, said yes (his first, so free), talked a little; she closed it.
  if (imranId && imranAnswer) {
    const introducedAt = addHours(readAt, 4);
    await recordProfileView(tx, meeraId, imranId, introducedAt);
    const made = must(
      await introduce(tx, meeraId, imranAnswer.answerId, MEERA_TO_IMRAN_OPENING, introducedAt),
      "Meera introducing herself to Imran",
    );
    let at = addHours(introducedAt, 2);
    must(
      await respondYes(tx, imranId, made.introductionId, { useWaiver: false, simulatePayment: "success" }, at),
      "Imran's first yes",
    );
    for (const message of IMRAN_AND_MEERA) {
      at = addHours(at, 3);
      const senderId = message.from === "imran" ? imranId : meeraId;
      must(await sendMessage(tx, senderId, made.introductionId, { body: message.text }, at), "Imran's conversation");
    }
    must(await closeIntroduction(tx, meeraId, made.introductionId, "", addDays(at, 1)), "Meera closing it");
  }

  // Rohit: she opened his profile, and passed.
  if (rohitId && rohitAnswer) {
    const at = addHours(readAt, 6);
    await recordProfileView(tx, meeraId, rohitId, at);
    must(
      await decideAnswer(tx, meeraId, rohitAnswer.answerId, { decision: "pass", tags: ["specific"] }, addMinutes(at, 5)),
      "Meera passing Rohit's answer",
    );
  }

  const openedAt = addHours(now, -OPEN_QUESTION_HOURS_AGO);
  const open = must(
    await postQuestion(tx, meeraId, cardQuestion(MEERA_OPEN_CARD, meera.birthYear, openedAt), openedAt),
    "Meera's open question",
  );
  await addNamedAnswers(tx, cast, open.questionId, now);
}

// ------------------------------------------------------------------ Rohit

/**
 * One earlier answer of Rohit's to a background asker, a full week before his
 * answer to Meera, so that each used his one answer of its week. She kept it,
 * opened his profile and asked a follow-up, which he answered, and never
 * introduced herself. The answer row is written directly because that
 * question has long since closed; everything after it goes through the rules.
 */
async function restoreRohitsEarlierAnswer(tx: Db, cast: Cast, now: Date): Promise<void> {
  const rohitId = cast.evaluators.get("rohit");
  const rohit = rohitId ? await findMember(tx, rohitId) : null;
  if (!rohitId || !rohit) return;

  const answerToMeera = addHours(addDays(now, -FIRST_QUESTION_DAYS_AGO), ROHIT_ANSWERED_AFTER_HOURS);
  const latest = addHours(addDays(answerToMeera, -WEEK_DAYS), -1);
  const earliest = addDays(now, -ROHIT_EARLIER_ANSWER_MAX_DAYS_AGO);
  const candidates = await tx
    .select({ question: questions, asker: members })
    .from(questions)
    .innerJoin(members, eq(members.userId, questions.askerId))
    .innerJoin(users, eq(users.id, questions.askerId))
    .where(
      and(
        eq(questions.city, DEMO_CITY),
        eq(users.isDemo, true),
        notInArray(users.id, [...cast.handWritten]),
        inArray(questions.cardId, Object.keys(ROHIT_EARLIER_ANSWERS)),
        gte(questions.openedAt, addHours(earliest, -ROHIT_EARLIER_ANSWER_AFTER_HOURS)),
        lte(questions.openedAt, addHours(latest, -ROHIT_EARLIER_ANSWER_AFTER_HOURS)),
      ),
    )
    .orderBy(asc(questions.openedAt), asc(questions.id));

  for (const { question, asker } of candidates) {
    const writtenAt = addHours(question.openedAt, ROHIT_EARLIER_ANSWER_AFTER_HOURS);
    const written = ROHIT_EARLIER_ANSWERS[question.cardId ?? ""];
    if (!written || (question.closedAt !== null && question.closedAt <= addHours(writtenAt, 1))) continue;
    if (!isEligible(factsFromRow(rohit, writtenAt), factsFromRow(asker, writtenAt), filtersOf(question))) continue;
    const taken = await tx.select({ id: answers.id }).from(answers).where(eq(answers.questionId, question.id));
    if (taken.length >= ANSWERS_PER_QUESTION) continue;

    const answerId = await writeNamedAnswer(tx, {
      questionId: question.id,
      answererId: rohitId,
      text: written.text,
      pasted: false,
      at: writtenAt,
    });
    const readAt = addHours(writtenAt, ROHIT_EARLIER_ANSWER_READ_AFTER_HOURS);
    await recordProfileView(tx, asker.userId, rohitId, readAt);
    must(
      await decideAnswer(tx, asker.userId, answerId, { decision: "keep", tags: ["specific"] }, readAt),
      "a background asker keeping Rohit's answer",
    );
    must(
      await askFollowup(tx, asker.userId, answerId, FOLLOWUP_PRESETS[0], addHours(readAt, 1)),
      "her follow-up to Rohit",
    );
    must(await replyToFollowup(tx, rohitId, answerId, written.more, addHours(readAt, 4)), "Rohit's reply");
    return;
  }
}

// ------------------------------------------------------------------ Imran

/**
 * A named asker introduced herself to Imran a few hours ago, after reading
 * his answer to her open question; he has not responded. It is dated with the
 * engine's pace: she read it three hours after he wrote it, kept it, and
 * introduced herself ten minutes later.
 */
async function restoreImransIntroduction(tx: Db, cast: Cast, now: Date): Promise<void> {
  const imranId = cast.evaluators.get("imran");
  if (!imranId) return;
  const introducedAt = addHours(now, -IMRAN_INTRODUCED_HOURS_AGO);
  const keptAt = addMinutes(introducedAt, -DEMO_PACE.introduceAfterMinutes);
  const writtenAt = addHours(keptAt, -DEMO_PACE.namedReadAfterHours);

  type Choice = { askerId: string; persona: (typeof NAMED_ASKERS)[number]; question: typeof questions.$inferSelect };
  const choices: Choice[] = [];
  for (const key of IMRAN_ASKER_PREFERENCE) {
    const persona = NAMED_ASKERS.find((candidate) => candidate.key === key);
    const askerId = cast.namedAskers.get(key);
    if (!persona || !askerId || persona.script.goesSilent || !IMRAN_ANSWERS[persona.question.cardId]) continue;
    const [question] = await tx
      .select()
      .from(questions)
      .where(and(eq(questions.askerId, askerId), eq(questions.status, "open")))
      .orderBy(desc(questions.openedAt))
      .limit(1);
    if (!question || question.openedAt > writtenAt) continue;
    const made = await tx
      .select({ id: introductions.id })
      .from(introductions)
      .where(eq(introductions.questionId, question.id));
    if (made.length < MAX_INTRODUCTIONS_PER_QUESTION) choices.push({ askerId, persona, question });
  }
  // A question past its first day needs no offer. If every one is younger, the
  // freshest-but-old-enough is used and the fair draw is taken to have offered it to him.
  const pastDraw = choices.filter((choice) => addHours(choice.question.openedAt, FAIR_DRAW_HOURS) <= writtenAt);
  const ordered = [...pastDraw, ...choices.filter((choice) => !pastDraw.includes(choice))];

  for (const choice of ordered) {
    const { askerId, persona, question } = choice;
    const offer = and(eq(questionOffers.questionId, question.id), eq(questionOffers.memberId, imranId));
    const needsOffer = !pastDraw.includes(choice);
    if (needsOffer) {
      await tx.insert(questionOffers).values({ questionId: question.id, memberId: imranId }).onConflictDoNothing();
    }
    const written = await submitAnswer(
      tx,
      imranId,
      question.id,
      { text: IMRAN_ANSWERS[persona.question.cardId], pasted: false },
      writtenAt,
    );
    if (!written.ok) {
      if (needsOffer) await tx.delete(questionOffers).where(offer);
      continue;
    }
    await recordProfileView(tx, askerId, imranId, keptAt);
    must(
      await decideAnswer(tx, askerId, written.answerId, { decision: "keep", tags: ["specific"] }, keptAt),
      "a named asker keeping Imran's answer",
    );
    must(
      await introduce(tx, askerId, written.answerId, persona.script.openingLine, introducedAt),
      "a named asker introducing herself to Imran",
    );
    return;
  }
}

// ------------------------------------------------------------- the queue

/** Who among the city's answerers has a place, and since when. */
async function placesNow(tx: Db): Promise<Map<string, Date | null>> {
  const rows = await tx
    .select({ userId: members.userId, admittedAt: members.admittedAt })
    .from(members)
    .where(and(eq(members.city, DEMO_CITY), eq(members.canAnswer, true)));
  return new Map(rows.map((row) => [row.userId, row.admittedAt]));
}

/**
 * The places, by the rule: the first `capacity` answerers by sign-up order
 * have one and the rest wait. Visitors are put back to the places they had
 * before the restore; Rohit and Imran always have a place, Vikram never. Then
 * Vikram is put about twelfth.
 *
 * Posting the evaluators' past questions admits people at those past
 * moments, so the places are worked out again here at `now`. A place held
 * before the restore keeps its date; one given now is dated now.
 */
async function restoreQueue(tx: Db, cast: Cast, before: Map<string, Date | null>, now: Date): Promise<void> {
  const vikramId = cast.evaluators.get("vikram");
  const alwaysAdmitted = new Set([...ADMITTED_EVALUATORS].flatMap((key) => cast.evaluators.get(key) ?? []));
  const { capacity } = await cityNumbers(tx, DEMO_CITY, now);

  const answerersInCity = await tx
    .select({ userId: members.userId, admittedAt: members.admittedAt, isDemo: users.isDemo })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(and(eq(members.city, DEMO_CITY), eq(members.status, "active"), eq(members.canAnswer, true)))
    .orderBy(asc(members.createdAt), asc(members.userId));

  // A visitor's place is his own: a restore neither gives him one nor takes one away.
  const visitors = answerersInCity.filter((row) => !row.isDemo);
  for (const visitor of visitors) {
    const had = before.get(visitor.userId) ?? null;
    if ((visitor.admittedAt?.getTime() ?? null) === (had?.getTime() ?? null)) continue;
    await tx.update(members).set({ admittedAt: had }).where(eq(members.userId, visitor.userId));
  }
  const visitorsAdmitted = visitors.filter((row) => (before.get(row.userId) ?? null) !== null).length;

  let room = Math.max(0, capacity - visitorsAdmitted) - alwaysAdmitted.size;
  const admit: string[] = [];
  const wait: string[] = [];
  for (const row of answerersInCity) {
    if (!row.isDemo || row.userId === vikramId) continue;
    let placed = alwaysAdmitted.has(row.userId);
    if (!placed && room > 0) {
      placed = true;
      room -= 1;
    }
    if (placed && (before.get(row.userId) ?? null) === null) admit.push(row.userId);
    if (!placed && row.admittedAt !== null) wait.push(row.userId);
  }
  if (vikramId) wait.push(vikramId);
  if (admit.length > 0) await tx.update(members).set({ admittedAt: now }).where(inArray(members.userId, admit));
  await tx.update(members).set({ admittedAt: null }).where(inArray(members.userId, wait));

  if (vikramId) await placeInQueue(tx, vikramId);
}

/**
 * The queue is ordered by sign-up time, so Vikram is given one just behind
 * the eleventh person waiting, unless he already stands there. Background
 * members who signed up in that very millisecond are moved two milliseconds
 * later, so that the order is exact. Visitors are never moved.
 */
async function placeInQueue(tx: Db, vikramId: string): Promise<void> {
  const [vikram] = await tx
    .select({ createdAt: members.createdAt })
    .from(members)
    .where(eq(members.userId, vikramId));
  const queue = await tx
    .select({ userId: members.userId, createdAt: members.createdAt, isDemo: users.isDemo })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(
      and(
        eq(members.city, DEMO_CITY),
        eq(members.status, "active"),
        eq(members.canAnswer, true),
        isNull(members.admittedAt),
        ne(members.userId, vikramId),
      ),
    )
    .orderBy(asc(members.createdAt), asc(members.userId));
  if (!vikram) return;

  const ahead = Math.min(VIKRAM_QUEUE_POSITION - 1, queue.length);
  const signedUp = vikram.createdAt.getTime();
  const aheadNow = queue.filter(
    (row) => row.createdAt.getTime() < signedUp || (row.createdAt.getTime() === signedUp && row.userId < vikramId),
  ).length;
  if (aheadNow === ahead) return;

  const justAhead = queue[ahead - 1].createdAt.getTime();
  const sameMoment = queue
    .slice(ahead)
    .filter((row) => row.isDemo && row.createdAt.getTime() <= justAhead + 1)
    .map((row) => row.userId);
  if (sameMoment.length > 0) {
    await tx
      .update(members)
      .set({ createdAt: new Date(justAhead + 2) })
      .where(inArray(members.userId, sameMoment));
  }
  await tx
    .update(members)
    .set({ createdAt: new Date(justAhead + 1) })
    .where(eq(members.userId, vikramId));
}

// ---------------------------------------------------------------- restore

/**
 * Restores the five evaluator personas, relative to `now`, in one
 * transaction: other requests see either the old state or the new one. Safe
 * to repeat. Does nothing before the city has been seeded.
 */
export async function restoreEvaluators(db: Db, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const cast = await loadCast(tx);
    const ids = [...cast.evaluators.values()];
    if (ids.length === 0) return;

    // Written first, so that its row stays locked until this transaction
    // ends: a second restore (two people pressing "Reset the demo" at once)
    // waits here, and then starts from this one's result.
    const value = now.toISOString();
    await tx
      .insert(appMeta)
      .values({ key: RESTORED_META_KEY, value, updatedAt: now })
      .onConflictDoUpdate({ target: appMeta.key, set: { value, updatedAt: now } });

    await clearActivity(tx, ids);
    await resetMembers(tx, cast, now);
    await resetConsents(tx, ids, now);
    const placesBefore = await placesNow(tx);

    // Rohit's earlier answer first: each of his answers must find his allowance as it stood then.
    await restoreRohitsEarlierAnswer(tx, cast, now);
    await restoreMeera(tx, cast, now);
    await restoreImransIntroduction(tx, cast, now);
    await restoreQueue(tx, cast, placesBefore, now);
  });
}
