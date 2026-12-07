import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { BLOCKED_SENTENCE, STOP_SHOWING_EXPLAINED, TAKEN_BACK_SENTENCE, blockedSentence } from "@/components/safety/sentences";
import { afterChange, seenByLine } from "@/app/(app)/seen-by/lines";
import { INTRODUCTION_STATUSES } from "@/config/options";
import { RESPONSE_WINDOW_HOURS, UNREAD_RETURN_DAYS } from "@/config/rules";
import type { Db } from "@/db";
import { answers, blocks, events, introductions, members, outbox } from "@/db/schema";
import { howAnswerReturned } from "@/lib/answer-return";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { buildWorld, inBothWorlds, nameRow, normalise, whatImranSees, type World } from "../../test/two-worlds";
import { exportMyData } from "./account";
import { askFollowup, decideAnswer, myAnswers, passTheRest, replyToFollowup, returnUnreadSlots, tagAnswer } from "./answers";
import { introduce, myIntroductions } from "./introductions";
import { answersLeftThisWeek, answersUsedThisWeek } from "./places";
import { canPostQuestion, getQuestionForAsker, myQuestions } from "./questions";
import { blockByAnswer, blockThroughAnswerNamesHer, takeBackAnswer } from "./safety";
import { profileAccess, whoCanSeeMe } from "./visibility";

/**
 * "Stop showing my profile to this person", pressed on the Seen-by line of a
 * question whose asker has not introduced herself, and Block pressed in the
 * menu for such an answer.
 *
 * He does not know who she is, so he cannot act on the person: he acts on his
 * own answer and takes it back. These tests build the world twice, once where
 * the question is Meera's (whom he knows by name through another question)
 * and once where it is a stranger's, and check that nothing he can observe
 * afterwards differs. The Seen-by button only ever takes an answer back: it
 * says beforehand that it is not a block, so it never becomes one.
 */

/** A moment after the worlds were built, when he presses the button. */
const LATER = addHours(NOW, 1);

/** "Stop showing my profile to this person", on his Seen-by line for the second question, whose asker he has not been told. */
function stopShowingThroughQ2(world: World, at = LATER) {
  return takeBackAnswer(world.db, world.imran.id, world.answer2.id, at);
}

/** Block, in a menu that names his answer to the second question (while she is unnamed, only a doctored form does). */
function blockThroughQ2(world: World) {
  return blockByAnswer(world.db, world.imran.id, world.answer2.id, LATER);
}

/**
 * Everything he can observe once he has pressed one of the two: what the
 * press gave back, the sentence his screen then shows (his Seen-by list after
 * Stop, the menu after Block), and every screen he can open.
 */
const PRESSES = {
  async stop(world: World) {
    const result = await stopShowingThroughQ2(world);
    return {
      result: normalise(world, result),
      sentence: result.ok ? afterChange("stopped") : result.message,
      sees: await whatImranSees(world, LATER),
    };
  },
  async block(world: World) {
    const result = await blockThroughQ2(world);
    return {
      result: normalise(world, result),
      sentence: result.ok ? blockedSentence(result.outcome) : result.message,
      sees: await whatImranSees(world, LATER),
    };
  },
};
type Press = keyof typeof PRESSES;

/** What each press gives back once it has taken his answer back. */
const TAKEN_BACK_RESULT: Record<Press, unknown> = {
  stop: { ok: true },
  block: { ok: true, outcome: "taken_back", introductionsEnded: 0 },
};

/** Each case once with each press. */
function withEachPress<T>(cases: readonly T[]): [T, Press][] {
  return cases.flatMap((entry) => (["stop", "block"] as const).map((press): [T, Press] => [entry, press]));
}

/** His answer to the second question, as stored. */
async function answer2Row(world: World) {
  const [row] = await world.db.select().from(answers).where(eq(answers.id, world.answer2.id));
  return row;
}

