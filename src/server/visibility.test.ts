import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { KEEP_DAYS, UNREAD_RETURN_DAYS } from "@/config/rules";
import { answers, blocks, introductions, members } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { inBothWorlds, whatImranSees, type World } from "../../test/two-worlds";
import { pauseMembership } from "./members";
import { blockByAnswer, blockMember } from "./safety";
import { canViewProfile, profileAccess, recordProfileView, whoCanSeeMe } from "./visibility";

/** Ananya asks, Rohit answers. Most tests start here. */
async function askedAndAnswered() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  const question = await makeQuestion(db, ananya.id);
  const answer = await makeAnswer(db, question.id, rohit.id);
  return { db, ananya, rohit, question, answer };
}

describe("nobody is listed", () => {
  it("shows a new member to no one, and no one to them", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);

    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("none");
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
    expect(await whoCanSeeMe(db, ananya.id, NOW)).toEqual([]);
  });

  it("always lets a member see their own profile", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    expect(await profileAccess(db, ananya.id, ananya.id, NOW)).toBe("self");
  });
});

describe("answering a question", () => {
  it("lets the asker read the writer's profile, and shows the writer nothing of her", async () => {
    const { db, ananya, rohit } = await askedAndAnswered();

    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("full");
    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("none");
    expect(await canViewProfile(db, rohit.id, ananya.id, NOW)).toBe(false);
  });

  it("gives no view of him to an asker whose question he did not answer", async () => {
    const { db, rohit } = await askedAndAnswered();
    const meera = await makeAsker(db, { name: "Meera" });
    await makeQuestion(db, meera.id);

    expect(await profileAccess(db, meera.id, rohit.id, NOW)).toBe("none");
  });

  it.each(["keep", "pass"] as const)(
    "keeps her view for a limited time once she has decided, the same after a %s",
    async (decision) => {
      const { db, ananya, rohit, answer } = await askedAndAnswered();
      await db.update(answers).set({ decision, decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));

      expect(await profileAccess(db, ananya.id, rohit.id, addDays(NOW, KEEP_DAYS - 1))).toBe("full");
      expect(await profileAccess(db, ananya.id, rohit.id, addDays(NOW, KEEP_DAYS))).toBe("none");
      expect(await profileAccess(db, ananya.id, rohit.id, addDays(NOW, KEEP_DAYS + 1))).toBe("none");
    },
  );

  it("ends her view when the answer times out unread", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    await db
      .update(answers)
      .set({ createdAt: addDays(NOW, -UNREAD_RETURN_DAYS), slotReturnedAt: NOW })
      .where(eq(answers.id, answer.id));

    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
  });

  it.each(["keep", "pass"] as const)(
    "ends her view at once when he takes the answer back, even after a %s that would still have lasted",
    async (decision) => {
      const { db, ananya, rohit, answer } = await askedAndAnswered();
      await db.update(answers).set({ decision, decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));
      const takenBack = addDays(NOW, 1);
      expect(await profileAccess(db, ananya.id, rohit.id, takenBack)).toBe("full");

      await db.update(answers).set({ slotReturnedAt: takenBack }).where(eq(answers.id, answer.id));
      expect(await profileAccess(db, ananya.id, rohit.id, takenBack)).toBe("none");
      expect(await whoCanSeeMe(db, rohit.id, takenBack)).toEqual([]);
    },
  );
});

describe("introducing yourself", () => {
  it("shows him a little of her at first, and everything once he has said yes", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    const introduction = await makeIntroduction(db, answer, ananya.id);

    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("intro");
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("full");

    await db.update(introductions).set({ status: "open" }).where(eq(introductions.id, introduction.id));
    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("full");
  });

  it.each(["declined", "lapsed", "withdrawn", "closed"] as const)(
    "ends both views when the introduction is %s",
    async (status) => {
      const { db, ananya, rohit, answer } = await askedAndAnswered();
      await db.update(answers).set({ decision: "introduce", decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));
      await makeIntroduction(db, answer, ananya.id, { status });

      expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("none");
      expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
    },
  );

  it("does not let a different man see her because she introduced herself to one", async () => {
    const { db, ananya, question, answer } = await askedAndAnswered();
    await makeIntroduction(db, answer, ananya.id, { status: "open" });
    const imran = await makeAnswerer(db, { name: "Imran" });
    await makeAnswer(db, question.id, imran.id);

    expect(await profileAccess(db, imran.id, ananya.id, NOW)).toBe("none");
  });
});

describe("things that end every view at once", () => {
  it("a block, in either direction", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    await makeIntroduction(db, answer, ananya.id, { status: "open" });
    await db.insert(blocks).values({ blockerId: ananya.id, blockedId: rohit.id, at: NOW });

    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("none");
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
  });

  it.each(["suspended", "paused"] as const)("a %s member sees nobody and is seen by nobody", async (status) => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    await makeIntroduction(db, answer, ananya.id, { status: "open" });
    await db.update(members).set({ status }).where(eq(members.userId, rohit.id));

    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("none");
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
  });

  it("a profile hidden while a report is reviewed", async () => {
    const { db, ananya, rohit } = await askedAndAnswered();
    await db.update(members).set({ hiddenPendingReview: true }).where(eq(members.userId, rohit.id));

    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
  });
});

