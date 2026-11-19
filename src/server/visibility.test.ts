import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { KEEP_DAYS } from "@/config/rules";
import { answers, blocks, introductions, members } from "@/db/schema";
import { addDays } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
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

  it("ends her view when she passes", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    await db.update(answers).set({ decision: "pass", decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));

    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
  });

  it("keeps her view while she keeps the answer, but only for a limited time", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    await db.update(answers).set({ decision: "keep", decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));

    expect(await profileAccess(db, ananya.id, rohit.id, addDays(NOW, KEEP_DAYS - 1))).toBe("full");
    expect(await profileAccess(db, ananya.id, rohit.id, addDays(NOW, KEEP_DAYS + 1))).toBe("none");
  });

  it("ends her view when the answer times out unread", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    await db.update(answers).set({ slotReturnedAt: NOW }).where(eq(answers.id, answer.id));

    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("none");
  });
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
      viewerId: ananya.id,
      viewerName: null,
      reason: "i_answered",
      access: "full",
      questionText: question.text,
      lastOpenedAt: null,
    });
    // She has introduced herself to no one, so nobody can see her.
    expect(await whoCanSeeMe(db, ananya.id, NOW)).toEqual([]);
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