describe("stopping showing my profile through an answer tells its writer nothing about who asked", () => {
  it("starts from two worlds that look the same to him", async () => {
    const [hers, strangers] = await inBothWorlds({}, (world) => whatImranSees(world, LATER));
    expect(hers).toEqual(strangers);
  });

  it.each(withEachPress(["undecided", "kept"] as const))(
    "changes nothing he can observe that depends on who asked, with his answer %s, beside an open paid conversation with Meera (%s)",
    async (answer2, press) => {
      const [hers, strangers] = await inBothWorlds({ answer2 }, PRESSES[press]);

      expect(hers).toEqual(strangers);
      expect(hers.result).toEqual(TAKEN_BACK_RESULT[press]);
      expect(hers.sentence).toBe(TAKEN_BACK_SENTENCE);
    },
  );

  it.each(["undecided", "kept"] as const)(
    "takes his answer back and leaves Meera's line, their conversation and every block as they were, with his answer %s",
    async (answer2) => {
      const world = await buildWorld("meera", { answer2 });
      const before = await whoCanSeeMe(world.db, world.imran.id, LATER);
      expect(before.map((line) => line.answerId).sort()).toEqual([world.answer1.id, world.answer2.id].sort());

      await stopShowingThroughQ2(world);

      // The line for the second question has gone; Meera's own line is exactly as it was.
      const after = await whoCanSeeMe(world.db, world.imran.id, LATER);
      expect(after).toEqual(before.filter((line) => line.answerId === world.answer1.id));
      expect(await world.db.select().from(introductions)).toEqual([
        expect.objectContaining({ id: world.introduction.id, status: "open", endedAt: null, endReason: null }),
      ]);
      expect(await world.db.select().from(blocks)).toEqual([]);
      // Stored on his answer, the column that already means it has left her hands.
      expect((await answer2Row(world)).slotReturnedAt?.getTime()).toBe(LATER.getTime());
      // Her view of him through it has ended, and through their conversation it has not.
      expect(await profileAccess(world.db, world.meera.id, world.imran.id, LATER)).toBe("full");
    },
  );

  it.each(withEachPress(INTRODUCTION_STATUSES))(
    "changes nothing he can observe that depends on who asked when his introduction with Meera is %s (%s)",
    async (status, press) => {
      const [hers, strangers] = await inBothWorlds({ introduction: status }, PRESSES[press]);

      expect(hers).toEqual(strangers);
      expect(hers.result).toEqual(TAKEN_BACK_RESULT[press]);
    },
  );

  // His data export is compared whole here: it names the other person of an
  // introduction only where his list of introductions does.
  it.each(withEachPress(["withdrawn", "lapsed"] as const))(
    "takes the answer back, and blocks nobody, when the asker of the second question introduced herself through it and it %s before he replied (%s)",
    async (ended, press) => {
      // Block is pressed in the menu of that introduction's own page, which names his answer to the second question.
      const [hers, strangers] = await inBothWorlds({ introduction2: ended }, async (world) => {
        const menuBefore = await blockThroughAnswerNamesHer(world.db, world.imran.id, world.answer2.id, LATER);
        return { menuBefore, ...(await PRESSES[press](world)) };
      });

      expect(hers).toEqual(strangers);
      // That page offers no block: it would not be one.
      expect(hers.menuBefore).toBe(false);
      expect(hers.result).toEqual(TAKEN_BACK_RESULT[press]);
    },
  );
});