describe("the Seen-by list", () => {
  it("tells an answerer that the asker can read his profile, without saying who she is", async () => {
    const { db, ananya, rohit, question } = await askedAndAnswered();

    const list = await whoCanSeeMe(db, rohit.id, NOW);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      viewerId: null,
      viewerName: null,
      reason: "i_answered",
      access: "full",
      questionText: question.text,
      introductionId: null,
      lastOpenedAt: null,
    });
    // Undecided, the view lasts until the answer would go back to him unread.
    expect(list[0].until?.getTime()).toBe(addDays(NOW, UNREAD_RETURN_DAYS).getTime());
    // She has introduced herself to no one, so nobody can see her.
    expect(await whoCanSeeMe(db, ananya.id, NOW)).toEqual([]);
  });

  it("carries no id and no name of an asker who has not introduced herself, even once she opened his profile", async () => {
    const { db, ananya, rohit } = await askedAndAnswered();
    await recordProfileView(db, ananya.id, rohit.id, NOW);

    const list = await whoCanSeeMe(db, rohit.id, addDays(NOW, 1));
    expect(list).toHaveLength(1);
    expect(list[0].lastOpenedAt).toBeNull();
    const sent = JSON.stringify(list);
    expect(sent).not.toContain(ananya.id);
    expect(sent).not.toContain("Ananya");
    expect(list[0].key).not.toContain(ananya.id);
  });

  it("gives no opening time on the lines of an unnamed asker, so two of her questions cannot be tied together", async () => {
    const { db, ananya, rohit } = await askedAndAnswered();
    const second = await makeQuestion(db, ananya.id, { text: "Walk me through your last Sunday." });
    await makeAnswer(db, second.id, rohit.id);
    const meera = await makeAsker(db, { name: "Meera" });
    await makeAnswer(db, (await makeQuestion(db, meera.id)).id, rohit.id);
    await recordProfileView(db, ananya.id, rohit.id, addDays(NOW, 1));

    const list = await whoCanSeeMe(db, rohit.id, addDays(NOW, 2));
    expect(list).toHaveLength(3);
    expect(list.map((line) => line.lastOpenedAt)).toEqual([null, null, null]);
  });

  it("counts, on a named line, only the openings since that line began", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    // He opened her profile during an earlier introduction, long before this one.
    await recordProfileView(db, rohit.id, ananya.id, addDays(NOW, -30));
    const introducedAt = addDays(NOW, 1);
    await makeIntroduction(db, answer, ananya.id, { createdAt: introducedAt });

    const before = await whoCanSeeMe(db, ananya.id, addDays(NOW, 2));
    expect(before).toHaveLength(1);
    expect(before[0].lastOpenedAt).toBeNull();

    await recordProfileView(db, rohit.id, ananya.id, introducedAt);
    const after = await whoCanSeeMe(db, ananya.id, addDays(NOW, 2));
    expect(after[0].lastOpenedAt?.getTime()).toBe(introducedAt.getTime());
  });

  it("lists a passed answer exactly like a kept one, until the same horizon, and drops both after it", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const meera = await makeAsker(db, { name: "Meera" });
    const rohit = await makeAnswerer(db, { name: "Rohit" });
    const kept = await makeAnswer(db, (await makeQuestion(db, ananya.id)).id, rohit.id);
    const passed = await makeAnswer(db, (await makeQuestion(db, meera.id)).id, rohit.id);
    const decidedAt = addDays(NOW, 1);
    await db.update(answers).set({ decision: "keep", decidedAt, readAt: decidedAt }).where(eq(answers.id, kept.id));
    await db.update(answers).set({ decision: "pass", decidedAt, readAt: decidedAt }).where(eq(answers.id, passed.id));

    const before = await whoCanSeeMe(db, rohit.id, addDays(decidedAt, KEEP_DAYS - 1));
    expect(before).toHaveLength(2);
    // Everything but which answer and question the line is about.
    const lineFor = (answerId: string) => {
      const line = before.find((entry) => entry.answerId === answerId);
      if (!line) throw new Error("the line should be listed");
      return { ...line, key: "", answerId: "", questionText: "" };
    };
    expect(lineFor(passed.id)).toEqual(lineFor(kept.id));
    expect(lineFor(passed.id).until?.getTime()).toBe(addDays(decidedAt, KEEP_DAYS).getTime());

    expect(await whoCanSeeMe(db, rohit.id, addDays(decidedAt, KEEP_DAYS))).toEqual([]);
  });

  it("names someone who has introduced herself by her first name only, and only her", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya Rao" });
    const rohit = await makeAnswerer(db, { name: "Rohit Verma" });
    const answer = await makeAnswer(db, (await makeQuestion(db, ananya.id)).id, rohit.id);
    const introduction = await makeIntroduction(db, answer, ananya.id);

    const his = await whoCanSeeMe(db, rohit.id, NOW);
    expect(his).toHaveLength(1);
    expect(his[0]).toMatchObject({ viewerId: ananya.id, viewerName: "Ananya", introductionId: introduction.id, until: null });
    expect(JSON.stringify(his)).not.toContain("Rao");

    const hers = await whoCanSeeMe(db, ananya.id, NOW);
    expect(hers[0]).toMatchObject({ viewerId: rohit.id, viewerName: "Rohit", until: null });
    expect(JSON.stringify(hers)).not.toContain("Verma");
    expect(new Set([...his, ...hers].map((entry) => entry.key)).size).toBe(2);
  });

  it("names each person she introduced herself to, and notes when they opened her profile", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    const introduction = await makeIntroduction(db, answer, ananya.id);
    const opened = addDays(NOW, 1);
    await recordProfileView(db, rohit.id, ananya.id, opened);

    const list = await whoCanSeeMe(db, ananya.id, addDays(NOW, 2));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      viewerId: rohit.id,
      viewerName: "Rohit",
      reason: "i_introduced_myself",
      access: "intro",
      introductionId: introduction.id,
    });
    expect(list[0].lastOpenedAt?.getTime()).toBe(opened.getTime());

    // Once she has introduced herself, he is told who can see him by name.
    expect((await whoCanSeeMe(db, rohit.id, NOW))[0].viewerName).toBe("Ananya");
  });

  it("empties again when she withdraws", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    await db.update(answers).set({ decision: "introduce", decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));
    await makeIntroduction(db, answer, ananya.id, { status: "withdrawn" });

    expect(await whoCanSeeMe(db, ananya.id, NOW)).toEqual([]);
    expect(await whoCanSeeMe(db, rohit.id, NOW)).toEqual([]);
  });
});

