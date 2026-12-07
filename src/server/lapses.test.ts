import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { NO_RESPONSE_LOCKOUT_DAYS, RESPONSE_WINDOW_HOURS } from "@/config/rules";
import { members, outbox, users } from "@/db/schema";
import type { Db } from "@/db";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { listMessages } from "./chat";
import { whyCannotAnswer } from "./eligibility";
import { introduce, myIntroductions, settleLapses } from "./introductions";
import { isLiveAt, lockoutEndsFor, respondByFor, statusAt } from "./lapses";
import { pauseMembership } from "./members";
import { reportMember, resolveReport } from "./safety";
import { profileAccess, whoCanSeeMe } from "./visibility";

/** Ananya introduced herself to Rohit at NOW. Imran answered the same question; Meera has another open one. */
async function offered() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  const imran = await makeAnswerer(db, { name: "Imran" });
  const question = await makeQuestion(db, ananya.id);
  const answer = await makeAnswer(db, question.id, rohit.id);
  await makeAnswer(db, question.id, imran.id);
  const meera = await makeAsker(db, { name: "Meera" });
  const another = await makeQuestion(db, meera.id);
  const made = await introduce(db, ananya.id, answer.id, "", NOW);
  if (!made.ok) throw new Error(made.message);
  return { db, ananya, rohit, imran, answer, another, introductionId: made.introductionId };
}

const TIME_UP = addHours(NOW, RESPONSE_WINDOW_HOURS + 1);

async function memberRow(db: Db, userId: string) {
  const [row] = await db.select().from(members).where(eq(members.userId, userId));
  return row;
}

async function lastNoticeTo(db: Db, userId: string) {
  const notices = await db.select().from(outbox).where(eq(outbox.toUserId, userId));
  return notices[notices.length - 1];
}

describe("the status as it stands", () => {
  const offer = { status: "offered" as const, createdAt: NOW };

  it("reads an offer as lapsed once its time is up, and leaves every other status alone", () => {
    expect(statusAt(offer, respondByFor(NOW))).toBe("offered");
    expect(statusAt(offer, addHours(respondByFor(NOW), 1))).toBe("lapsed");
    expect(statusAt({ status: "open", createdAt: NOW }, addDays(NOW, 30))).toBe("open");
    expect(isLiveAt(offer, respondByFor(NOW))).toBe(true);
    expect(isLiveAt(offer, TIME_UP)).toBe(false);
  });

  it("dates the lockout from the end of his time", () => {
    expect(lockoutEndsFor(NOW)).toEqual(addDays(addHours(NOW, RESPONSE_WINDOW_HOURS), NO_RESPONSE_LOCKOUT_DAYS));
  });
});

describe("an offer whose time ran out, before the lapse is written down", () => {
  it("shows her to him no longer, and him to her no longer through that answer", async () => {
    const { db, ananya, rohit } = await offered();
    expect(await profileAccess(db, rohit.id, ananya.id, NOW)).toBe("intro");
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("full");

    expect(await profileAccess(db, rohit.id, ananya.id, TIME_UP)).toBe("none");
    expect(await profileAccess(db, ananya.id, rohit.id, TIME_UP)).toBe("none");
  });

  it("leaves both Seen-by lists, and shows as lapsed in both lists of introductions", async () => {
    const { db, ananya, rohit } = await offered();

    expect((await whoCanSeeMe(db, ananya.id, TIME_UP)).map((line) => line.viewerName)).not.toContain("Rohit");
    expect(await whoCanSeeMe(db, rohit.id, TIME_UP)).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ reason: "i_answered", viewerName: "Ananya" })]),
    );
    const [hers] = await myIntroductions(db, ananya.id, TIME_UP);
    const [his] = await myIntroductions(db, rohit.id, TIME_UP);
    expect(hers).toMatchObject({ status: "lapsed", needsMyResponse: false });
    expect(his).toMatchObject({ status: "lapsed", needsMyResponse: false, otherId: null, openingLine: null });
  });

  it("closes the conversation to him", async () => {
    const { db, rohit, introductionId } = await offered();
    expect((await listMessages(db, rohit.id, introductionId, {}, NOW)).ok).toBe(true);
    expect(await listMessages(db, rohit.id, introductionId, {}, TIME_UP)).toMatchObject({ ok: false, error: "ended" });
  });

  it("stops him answering while it waits, then locks him out from the end of his time", async () => {
    const { db, rohit, another } = await offered();

    expect(await whyCannotAnswer(db, rohit.id, another.id, addHours(NOW, 1))).toBe("owes_response");
    expect(await whyCannotAnswer(db, rohit.id, another.id, TIME_UP)).toBe("locked_out");
    // The lockout runs from the end of his time, whether or not the job has run.
    const over = addHours(lockoutEndsFor(NOW), 1);
    expect(await whyCannotAnswer(db, rohit.id, another.id, over)).not.toBe("locked_out");
    expect(await whyCannotAnswer(db, rohit.id, another.id, over)).not.toBe("owes_response");
  });

  it("does not hold up his answering while she is paused, because he cannot answer someone out of view", async () => {
    const { db, ananya, rohit, another } = await offered();
    await pauseMembership(db, ananya.id, addHours(NOW, 1));

    expect(await whyCannotAnswer(db, rohit.id, another.id, addHours(NOW, 2))).not.toBe("owes_response");
  });
});

describe("what a lapse costs him", () => {
  it("is a lockout, from the end of his time, when she could be seen throughout", async () => {
    const { db, rohit } = await offered();
    const jobRunsLate = addDays(NOW, 4);

    expect(await settleLapses(db, jobRunsLate)).toBe(1);
    expect((await memberRow(db, rohit.id)).lockedOutUntil).toEqual(lockoutEndsFor(NOW));
  });

  it("is nothing when she paused during his time, even if she came back before it ended", async () => {
    const { db, ananya, rohit } = await offered();
    expect((await pauseMembership(db, ananya.id, addHours(NOW, 10))).ok).toBe(true);
    // Back before his time ends. (The factories give her no consents, so the resume is written directly.)
    await db.update(members).set({ status: "active" }).where(eq(members.userId, ananya.id));

    expect(await settleLapses(db, TIME_UP)).toBe(1);
    expect((await memberRow(db, rohit.id)).lockedOutUntil).toBeNull();
    expect((await lastNoticeTo(db, rohit.id)).body).toContain("no penalty");
  });

  it("is nothing when she was hidden while a report about her was reviewed", async () => {
    const { db, ananya, rohit, imran } = await offered();
    const [founder] = await db
      .insert(users)
      .values({ email: "founder@example.com", passwordHash: "x", displayName: "Founder", role: "founder", createdAt: NOW })
      .returning();
    const filed = await reportMember(
      db,
      imran.id,
      { subjectId: ananya.id, category: "fake_or_impersonation", details: "" },
      addHours(NOW, 5),
    );
    if (!filed.ok || !filed.hiddenNow) throw new Error("the report should have hidden her");
    expect((await resolveReport(db, founder.id, filed.reportId, "dismissed", addHours(NOW, 8))).ok).toBe(true);

    expect(await settleLapses(db, TIME_UP)).toBe(1);
    expect((await memberRow(db, rohit.id)).lockedOutUntil).toBeNull();
  });

  it("never shortens a lockout that already runs longer", async () => {
    const { db, rohit } = await offered();
    const longer = addDays(NOW, 30);
    await db.update(members).set({ lockedOutUntil: longer }).where(eq(members.userId, rohit.id));

    await settleLapses(db, TIME_UP);
    expect((await memberRow(db, rohit.id)).lockedOutUntil).toEqual(longer);
  });
});