describe("the Seen-by button is never a block", () => {
  /** The words of the refusal, which depend on nothing but his own answer. */
  const REFUSED = {
    ok: false,
    error: "introduced",
    message: expect.stringContaining("introduced themselves to you through this answer"),
  };

  it.each(["undecided", "kept"] as const)(
    "changes nothing, and says the same in both worlds, when the person who asked introduced herself through that answer after his list was drawn (his answer %s)",
    async (answer2) => {
      const [hers, strangers] = await inBothWorlds({ answer2 }, async (world) => {
        // His list was drawn before she introduced herself: the line for the second question carries the button.
        const drawn = (await whoCanSeeMe(world.db, world.imran.id, LATER)).map(seenByLine);
        const buttons = drawn.flatMap((line) => line.actions).filter((action) => action.kind === "stop_showing");
        expect(buttons).toEqual([{ kind: "stop_showing", answerId: world.answer2.id }]);

        const asker = world.askerOfQ2 === "meera" ? world.meera : world.priya;
        const introduced = await introduce(world.db, asker.id, world.answer2.id, "", LATER);
        if (!introduced.ok) throw new Error(introduced.message);
        nameRow(world, introduced.introductionId, "introduction2");

        // He presses it on the page he already had open.
        const result = await stopShowingThroughQ2(world, addHours(LATER, 1));
        const rows = await world.db
          .select({
            id: introductions.id,
            status: introductions.status,
            endedAt: introductions.endedAt,
            endReason: introductions.endReason,
          })
          .from(introductions)
          .orderBy(introductions.createdAt);
        return {
          result: normalise(world, result),
          blocks: await world.db.select().from(blocks),
          introductions: normalise(world, rows),
          slotReturnedAt: (await answer2Row(world)).slotReturnedAt,
        };
      });

      expect(hers).toEqual(strangers);
      expect(hers.result).toEqual(REFUSED);
      // No block was written, Meera's paid conversation is still open, and the new introduction waits for his reply.
      expect(hers.blocks).toEqual([]);
      expect(hers.introductions).toEqual([
        { id: "introduction", status: "open", endedAt: null, endReason: null },
        { id: "introduction2", status: "offered", endedAt: null, endReason: null },
      ]);
      expect(hers.slotReturnedAt).toBeNull();
    },
  );

  it("refuses in words that never call anything a block", async () => {
    const world = await buildWorld("meera");
    await introduce(world.db, world.meera.id, world.answer2.id, "", LATER);

    const refused = await stopShowingThroughQ2(world, addHours(LATER, 1));
    if (refused.ok) throw new Error("the press should have been refused");
    expect(refused.message).not.toMatch(/\bblock/i);
    expect(refused.message).not.toMatch(new RegExp("[\\u2014\\u2013!]"));
  });

  it("refuses someone else's answer exactly as it refuses an answer that does not exist", async () => {
    const world = await buildWorld("meera");
    const stranger = await makeAnswerer(world.db, { name: "Kabir" });

    const nowhere = await takeBackAnswer(world.db, stranger.id, randomUUID(), LATER);
    expect(nowhere).toMatchObject({ ok: false, error: "not_found" });
    expect(await takeBackAnswer(world.db, stranger.id, world.answer2.id, LATER)).toEqual(nowhere);
    // The person who asked did not write the answer either.
    expect(await takeBackAnswer(world.db, world.meera.id, world.answer2.id, LATER)).toEqual(nowhere);
    expect(await takeBackAnswer(world.db, stranger.id, "not-an-id", LATER)).toEqual(nowhere);
    expect((await answer2Row(world)).slotReturnedAt).toBeNull();
  });
});