/**
 * Imran knows Meera by name through an introduction on her first question,
 * and also answered a second question whose asker he has not been told: Meera
 * in one world, Priya in the other (test/two-worlds.ts). Whatever happens
 * between him and Meera, by his act or by hers, the line for the second
 * question must not change only in the world where that question is hers.
 */
describe("a Seen-by line that does not name its viewer, beside someone he knows by name", () => {
  const LATER = addHours(NOW, 1);

  const BETWEEN_THEM: [string, (world: World) => Promise<unknown>][] = [
    // The menu on their conversation names his answer to her first question.
    ["he blocks Meera from their conversation", (world) => blockByAnswer(world.db, world.imran.id, world.answer1.id, LATER)],
    ["Meera blocks him", (world) => blockMember(world.db, world.meera.id, world.imran.id, LATER)],
    ["Meera pauses her profile", (world) => pauseMembership(world.db, world.meera.id, LATER)],
    [
      "Meera is hidden while a report about her is reviewed",
      (world) =>
        world.db
          .update(members)
          .set({ hiddenPendingReview: true, lastOutOfViewAt: LATER })
          .where(eq(members.userId, world.meera.id)),
    ],
  ];

  it.each(BETWEEN_THEM)("stays, in both worlds alike, when %s", async (_, act) => {
    const [hers, strangers] = await inBothWorlds({}, async (world) => {
      await act(world);
      return whatImranSees(world, addHours(LATER, 1));
    });

    expect(hers).toEqual(strangers);
    // Meera's own line has gone; the line for the second question is still there, naming nobody.
    expect(hers.seenBy).toEqual([expect.objectContaining({ answerId: "answer2", viewerId: null, viewerName: null })]);
  });
});

describe("an undecided answer whose days are up", () => {
  it("stops opening his profile to her at that moment, whether or not the job has written it back", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    const daysUp = addDays(NOW, UNREAD_RETURN_DAYS);
    expect((await db.select().from(answers).where(eq(answers.id, answer.id)))[0].slotReturnedAt).toBeNull();

    expect(await profileAccess(db, ananya.id, rohit.id, addDays(daysUp, -1))).toBe("full");
    expect(await profileAccess(db, ananya.id, rohit.id, daysUp)).toBe("none");
    // His Seen-by line ends on the day it promised, and not later.
    const [line] = await whoCanSeeMe(db, rohit.id, addDays(daysUp, -1));
    expect(line.until?.getTime()).toBe(daysUp.getTime());
    expect(await whoCanSeeMe(db, rohit.id, daysUp)).toEqual([]);
  });
});

describe("an id that is not shaped like one", () => {
  it("opens nothing, and is turned away before it reaches the database", async () => {
    const { db, ananya, rohit } = await askedAndAnswered();

    for (const id of ["", "not-an-id", `${rohit.id}x`, "1 or 1=1"]) {
      expect(await profileAccess(db, ananya.id, id, NOW)).toBe("none");
      expect(await profileAccess(db, id, rohit.id, NOW)).toBe("none");
    }
  });
});
