import { asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { NO_RESPONSE_LOCKOUT_DAYS, RESPONSE_WINDOW_HOURS } from "@/config/rules";
import { members, outbox, users } from "@/db/schema";
import type { Db } from "@/db";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAccount, makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { listMessages } from "./chat";
import { withdrawConsent } from "./consents";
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

  it("is nothing when she paused during his time and is still paused when the lapse is written down", async () => {
    const { db, ananya, rohit, another } = await offered();
    expect((await pauseMembership(db, ananya.id, addHours(NOW, 30))).ok).toBe(true);

    expect(await whyCannotAnswer(db, rohit.id, another.id, TIME_UP)).not.toBe("locked_out");
    expect(await settleLapses(db, TIME_UP)).toBe(1);
    expect((await memberRow(db, rohit.id)).lockedOutUntil).toBeNull();
    expect((await lastNoticeTo(db, rohit.id)).body).toContain("could not be shown to you for part of that time");
  });
});

describe("what a lapse costs him is judged on his time alone", () => {
  type World = Awaited<ReturnType<typeof offered>>;

  /**
   * Everything he can observe about the lapse: whether he may answer before
   * and after it is written down, the lockout on his row, every notice he is
   * sent and his list of introductions. `meanwhile` is what happens to her
   * after his time ran out and before the job writes the lapse.
   */
  async function whatHeSees(meanwhile: (world: World) => Promise<void>) {
    const world = await offered();
    const { db, rohit, another } = world;
    await meanwhile(world);
    const jobRuns = addHours(TIME_UP, 3);

    const beforeTheJob = await whyCannotAnswer(db, rohit.id, another.id, jobRuns);
    expect(await settleLapses(db, jobRuns)).toBe(1);
    const afterTheJob = await whyCannotAnswer(db, rohit.id, another.id, addHours(jobRuns, 1));
    const notices = await db.select().from(outbox).where(eq(outbox.toUserId, rohit.id)).orderBy(asc(outbox.id));
    const [line] = await myIntroductions(db, rohit.id, addHours(jobRuns, 1));
    return {
      beforeTheJob,
      afterTheJob,
      lockedOutUntil: (await memberRow(db, rohit.id)).lockedOutUntil,
      notices: notices.map((notice) => `${notice.subject}: ${notice.body}`),
      // Ids are made afresh in each world; everything else must match.
      line: { ...line, id: "the same in both" },
    };
  }

  const AFTER_HIS_TIME = addHours(TIME_UP, 1);

  it("locks him out when she could be seen for the whole of his time", async () => {
    const seen = await whatHeSees(async () => {});
    expect(seen.beforeTheJob).toBe("locked_out");
    expect(seen.afterTheJob).toBe("locked_out");
    expect(seen.lockedOutUntil).toEqual(lockoutEndsFor(NOW));
    expect(seen.notices[seen.notices.length - 1]).toContain(`cannot write new answers for ${NO_RESPONSE_LOCKOUT_DAYS} days`);
    expect(seen.notices.join(" ")).not.toContain("part of that time");
  });

  it.each([
    [
      "pauses",
      async ({ db, ananya }: World) => {
        expect((await pauseMembership(db, ananya.id, AFTER_HIS_TIME)).ok).toBe(true);
      },
    ],
    [
      "is hidden by a report",
      async ({ db, ananya, imran }: World) => {
        const filed = await reportMember(
          db,
          imran.id,
          { subjectId: ananya.id, category: "fake_or_impersonation", details: "" },
          AFTER_HIS_TIME,
        );
        if (!filed.ok || !filed.hiddenNow) throw new Error("the report should have hidden her");
      },
    ],
    [
      "is suspended",
      async ({ db, ananya, imran }: World) => {
        const founder = await makeAccount(db, { role: "founder" });
        const filed = await reportMember(db, imran.id, { subjectId: ananya.id, category: "harassment", details: "" }, AFTER_HIS_TIME);
        if (!filed.ok) throw new Error(filed.message);
        expect((await resolveReport(db, founder.id, filed.reportId, "suspended", addHours(AFTER_HIS_TIME, 1))).ok).toBe(true);
      },
    ],
  ] as const)("shows him exactly the same when she %s after his time ran out", async (_, meanwhile) => {
    const inView = await whatHeSees(async () => {});
    expect(await whatHeSees(meanwhile)).toEqual(inView);
  });

  const INSIDE_HIS_TIME = addHours(NOW, 10);

  /** Back in view before his time ends. (The factories give her no consents, so this is written directly.) */
  async function backInView(db: Db, userId: string) {
    await db.update(members).set({ status: "active", hiddenPendingReview: false }).where(eq(members.userId, userId));
  }

  /** Each way of going out of view the product records, inside his time, and back before it ended. */
  const OUT_OF_VIEW_INSIDE_HIS_TIME = [
    [
      "paused",
      async ({ db, ananya }: World) => {
        expect((await pauseMembership(db, ananya.id, INSIDE_HIS_TIME)).ok).toBe(true);
        await backInView(db, ananya.id);
      },
    ],
    [
      "withdrew a consent her profile depends on",
      async ({ db, ananya }: World) => {
        expect(await withdrawConsent(db, ananya.id, "declare:single", INSIDE_HIS_TIME)).toEqual({ paused: true });
        await backInView(db, ananya.id);
      },
    ],
    [
      "was hidden by a report",
      async ({ db, ananya, imran }: World) => {
        const founder = await makeAccount(db, { role: "founder" });
        const filed = await reportMember(
          db,
          imran.id,
          { subjectId: ananya.id, category: "fake_or_impersonation", details: "" },
          INSIDE_HIS_TIME,
        );
        if (!filed.ok || !filed.hiddenNow) throw new Error("the report should have hidden her");
        expect((await resolveReport(db, founder.id, filed.reportId, "dismissed", addHours(INSIDE_HIS_TIME, 2))).ok).toBe(true);
      },
    ],
  ] as const;

  /** What she may do after his time ran out, before the lapse is written down. */
  const AFTER_IT = {
    "pauses again": async ({ db, ananya }: World) => {
      expect((await pauseMembership(db, ananya.id, AFTER_HIS_TIME)).ok).toBe(true);
    },
    "is hidden by a report": async ({ db, ananya, imran }: World) => {
      const filed = await reportMember(
        db,
        imran.id,
        { subjectId: ananya.id, category: "fake_or_impersonation", details: "" },
        AFTER_HIS_TIME,
      );
      if (!filed.ok || !filed.hiddenNow) throw new Error("the report should have hidden her");
    },
    "is suspended": async ({ db, ananya, imran }: World) => {
      const founder = await makeAccount(db, { role: "founder" });
      const filed = await reportMember(db, imran.id, { subjectId: ananya.id, category: "harassment", details: "" }, AFTER_HIS_TIME);
      if (!filed.ok) throw new Error(filed.message);
      expect((await resolveReport(db, founder.id, filed.reportId, "suspended", addHours(AFTER_HIS_TIME, 1))).ok).toBe(true);
    },
  } as const;

  function expectWaived(seen: Awaited<ReturnType<typeof whatHeSees>>) {
    expect(seen.beforeTheJob).not.toBe("locked_out");
    expect(seen.afterTheJob).not.toBe("locked_out");
    expect(seen.lockedOutUntil).toBeNull();
    expect(seen.notices[seen.notices.length - 1]).toContain("could not be shown to you for part of that time");
  }

  it.each(OUT_OF_VIEW_INSIDE_HIS_TIME)(
    "waives the lockout when she %s inside his time, and still does when she pauses again after it",
    async (_, inside) => {
      const waived = await whatHeSees(inside);
      expectWaived(waived);
      const pausedAgain = await whatHeSees(async (world) => {
        await inside(world);
        await AFTER_IT["pauses again"](world);
      });
      expect(pausedAgain).toEqual(waived);
    },
  );

  it.each(Object.entries(AFTER_IT))(
    "keeps the waiver she earned him by pausing inside his time when she %s after it",
    async (_, later) => {
      const [, pausedInside] = OUT_OF_VIEW_INSIDE_HIS_TIME[0];
      const waived = await whatHeSees(pausedInside);
      expectWaived(waived);
      expect(
        await whatHeSees(async (world) => {
          await pausedInside(world);
          await later(world);
        }),
      ).toEqual(waived);
    },
  );

  it("counts only her own going out of view, and only inside his time", async () => {
    const inView = await whatHeSees(async () => {});
    const noise = await whatHeSees(async (world) => {
      const { db, ananya, imran } = world;
      // Before she introduced herself, and back in view by then.
      expect((await pauseMembership(db, ananya.id, addHours(NOW, -5))).ok).toBe(true);
      await backInView(db, ananya.id);
      // Inside his time: a consent her profile does not depend on, a report of
      // hers that hid someone else, and someone else pausing.
      expect(await withdrawConsent(db, ananya.id, "email:product_news", INSIDE_HIS_TIME)).toEqual({ paused: false });
      const filed = await reportMember(
        db,
        ananya.id,
        { subjectId: imran.id, category: "fake_or_impersonation", details: "" },
        INSIDE_HIS_TIME,
      );
      if (!filed.ok || !filed.hiddenNow) throw new Error("her report should have hidden him");
      expect((await pauseMembership(db, imran.id, INSIDE_HIS_TIME)).ok).toBe(true);
      // Then out of view after his time, which overwrites the latest moment stored.
      await AFTER_IT["pauses again"](world);
    });
    expect(noise).toEqual(inView);
  });
});