describe("when she introduced herself through this very answer", () => {
  /** When she introduced herself through his answer, a day before he acts; when he replied; when it ended. */
  const OFFERED = addDays(NOW, -1);
  const REPLIED = addHours(OFFERED, 2);
  const ENDED = addHours(OFFERED, 5);

  type IntroductionRow = Partial<typeof introductions.$inferInsert>;
  type RowFor = (ids: { ananya: string; rohit: string }) => IntroductionRow;

  /** Ananya asked, Rohit answered, and she introduced herself through that answer, which then stands as the server would have written it. */
  async function introducedThrough(rowFor: RowFor) {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const question = await makeQuestion(db, ananya.id, { openedAt: addDays(NOW, -6) });
    const row = rowFor({ ananya: ananya.id, rohit: rohit.id });
    const offered = row.createdAt ?? OFFERED;
    const answer = await makeAnswer(db, question.id, rohit.id, {
      createdAt: addDays(NOW, -6),
      readAt: offered,
      decision: "introduce",
      decidedAt: offered,
    });
    const introduction = await makeIntroduction(db, answer, ananya.id, { ...row, createdAt: offered });
    return { db, ananya, rohit, answer, introduction };
  }

  async function slotReturnedAt(db: Db, answerId: string) {
    const [row] = await db.select({ at: answers.slotReturnedAt }).from(answers).where(eq(answers.id, answerId));
    return row.at;
  }

  const NAMED_TO_HIM: [string, RowFor][] = [
    ["while it still waits for his reply", () => ({ status: "offered" })],
    ["while they talk after his yes", () => ({ status: "open", respondedAt: REPLIED, feeBasis: "paid" })],
    ["after he stepped back", ({ rohit }) => ({ status: "declined", respondedAt: REPLIED, endedAt: REPLIED, endedBy: rohit })],
    [
      "after she withdrew it following his yes",
      ({ ananya }) => ({ status: "withdrawn", respondedAt: REPLIED, feeBasis: "paid", endedAt: ENDED, endedBy: ananya }),
    ],
    [
      "after it was closed following his yes",
      ({ rohit }) => ({ status: "closed", respondedAt: REPLIED, feeBasis: "paid", endedAt: ENDED, endedBy: rohit }),
    ],
  ];

  it.each(NAMED_TO_HIM)("blocks the person, %s: he knows who she is", async (_, rowFor) => {
    const { db, ananya, rohit, answer } = await introducedThrough(rowFor);
    expect(await blockThroughAnswerNamesHer(db, rohit.id, answer.id, NOW)).toBe(true);

    const result = await blockByAnswer(db, rohit.id, answer.id, NOW);

    expect(result).toMatchObject({ ok: true, outcome: "blocked" });
    expect(result.ok ? blockedSentence(result.outcome) : null).toBe(BLOCKED_SENTENCE);
    expect(await db.select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId }).from(blocks)).toEqual([
      { blockerId: rohit.id, blockedId: ananya.id },
    ]);
    // A block, not a take-back: his answer is left as it was.
    expect(await slotReturnedAt(db, answer.id)).toBeNull();
  });

  const NAMELESS_TO_HIM: [string, RowFor][] = [
    ["she withdrew it before he replied", ({ ananya }) => ({ status: "withdrawn", endedAt: ENDED, endedBy: ananya })],
    [
      "it lapsed without his reply",
      () => ({ status: "lapsed", createdAt: addDays(NOW, -4), endedAt: addHours(addDays(NOW, -4), RESPONSE_WINDOW_HOURS) }),
    ],
    [
      "it ran past his time to reply, before the lapse was written down",
      () => ({ status: "offered", createdAt: addHours(NOW, -RESPONSE_WINDOW_HOURS - 1) }),
    ],
  ];

  it.each(NAMELESS_TO_HIM)("takes the answer back instead when %s: his screens keep her nameless", async (_, rowFor) => {
    const { db, rohit, answer } = await introducedThrough(rowFor);
    expect(await blockThroughAnswerNamesHer(db, rohit.id, answer.id, NOW)).toBe(false);

    expect(await blockByAnswer(db, rohit.id, answer.id, NOW)).toEqual({
      ok: true,
      outcome: "taken_back",
      introductionsEnded: 0,
    });
    expect(await db.select().from(blocks)).toEqual([]);
    expect((await slotReturnedAt(db, answer.id))?.getTime()).toBe(NOW.getTime());
  });

  it.each(NAMED_TO_HIM)(
    "lets the Seen-by button change nothing, %s: it refuses, and neither blocks nor takes the answer back",
    async (_, rowFor) => {
      const { db, rohit, answer } = await introducedThrough(rowFor);
      const before = await db.select().from(introductions);

      expect(await takeBackAnswer(db, rohit.id, answer.id, NOW)).toEqual({
        ok: false,
        error: "introduced",
        message: expect.stringContaining("introduced themselves to you through this answer"),
      });
      expect(await db.select().from(blocks)).toEqual([]);
      expect(await slotReturnedAt(db, answer.id)).toBeNull();
      expect(await db.select().from(introductions)).toEqual(before);
    },
  );

  it.each(NAMELESS_TO_HIM)("lets the Seen-by button take the answer back when %s", async (_, rowFor) => {
    const { db, rohit, answer } = await introducedThrough(rowFor);

    expect(await takeBackAnswer(db, rohit.id, answer.id, NOW)).toEqual({ ok: true });
    expect(await db.select().from(blocks)).toEqual([]);
    expect((await slotReturnedAt(db, answer.id))?.getTime()).toBe(NOW.getTime());
  });

  // Block and Report through his answer act on the person who asked whenever
  // the introduction through it names her (`introductionNamesHer`), so every
  // screen and file of his must name her in exactly those cases, and no other.
  it.each([
    ...NAMED_TO_HIM.map(([when, rowFor]) => [when, rowFor, "Ananya"] as const),
    ...NAMELESS_TO_HIM.map(([when, rowFor]) => [when, rowFor, null] as const),
  ])("names her on his list of introductions and in his data export exactly when Block would block her: %s", async (_, rowFor, named) => {
    const { db, rohit, answer, introduction } = await introducedThrough(rowFor);

    expect(await blockThroughAnswerNamesHer(db, rohit.id, answer.id, NOW)).toBe(named !== null);
    expect(await myIntroductions(db, rohit.id, NOW)).toEqual([
      expect.objectContaining({ id: introduction.id, otherFirstName: named ?? "" }),
    ]);
    expect((await exportMyData(db, rohit.id, NOW))?.introductions).toEqual([expect.objectContaining({ withFirstName: named })]);
  });

  type Ids = { ananya: string; rohit: string };

  /** Ways one of the two can be out of view while her offer waits for his reply. None of them ends the offer. */
  const OUT_OF_VIEW: [string, (db: Db, ids: Ids) => Promise<unknown>][] = [
    ["she has paused her profile", (db, { ananya }) => outOfView(db, ananya, { status: "paused" })],
    ["she is hidden while a report about her is reviewed", (db, { ananya }) => outOfView(db, ananya, { hiddenPendingReview: true })],
    ["he has paused his profile", (db, { rohit }) => outOfView(db, rohit, { status: "paused" })],
    ["he is hidden while a report about him is reviewed", (db, { rohit }) => outOfView(db, rohit, { hiddenPendingReview: true })],
  ];

  function outOfView(db: Db, userId: string, change: Partial<typeof members.$inferInsert>) {
    return db
      .update(members)
      .set({ ...change, lastOutOfViewAt: NOW })
      .where(eq(members.userId, userId));
  }

  it.each(OUT_OF_VIEW)(
    "names her on his list and in his export while her offer waits, even when %s: a block or report through his answer acts on her",
    async (_, goOutOfView) => {
      const { db, ananya, rohit, answer, introduction } = await introducedThrough(() => ({ status: "offered" }));
      await goOutOfView(db, { ananya: ananya.id, rohit: rohit.id });
      expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("none");

      expect(await blockThroughAnswerNamesHer(db, rohit.id, answer.id, NOW)).toBe(true);
      // Her first name, as when the offer came, and nothing more of hers while one of them is out of view.
      expect(await myIntroductions(db, rohit.id, NOW)).toEqual([
        expect.objectContaining({ id: introduction.id, status: "offered", otherFirstName: "Ananya", otherId: null, openingLine: null }),
      ]);
      expect((await exportMyData(db, rohit.id, NOW))?.introductions).toEqual([
        expect.objectContaining({ withFirstName: "Ananya" }),
      ]);
    },
  );

  it("names nobody through someone else's answer", async () => {
    const { db, answer } = await introducedThrough(() => ({ status: "open", respondedAt: REPLIED }));
    const imran = await makeAnswerer(db, { name: "Imran" });
    expect(await blockThroughAnswerNamesHer(db, imran.id, answer.id, NOW)).toBe(false);
  });
});

describe("an answer its writer took back", () => {
  /** When she decided, if she did, and when he takes it back. */
  const DECIDED = addHours(NOW, -6);
  const TAKEN_BACK = NOW;
  const AFTER = addHours(NOW, 1);

  type HerChoice = "undecided" | "kept" | "passed";

  function decision(choice: HerChoice) {
    if (choice === "undecided") return {};
    return { readAt: DECIDED, decision: choice === "kept" ? ("keep" as const) : ("pass" as const), decidedAt: DECIDED };
  }

  /**
   * Ananya asked a question, now closed to new answers, and Rohit answered it
   * yesterday. She has done with his answer what `choice` says, and perhaps
   * asked her one follow-up; then he takes it back from his Seen-by list.
   */
  async function takenBack(choice: HerChoice, extra: Partial<typeof answers.$inferInsert> = {}) {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const question = await makeQuestion(db, ananya.id, {
      openedAt: addDays(NOW, -2),
      status: "closed",
      closedAt: addHours(NOW, -12),
    });
    const answer = await makeAnswer(db, question.id, rohit.id, { createdAt: addDays(NOW, -1), ...decision(choice), ...extra });
    const usedBefore = await answersUsedThisWeek(db, rohit.id, TAKEN_BACK);
    const leftBefore = await answersLeftThisWeek(db, rohit.id, rohit.city, TAKEN_BACK);
    expect(await profileAccess(db, ananya.id, rohit.id, TAKEN_BACK)).toBe("full");

    expect(await takeBackAnswer(db, rohit.id, answer.id, TAKEN_BACK)).toEqual({ ok: true });
    return { db, ananya, rohit, question, answer, usedBefore, leftBefore };
  }

  async function stored(db: Db, answerId: string) {
    const [row] = await db.select().from(answers).where(eq(answers.id, answerId));
    return row;
  }

  it.each(["undecided", "kept", "passed"] as const)("no longer opens his profile to her once %s", async (choice) => {
    const { db, ananya, rohit } = await takenBack(choice);

    expect(await profileAccess(db, ananya.id, rohit.id, AFTER)).toBe("none");
    expect(await whoCanSeeMe(db, rohit.id, AFTER)).toEqual([]);
  });

  it("refuses a keep, a pass, a tag, a pass of the rest and an introduction on an answer she had not decided on", async () => {
    const { db, ananya, question, answer } = await takenBack("undecided");
    const refused = { ok: false, error: "taken_back", message: expect.stringContaining("took this answer back") };

    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "keep" }, AFTER)).toMatchObject(refused);
    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "pass" }, AFTER)).toMatchObject(refused);
    expect(await tagAnswer(db, ananya.id, answer.id, "funny", AFTER)).toMatchObject(refused);
    expect(await introduce(db, ananya.id, answer.id, "", AFTER)).toMatchObject(refused);
    expect(await passTheRest(db, ananya.id, question.id, AFTER)).toEqual({ ok: true, passed: 0 });

    expect(await stored(db, answer.id)).toMatchObject({ decision: null, readAt: null, tags: [] });
    expect(await db.select().from(introductions)).toEqual([]);
  });

  it("refuses a pass, a follow-up and an introduction on an answer she was keeping", async () => {
    const { db, ananya, answer } = await takenBack("kept");
    const refused = { ok: false, error: "taken_back", message: expect.stringContaining("took this answer back") };

    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "pass" }, AFTER)).toMatchObject(refused);
    expect(await askFollowup(db, ananya.id, answer.id, "Which exam was it?", AFTER)).toMatchObject(refused);
    expect(await introduce(db, ananya.id, answer.id, "", AFTER)).toMatchObject(refused);

    expect(await stored(db, answer.id)).toMatchObject({ decision: "keep", followupText: null });
    expect(await db.select().from(introductions)).toEqual([]);
  });

  it("stops a follow-up already asked from waiting for his reply", async () => {
    const { db, rohit, answer } = await takenBack("kept", {
      followupText: "Which exam was it?",
      followupAskedAt: addHours(NOW, -2),
    });

    expect(await replyToFollowup(db, rohit.id, answer.id, "The final year one.", AFTER)).toMatchObject({
      ok: false,
      error: "taken_back",
    });
    expect((await stored(db, answer.id)).followupReply).toBeNull();
    const [mine] = await myAnswers(db, rohit.id, AFTER);
    expect(mine.state).toBe("taken_back");
  });

  it.each(["undecided", "kept", "passed"] as const)("still counts against his week, once %s", async (choice) => {
    const { db, rohit, usedBefore, leftBefore } = await takenBack(choice);

    expect(usedBefore).toBe(1);
    expect(await answersUsedThisWeek(db, rohit.id, AFTER)).toBe(usedBefore);
    expect(await answersLeftThisWeek(db, rohit.id, rohit.city, AFTER)).toBe(leftBefore);
  });

  it("is shown to each of them as taken back, never as not read in time", async () => {
    const { db, ananya, rohit, question, answer } = await takenBack("undecided");

    const [mine] = await myAnswers(db, rohit.id, AFTER);
    expect(mine.state).toBe("taken_back");
    const hers = await getQuestionForAsker(db, ananya.id, question.id, AFTER);
    expect(hers?.answers).toEqual([
      expect.objectContaining({
        answerId: answer.id,
        takenBack: true,
        timedOut: false,
        profileOpen: false,
        firstName: null,
        text: answer.text,
      }),
    ]);
  });

  it("does not hold back her next question: it no longer waits for her decision", async () => {
    const { db, ananya } = await takenBack("undecided");

    expect((await myQuestions(db, ananya.id, AFTER))[0].undecidedCount).toBe(0);
    expect(await canPostQuestion(db, ananya.id, AFTER)).toEqual({ ok: true });
  });
});

describe("an answer nobody read in time", () => {
  /** Ananya's question, and Rohit's answer to it, written `UNREAD_RETURN_DAYS` before `daysUp` and never decided on. */
  async function unread() {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const question = await makeQuestion(db, ananya.id, {
      openedAt: addDays(NOW, -UNREAD_RETURN_DAYS - 1),
      status: "closed",
      closedAt: addDays(NOW, -1),
    });
    const answer = await makeAnswer(db, question.id, rohit.id, { createdAt: addDays(NOW, -UNREAD_RETURN_DAYS) });
    return { db, ananya, rohit, question, answer, daysUp: NOW };
  }

  it("still gives its writer his slot back, and is shown to each of them as not read in time, never as taken back", async () => {
    const { db, ananya, rohit, question, answer, daysUp } = await unread();

    expect(await returnUnreadSlots(db, daysUp)).toBe(1);
    const row = (await db.select().from(answers).where(eq(answers.id, answer.id)))[0];
    expect(howAnswerReturned(row)).toBe("not_read_in_time");

    expect(await answersUsedThisWeek(db, rohit.id, daysUp)).toBe(0);
    expect((await myAnswers(db, rohit.id, daysUp))[0].state).toBe("not_read_in_time");
    const hers = await getQuestionForAsker(db, ananya.id, question.id, daysUp);
    expect(hers?.answers[0]).toMatchObject({ timedOut: true, takenBack: false });
    expect(await decideAnswer(db, ananya.id, answer.id, { decision: "keep" }, daysUp)).toMatchObject({
      ok: false,
      error: "timed_out",
    });
  });

  it("is left to the job, which gives the slot back and tells him so, when he takes it back after its days were already up", async () => {
    const { db, rohit, answer, daysUp } = await unread();

    // His page was drawn a moment before its days were up, and he presses Block, then Stop, a moment after. The
    // job has not run yet, so nothing has marked it; it had timed out all the same. Nothing is written over it:
    // it shows her nothing of him either way.
    const stored = async () => (await db.select().from(answers).where(eq(answers.id, answer.id)))[0];
    expect(await blockByAnswer(db, rohit.id, answer.id, daysUp)).toMatchObject({ ok: true, outcome: "taken_back" });
    expect((await stored()).slotReturnedAt).toBeNull();
    expect(await takeBackAnswer(db, rohit.id, answer.id, daysUp)).toEqual({ ok: true });
    expect((await stored()).slotReturnedAt).toBeNull();
    expect((await myAnswers(db, rohit.id, daysUp))[0].state).toBe("not_read_in_time");

    // So the job still finds it: it gives the slot back, tells him, and writes it down, as for any answer not read in time.
    expect(await returnUnreadSlots(db, daysUp)).toBe(1);
    expect(howAnswerReturned(await stored())).toBe("not_read_in_time");
    expect(await db.select({ subject: outbox.subject }).from(outbox).where(eq(outbox.toUserId, rohit.id))).toEqual([
      { subject: "Your answer was not read in time" },
    ]);
    expect(await db.select({ userId: events.userId }).from(events).where(eq(events.type, "slot_returned"))).toEqual([
      { userId: rohit.id },
    ]);
  });

  it("counts against his week only while it waits, and not once its slot has come back", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const answer = await makeAnswer(db, (await makeQuestion(db, ananya.id)).id, rohit.id, { createdAt: addHours(NOW, -1) });
    expect(await answersUsedThisWeek(db, rohit.id, NOW)).toBe(1);

    // His week and its days end together, so here the mark is dated as the job would date it, at the end of its days.
    await db
      .update(answers)
      .set({ slotReturnedAt: addDays(answer.createdAt, UNREAD_RETURN_DAYS) })
      .where(eq(answers.id, answer.id));
    expect(await answersUsedThisWeek(db, rohit.id, NOW)).toBe(0);

    // Marked a moment earlier, the same answer would have been taken back, and would still count.
    await db
      .update(answers)
      .set({ slotReturnedAt: addHours(addDays(answer.createdAt, UNREAD_RETURN_DAYS), -1) })
      .where(eq(answers.id, answer.id));
    expect(await answersUsedThisWeek(db, rohit.id, NOW)).toBe(1);
  });
});

describe("the words around taking an answer back", () => {
  it("never call it a block, and say what she will see", () => {
    for (const sentence of [TAKEN_BACK_SENTENCE, STOP_SHOWING_EXPLAINED]) {
      expect(sentence).not.toMatch(/\bblocked\b|\bwill not reach\b|\bnot told\b/i);
      // No em or en dash, and no exclamation mark.
      expect(sentence).not.toMatch(new RegExp("[\\u2014\\u2013!]"));
    }
    expect(STOP_SHOWING_EXPLAINED).toContain("This is not a block");
    expect(STOP_SHOWING_EXPLAINED).toContain("marked as taken back");
    expect(TAKEN_BACK_SENTENCE).toContain("can no longer introduce themselves to you through it");
  });
});
