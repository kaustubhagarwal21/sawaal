import { randomBytes } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { asc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { describe, expect, it, onTestFinished, vi, type Mock } from "vitest";

import { ABOUT_MAX_CHARS, EMPLOYER_MAX_CHARS, ROLE_TITLE_MAX_CHARS } from "@/config/rules";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { consents, events, members, users } from "@/db/schema";
import { addDays } from "@/lib/time";

import { NOW, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { recordConsent, withdrawConsent } from "./consents";
import {
  completeJoining,
  declareSingle,
  getOwnProfile,
  newMemberCode,
  pauseMembership,
  rebalanceRoles,
  resumeMembership,
  setPrivacyChoices,
  startMembership,
  updateProfile,
} from "./members";

// Member codes are random, so the only way to test what happens when two
// clash is to decide, for one test, what the random bytes will be. Everywhere
// else this wrapper passes straight through to the real function.
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:crypto")>();
  return { ...real, randomBytes: vi.fn(real.randomBytes) };
});

/**
 * A fresh database that is closed when the test ends. Each one is a whole
 * Postgres held in memory, and this file opens many: left open, they make
 * the test process too heavy to shut down promptly.
 */
async function testDb(): Promise<Db> {
  const db = await createTestDb();
  onTestFinished(() => (db as Db & { $client: { close(): Promise<void> } }).$client.close());
  return db;
}

const INPUT = {
  gender: "woman",
  seeking: "men",
  birthYear: 2001,
  city: "bengaluru",
  homeState: "Karnataka",
  languages: ["Hindi", "English"],
  intent: "long_term",
};

const LINES = {
  aboutWeekend: "Long runs around Cubbon Park, then filter coffee.",
  aboutSurprise: "I can name most birds in Bengaluru by their call.",
  aboutLookingFor: "Someone curious, kind to waiters, and happy to argue about films.",
};

/** Someone with an account who has agreed to the one consent that must come first. */
async function makeAccount(db: Db, email = "new@example.com", consented = true) {
  const [user] = await db
    .insert(users)
    .values({ email, passwordHash: "not-a-real-hash", displayName: "New", createdAt: NOW })
    .returning();
  if (consented) await recordConsent(db, user.id, "process:gender_and_seeking", true, NOW);
  return user;
}

type Maker = typeof makeAsker;

/** A member who has done every step of joining except the last. */
async function readyToJoin(db: Db, make: Maker, input: Parameters<Maker>[1] = {}) {
  const member = await make(db, {
    status: "onboarding",
    canAsk: false,
    canAnswer: false,
    admittedAt: null,
    verification: "invited",
    singleDeclaredAt: NOW,
    ...LINES,
    ...input,
  });
  await recordConsent(db, member.id, "process:gender_and_seeking", true, NOW);
  await recordConsent(db, member.id, "declare:single", true, NOW);
  return member;
}

async function memberRow(db: Db, userId: string) {
  const [row] = await db.select().from(members).where(eq(members.userId, userId));
  return row;
}

/** A city with this many active women seeking men and men seeking women. */
async function cityOf(db: Db, women: number, men: number) {
  const askers = [];
  for (let index = 0; index < women; index += 1) askers.push(await makeAsker(db));
  for (let index = 0; index < men; index += 1) await makeAnswerer(db);
  return askers;
}

describe("starting to join", () => {
  it("creates the member in status onboarding, dated by the given time", async () => {
    const db = await testDb();
    const user = await makeAccount(db);
    const later = addDays(NOW, 3);

    const result = await startMembership(db, user.id, { ...INPUT, roleTitle: "  Backend   engineer ", employer: "Infosys" }, later);

    expect(result).toMatchObject({ ok: true });
    const member = await memberRow(db, user.id);
    expect(member).toMatchObject({
      gender: "woman",
      seeking: "men",
      birthYear: 2001,
      city: "bengaluru",
      homeState: "Karnataka",
      intent: "long_term",
      roleTitle: "Backend engineer",
      employer: "Infosys",
      status: "onboarding",
      verification: "none",
      canAsk: false,
      canAnswer: false,
      admittedAt: null,
    });
    expect(member.createdAt.getTime()).toBe(later.getTime());
    expect(result.ok && result.memberCode).toBe(member.memberCode);
  });

  it("keeps each chosen language once, in the catalogue's order", async () => {
    const db = await testDb();
    const user = await makeAccount(db);

    await startMembership(db, user.id, { ...INPUT, languages: ["Kannada", "English", "Kannada"] }, NOW);

    expect((await memberRow(db, user.id)).languages).toEqual(["English", "Kannada"]);
  });

  it("refuses until consent to use gender and seeking has been given", async () => {
    const db = await testDb();
    const user = await makeAccount(db, "new@example.com", false);

    expect(await startMembership(db, user.id, INPUT, NOW)).toMatchObject({ ok: false, error: "consent_needed" });
    expect(await memberRow(db, user.id)).toBeUndefined();
  });

  it("refuses again once that consent has been withdrawn", async () => {
    const db = await testDb();
    const user = await makeAccount(db);
    await withdrawConsent(db, user.id, "process:gender_and_seeking", NOW);

    expect(await startMembership(db, user.id, INPUT, NOW)).toMatchObject({ error: "consent_needed" });
  });

  it("refuses a second start for the same person", async () => {
    const db = await testDb();
    const user = await makeAccount(db);
    await startMembership(db, user.id, INPUT, NOW);

    expect(await startMembership(db, user.id, { ...INPUT, city: "pune" }, NOW)).toMatchObject({
      ok: false,
      error: "already_started",
    });
    expect((await memberRow(db, user.id)).city).toBe("bengaluru");
  });

  it("refuses anyone who might still be under eighteen, since only the year of birth is known", async () => {
    const db = await testDb();
    const user = await makeAccount(db);

    // Born in 2008, they turn eighteen some time in 2026: not certain yet in November.
    expect(await startMembership(db, user.id, { ...INPUT, birthYear: 2008 }, NOW)).toMatchObject({
      ok: false,
      error: "too_young",
    });
    expect((await startMembership(db, user.id, { ...INPUT, birthYear: 2007 }, NOW)).ok).toBe(true);
  });

  it.each([
    [{ city: "atlantis" }, "city"],
    [{ homeState: "Narnia" }, "home state"],
    [{ languages: [] }, "language"],
    [{ languages: ["English", "Klingon"] }, "language"],
    [{ gender: "other" }, "gender"],
    [{ seeking: "nobody" }, "who you are looking for"],
    [{ intent: "casual" }, "what you are looking for"],
    [{ birthYear: 1800 }, "year of birth"],
    [{ birthYear: 2001.5 }, "year of birth"],
    [{ roleTitle: "Engineer, call 98765 43210" }, "phone number"],
    [{ roleTitle: "x".repeat(ROLE_TITLE_MAX_CHARS + 1) }, "What you do"],
    [{ employer: "x".repeat(EMPLOYER_MAX_CHARS + 1) }, "employer"],
  ])("refuses %j as invalid, with a message naming the %s", async (change, named) => {
    const db = await testDb();
    const user = await makeAccount(db);

    const result = await startMembership(db, user.id, { ...INPUT, ...change }, NOW);

    expect(result).toMatchObject({ ok: false, error: "invalid" });
    expect(!result.ok && result.message).toContain(named);
    expect(await memberRow(db, user.id)).toBeUndefined();
  });

  it("checks in a fixed order: consent, then an earlier start, then age, then the rest", async () => {
    const db = await testDb();
    const unconsented = await makeAccount(db, "one@example.com", false);
    const started = await makeAsker(db);
    await recordConsent(db, started.id, "process:gender_and_seeking", true, NOW);
    const fresh = await makeAccount(db, "two@example.com");
    const tooYoungAndInvalid = { ...INPUT, birthYear: 2012, city: "atlantis" };

    expect(await startMembership(db, unconsented.id, tooYoungAndInvalid, NOW)).toMatchObject({ error: "consent_needed" });
    expect(await startMembership(db, started.id, tooYoungAndInvalid, NOW)).toMatchObject({ error: "already_started" });
    expect(await startMembership(db, fresh.id, tooYoungAndInvalid, NOW)).toMatchObject({ error: "too_young" });
  });

  it("gives a member code of SW- and five characters that cannot be misread", async () => {
    const db = await testDb();
    const user = await makeAccount(db);

    const result = await startMembership(db, user.id, INPUT, NOW);

    expect(result.ok && result.memberCode).toMatch(/^SW-[A-HJ-NP-Z2-9]{5}$/);
    for (let index = 0; index < 200; index += 1) {
      expect(newMemberCode()).toMatch(/^SW-[A-HJ-NP-Z2-9]{5}$/);
    }
  });

  it("tries a new code when the first one is already someone else's", async () => {
    const db = await testDb();
    const one = await makeAccount(db, "one@example.com");
    const two = await makeAccount(db, "two@example.com");
    // The next two codes drawn are forced to be the same one.
    const sameBytes = Buffer.alloc(5);
    (randomBytes as unknown as Mock).mockReturnValueOnce(sameBytes).mockReturnValueOnce(sameBytes);

    const first = await startMembership(db, one.id, INPUT, NOW);
    const second = await startMembership(db, two.id, INPUT, NOW);

    expect(first).toMatchObject({ ok: true, memberCode: "SW-AAAAA" });
    expect(second.ok).toBe(true);
    expect(second.ok && second.memberCode).not.toBe("SW-AAAAA");
    expect((await memberRow(db, two.id)).memberCode).toMatch(/^SW-[A-HJ-NP-Z2-9]{5}$/);
  });
});

describe("the three lines about yourself", () => {
  it("saves them tidied, with the other profile choices", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db);

    const result = await updateProfile(
      db,
      ananya.id,
      {
        ...LINES,
        aboutWeekend: "  Long runs,\n then   filter coffee.  ",
        roleTitle: " Product designer ",
        showCollege: true,
        languages: ["Tamil", "English"],
        intent: "marriage_soon",
      },
      NOW,
    );

    expect(result).toEqual({ ok: true });
    expect(await memberRow(db, ananya.id)).toMatchObject({
      aboutWeekend: "Long runs, then filter coffee.",
      aboutSurprise: LINES.aboutSurprise,
      aboutLookingFor: LINES.aboutLookingFor,
      roleTitle: "Product designer",
      showCollege: true,
      languages: ["English", "Tamil"],
      intent: "marriage_soon",
    });
  });

  it("leaves languages and intent alone when they are not sent", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db, { languages: ["Hindi"], intent: "open" });

    await updateProfile(db, ananya.id, { ...LINES, roleTitle: "", showCollege: false }, NOW);

    expect(await memberRow(db, ananya.id)).toMatchObject({ languages: ["Hindi"], intent: "open", roleTitle: null });
  });

  it("writes nothing when the record of what it replaced cannot be written, so a change never stands without one", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db, { ...LINES, languages: ["Hindi"], intent: "open" });
    // The event log refuses this one kind of line, as a write that fails would.
    await db.execute(sql`alter table events add constraint refuses_profile_records check (type <> 'profile_updated')`);
    const before = await memberRow(db, ananya.id);

    await expect(
      updateProfile(
        db,
        ananya.id,
        { ...LINES, aboutWeekend: "Something new.", roleTitle: "", showCollege: true, languages: ["Tamil"], intent: "marriage_soon" },
        NOW,
      ),
    ).rejects.toThrow();

    expect(await memberRow(db, ananya.id)).toEqual(before);
  });

  it("reads the member's row inside its own transaction, so two saves at once neither undo each other nor claim to replace the same languages", async () => {
    // What this checks is the read inside the transaction: the in-memory test
    // database runs one transaction at a time, so these two saves never truly
    // overlap. The row lock (`for update` in updateProfile), which keeps them
    // apart on PostgreSQL, where both could otherwise read the row before
    // either writes, is not exercised here; it is checked by reading the code,
    // or against a real PostgreSQL.
    const db = await testDb();
    const ananya = await makeAsker(db, { ...LINES, languages: ["Hindi"], intent: "open" });
    const base = { ...LINES, roleTitle: "", showCollege: false };

    const saved = await Promise.all([
      updateProfile(db, ananya.id, { ...base, languages: ["Tamil"] }, NOW),
      updateProfile(db, ananya.id, { ...base, intent: "marriage_soon" }, NOW),
    ]);

    expect(saved).toEqual([{ ok: true }, { ok: true }]);
    expect(await memberRow(db, ananya.id)).toMatchObject({ languages: ["Tamil"], intent: "marriage_soon" });
    // Each record says what its own save replaced: the first the row as it
    // was, the second the row as the first save left it, whichever came first.
    const records = (
      await db.select().from(events).where(eq(events.type, "profile_updated")).orderBy(asc(events.id))
    ).map((row) => (row.meta as { before?: unknown } | null)?.before);
    expect(records).toHaveLength(2);
    expect(records[0]).toEqual({ languages: ["Hindi"], intent: "open" });
    expect([
      { languages: ["Tamil"], intent: "open" },
      { languages: ["Hindi"], intent: "marriage_soon" },
    ]).toContainEqual(records[1]);
  });

  it("refuses a line longer than the limit, and allows one exactly at it", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db);
    const atLimit = "a".repeat(ABOUT_MAX_CHARS);

    expect(
      await updateProfile(db, ananya.id, { ...LINES, aboutSurprise: `${atLimit}b`, roleTitle: "", showCollege: false }, NOW),
    ).toMatchObject({ ok: false, error: "bad_text" });
    expect(
      (await updateProfile(db, ananya.id, { ...LINES, aboutSurprise: atLimit, roleTitle: "", showCollege: false }, NOW)).ok,
    ).toBe(true);
  });

  it.each([
    ["aboutWeekend", "Call me on 98765 43210 any weekend."],
    ["aboutSurprise", "I answer faster at ananya@example.com than here."],
    ["aboutLookingFor", "Find me at instagram.com first."],
    ["roleTitle", "Designer, rohit@okaxis"],
  ])("refuses contact details in %s and saves nothing", async (field, text) => {
    const db = await testDb();
    const ananya = await makeAsker(db);

    const result = await updateProfile(db, ananya.id, { ...LINES, roleTitle: "", showCollege: true, [field]: text }, NOW);

    expect(result).toMatchObject({ ok: false, error: "bad_text" });
    expect(await memberRow(db, ananya.id)).toMatchObject({ aboutWeekend: "", showCollege: false });
  });

  it("lets a member who is still joining save a half-written profile, but not empty a live one", async () => {
    const db = await testDb();
    const joining = await makeAsker(db, { status: "onboarding" });
    const live = await makeAsker(db, LINES);
    const halfDone = { ...LINES, aboutLookingFor: "   ", roleTitle: "", showCollege: false };

    expect((await updateProfile(db, joining.id, halfDone, NOW)).ok).toBe(true);
    expect(await updateProfile(db, live.id, halfDone, NOW)).toMatchObject({ ok: false, error: "bad_text" });
    expect((await memberRow(db, live.id)).aboutLookingFor).toBe(LINES.aboutLookingFor);
  });

  it("refuses a language or an intent that is not on the list", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db);
    const base = { ...LINES, roleTitle: "", showCollege: false };

    expect(await updateProfile(db, ananya.id, { ...base, languages: ["Elvish"] }, NOW)).toMatchObject({ error: "invalid" });
    expect(await updateProfile(db, ananya.id, { ...base, languages: [] }, NOW)).toMatchObject({ error: "invalid" });
    expect(await updateProfile(db, ananya.id, { ...base, intent: "casual" }, NOW)).toMatchObject({ error: "invalid" });
  });

  it("refuses someone who has not started joining", async () => {
    const db = await testDb();
    const user = await makeAccount(db);

    expect(await updateProfile(db, user.id, { ...LINES, roleTitle: "", showCollege: false }, NOW)).toMatchObject({
      ok: false,
      error: "no_membership",
    });
  });
});

describe("privacy choices", () => {
  it("saves the three choices and the employer they rely on", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db, { college: "RV College of Engineering" });

    const result = await setPrivacyChoices(
      db,
      ananya.id,
      { hideFromCollege: true, hideFromEmployer: true, hideFromHomeState: false, employer: "  Tata Consultancy  Services " },
      NOW,
    );

    expect(result).toEqual({ ok: true, collegeKnown: true });
    expect(await memberRow(db, ananya.id)).toMatchObject({
      hideFromCollege: true,
      hideFromEmployer: true,
      hideFromHomeState: false,
      employer: "Tata Consultancy Services",
    });
  });

  it("keeps the stored employer when none is sent, and clears it when an empty one is", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db, { employer: "Infosys" });
    const choices = { hideFromCollege: false, hideFromEmployer: true, hideFromHomeState: true };

    expect((await setPrivacyChoices(db, ananya.id, choices, NOW)).ok).toBe(true);
    expect((await memberRow(db, ananya.id)).employer).toBe("Infosys");

    expect((await setPrivacyChoices(db, ananya.id, { ...choices, hideFromEmployer: false, employer: " " }, NOW)).ok).toBe(true);
    expect((await memberRow(db, ananya.id)).employer).toBeNull();
  });

  it("refuses to hide from colleagues without knowing the employer, since the tick could not work", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db);
    const choices = { hideFromCollege: false, hideFromEmployer: true, hideFromHomeState: true };

    expect(await setPrivacyChoices(db, ananya.id, choices, NOW)).toMatchObject({ ok: false, error: "employer_needed" });
    expect(await setPrivacyChoices(db, ananya.id, { ...choices, employer: "" }, NOW)).toMatchObject({
      error: "employer_needed",
    });
    expect((await memberRow(db, ananya.id)).hideFromHomeState).toBe(false);
  });

  it("says when the college choice cannot take effect because no college was imported", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db, { college: null });

    expect(
      await setPrivacyChoices(db, ananya.id, { hideFromCollege: true, hideFromEmployer: false, hideFromHomeState: false }, NOW),
    ).toEqual({ ok: true, collegeKnown: false });
  });

  it("refuses an employer name that is far too long, and someone who has not started joining", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db);
    const user = await makeAccount(db);
    const choices = { hideFromCollege: false, hideFromEmployer: false, hideFromHomeState: false };

    expect(
      await setPrivacyChoices(db, ananya.id, { ...choices, employer: "x".repeat(EMPLOYER_MAX_CHARS + 1) }, NOW),
    ).toMatchObject({ ok: false, error: "invalid" });
    expect(await setPrivacyChoices(db, user.id, choices, NOW)).toMatchObject({ ok: false, error: "no_membership" });
  });
});

describe("the declaration of being single", () => {
  it("is written to the consent ledger and dated on the profile", async () => {
    const db = await testDb();
    const joiner = await makeAsker(db, { status: "onboarding" });
    const later = addDays(NOW, 1);

    expect(await declareSingle(db, joiner.id, later)).toEqual({ ok: true, declaredAt: later });

    expect((await memberRow(db, joiner.id)).singleDeclaredAt?.getTime()).toBe(later.getTime());
    const ledger = await db.select().from(consents).where(eq(consents.userId, joiner.id));
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ item: "declare:single", granted: true });
    expect(ledger[0].at.getTime()).toBe(later.getTime());
  });

  it("refuses someone who has not started joining, and records nothing", async () => {
    const db = await testDb();
    const user = await makeAccount(db, "new@example.com", false);

    expect(await declareSingle(db, user.id, NOW)).toMatchObject({ ok: false, error: "no_membership" });
    expect(await db.select().from(consents).where(eq(consents.userId, user.id))).toEqual([]);
  });
});

describe("what finishing needs", () => {
  it("refuses someone who has not started joining", async () => {
    const db = await testDb();
    const user = await makeAccount(db);

    expect(await completeJoining(db, user.id, NOW)).toMatchObject({ ok: false, error: "no_membership" });
  });

  it("refuses an unverified member", async () => {
    const db = await testDb();
    const joiner = await readyToJoin(db, makeAsker, { verification: "none", verifiedAt: null });

    expect(await completeJoining(db, joiner.id, NOW)).toMatchObject({ ok: false, error: "not_verified" });
    expect((await memberRow(db, joiner.id)).status).toBe("onboarding");
  });

  it("refuses a member who has not signed the declaration", async () => {
    const db = await testDb();
    const joiner = await readyToJoin(db, makeAsker, { singleDeclaredAt: null });

    expect(await completeJoining(db, joiner.id, NOW)).toMatchObject({ ok: false, error: "declaration_needed" });
  });

  it.each(["aboutWeekend", "aboutSurprise", "aboutLookingFor"])("refuses a member whose %s line is empty", async (line) => {
    const db = await testDb();
    const joiner = await readyToJoin(db, makeAsker, { [line]: "" });

    expect(await completeJoining(db, joiner.id, NOW)).toMatchObject({ ok: false, error: "profile_incomplete" });
    expect((await memberRow(db, joiner.id)).status).toBe("onboarding");
  });

  it("refuses a member who has withdrawn a consent the profile depends on", async () => {
    const db = await testDb();
    const joiner = await readyToJoin(db, makeAsker);
    await withdrawConsent(db, joiner.id, "process:gender_and_seeking", NOW);

    expect(await completeJoining(db, joiner.id, NOW)).toMatchObject({ ok: false, error: "consent_needed" });
    expect((await memberRow(db, joiner.id)).status).toBe("onboarding");
  });

  it.each(["active", "paused", "suspended"] as const)(
    "cannot be repeated by a member who is %s, so it is no way out of a suspension",
    async (status) => {
      const db = await testDb();
      const member = await readyToJoin(db, makeAsker, { status });

      expect(await completeJoining(db, member.id, NOW)).toMatchObject({ ok: false, error: "already_joined" });
      expect((await memberRow(db, member.id)).status).toBe(status);
    },
  );
});

describe("the roles a new member is given", () => {
  it("makes her an asker only when her side is outnumbered four to one", async () => {
    const db = await testDb();
    await cityOf(db, 1, 8);
    const joiner = await readyToJoin(db, makeAsker); // the second woman: 2 to 8

    const result = await completeJoining(db, joiner.id, NOW);

    expect(result).toEqual({ ok: true, canAsk: true, canAnswer: false, admitted: false, cityOpen: true });
    expect(await memberRow(db, joiner.id)).toMatchObject({
      status: "active",
      canAsk: true,
      canAnswer: false,
      admittedAt: null,
    });
  });

  it("makes him an answerer only when his side outnumbers hers four to one", async () => {
    const db = await testDb();
    await cityOf(db, 2, 7);
    const joiner = await readyToJoin(db, makeAnswerer); // the eighth man: 8 to 2

    expect(await completeJoining(db, joiner.id, NOW)).toMatchObject({ ok: true, canAsk: false, canAnswer: true });
    expect(await memberRow(db, joiner.id)).toMatchObject({ status: "active", canAsk: false, canAnswer: true });
  });

  it("lets a new member do both when the two sides are inside the band", async () => {
    const db = await testDb();
    await cityOf(db, 5, 5);
    const man = await readyToJoin(db, makeAnswerer); // 6 men to 5 women
    const woman = await readyToJoin(db, makeAsker); // then 6 to 6

    expect(await completeJoining(db, man.id, NOW)).toMatchObject({ ok: true, canAsk: true, canAnswer: true });
    expect(await completeJoining(db, woman.id, NOW)).toMatchObject({ ok: true, canAsk: true, canAnswer: true });
  });

  it("lets someone outside the two-sided pool do both, whatever the numbers", async () => {
    const db = await testDb();
    await cityOf(db, 2, 8);
    const joiner = await readyToJoin(db, makeAsker, { seeking: "women" });

    expect(await completeJoining(db, joiner.id, NOW)).toMatchObject({ ok: true, canAsk: true, canAnswer: true });
  });

  it("counts only active members of the same city", async () => {
    const db = await testDb();
    await cityOf(db, 2, 4);
    // These would tip the city to four to one if they counted.
    for (let index = 0; index < 4; index += 1) await makeAnswerer(db, { status: "paused" });
    for (let index = 0; index < 4; index += 1) await makeAnswerer(db, { city: "pune" });
    const joiner = await readyToJoin(db, makeAnswerer); // 5 active men to 2 women, but only 7 people in all

    // Seven people are too few to call either side scarce, so he may do both.
    expect(await completeJoining(db, joiner.id, NOW)).toMatchObject({ ok: true, canAsk: true, canAnswer: true });
  });

  it("records that the member joined, at the given time, and says whether the city is open", async () => {
    const db = await testDb();
    const later = addDays(NOW, 2);
    const inBengaluru = await readyToJoin(db, makeAsker);
    const inPune = await readyToJoin(db, makeAsker, { city: "pune" });

    expect(await completeJoining(db, inBengaluru.id, later)).toMatchObject({ ok: true, cityOpen: true });
    expect(await completeJoining(db, inPune.id, later)).toMatchObject({ ok: true, cityOpen: false });

    const joined = await db.select().from(events).where(eq(events.type, "joined"));
    expect(joined.map((event) => event.userId).sort()).toEqual([inBengaluru.id, inPune.id].sort());
    expect(joined.every((event) => event.at.getTime() === later.getTime())).toBe(true);
  });
});

describe("a place for a new answerer", () => {
  it("admits him at once when the city has room", async () => {
    const db = await testDb();
    const [ananya] = await cityOf(db, 2, 7);
    await makeQuestion(db, ananya.id); // room for eight answers; seven men have places
    const joiner = await readyToJoin(db, makeAnswerer);
    const later = addDays(NOW, 1);

    expect(await completeJoining(db, joiner.id, later)).toMatchObject({ ok: true, canAnswer: true, admitted: true });
    expect((await memberRow(db, joiner.id)).admittedAt?.getTime()).toBe(later.getTime());
  });

  it("leaves him waiting when nothing has been asked this week", async () => {
    const db = await testDb();
    await cityOf(db, 2, 7);
    const joiner = await readyToJoin(db, makeAnswerer);

    expect(await completeJoining(db, joiner.id, NOW)).toMatchObject({ ok: true, canAnswer: true, admitted: false });
    expect(await memberRow(db, joiner.id)).toMatchObject({ status: "active", admittedAt: null });
  });

  it("leaves him waiting when every place is taken", async () => {
    const db = await testDb();
    const [ananya] = await cityOf(db, 2, 8);
    await makeQuestion(db, ananya.id); // room for eight; eight men already have places
    const joiner = await readyToJoin(db, makeAnswerer);

    expect(await completeJoining(db, joiner.id, NOW)).toMatchObject({ ok: true, canAnswer: true, admitted: false });
    expect((await memberRow(db, joiner.id)).admittedAt).toBeNull();
  });

  it("gives the one free place to whoever has waited longest, not to the newest arrival", async () => {
    const db = await testDb();
    const [ananya] = await cityOf(db, 2, 6);
    const waiting = await makeAnswerer(db, { admittedAt: null, createdAt: addDays(NOW, -5) });
    await makeQuestion(db, ananya.id); // room for eight; six have places, so two are free
    const earlier = await readyToJoin(db, makeAnswerer, { createdAt: addDays(NOW, -2) });
    const newest = await readyToJoin(db, makeAnswerer, { createdAt: addDays(NOW, -1) });

    expect(await completeJoining(db, earlier.id, NOW)).toMatchObject({ ok: true, admitted: true });
    expect((await memberRow(db, waiting.id)).admittedAt).not.toBeNull();
    expect(await completeJoining(db, newest.id, NOW)).toMatchObject({ ok: true, admitted: false });
  });
});

describe("roles follow the numbers when the numbers change", () => {
  it("moves a balanced city to askers and answerers once one side is far larger, and back again", async () => {
    const db = await testDb();
    const both = { canAsk: true, canAnswer: true };
    const woman = await makeAsker(db, both);
    const otherWoman = await makeAsker(db, both);
    const man = await makeAnswerer(db, both);
    for (let index = 0; index < 2; index += 1) await makeAnswerer(db, both);

    // Three men to two women, and only five people: nothing to change.
    expect(await rebalanceRoles(db, "bengaluru", NOW)).toBe(0);

    // Five more men arrive: eight to two.
    for (let index = 0; index < 5; index += 1) await makeAnswerer(db, both);
    expect(await rebalanceRoles(db, "bengaluru", NOW)).toBe(10);
    expect(await memberRow(db, woman.id)).toMatchObject({ canAsk: true, canAnswer: false });
    expect(await memberRow(db, man.id)).toMatchObject({ canAsk: false, canAnswer: true });
    expect(await rebalanceRoles(db, "bengaluru", NOW)).toBe(0);

    // Four more women arrive: eight to six, inside the band, so everyone may do both.
    for (let index = 0; index < 4; index += 1) await makeAsker(db, both);
    expect(await rebalanceRoles(db, "bengaluru", NOW)).toBe(10);
    expect(await memberRow(db, otherWoman.id)).toMatchObject(both);
    expect(await memberRow(db, man.id)).toMatchObject(both);
  });

  it("touches only active members of the city it is asked about", async () => {
    const db = await testDb();
    await cityOf(db, 2, 8);
    const wrong = { canAsk: true, canAnswer: true };
    const paused = await makeAnswerer(db, { ...wrong, status: "paused" });
    const elsewhere = await makeAnswerer(db, { ...wrong, city: "pune" });
    const here = await makeAnswerer(db, wrong);

    expect(await rebalanceRoles(db, "bengaluru", NOW)).toBe(1);
    expect(await memberRow(db, here.id)).toMatchObject({ canAsk: false, canAnswer: true });
    expect(await memberRow(db, paused.id)).toMatchObject(wrong);
    expect(await memberRow(db, elsewhere.id)).toMatchObject(wrong);
  });

  it("finds a place for someone who has just become an answerer, if the city has room", async () => {
    const db = await testDb();
    const [ananya] = await cityOf(db, 2, 7);
    await makeQuestion(db, ananya.id);
    // Marked as an asker by mistake of the numbers: with eight men to two women he should answer.
    const man = await makeAnswerer(db, { canAsk: true, canAnswer: false, admittedAt: null });
    const later = addDays(NOW, 1);

    expect(await rebalanceRoles(db, "bengaluru", later)).toBe(1);
    const row = await memberRow(db, man.id);
    expect(row).toMatchObject({ canAsk: false, canAnswer: true });
    expect(row.admittedAt?.getTime()).toBe(later.getTime());
  });
});

describe("a member's own profile", () => {
  it("is null for someone who has not started joining", async () => {
    const db = await testDb();
    const user = await makeAccount(db);

    expect(await getOwnProfile(db, user.id, NOW)).toBeNull();
  });

  it("holds everything of their own, with their age and the names of their city and intent", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db, {
      name: "Ananya",
      email: "ananya@example.com",
      employer: "Infosys",
      college: "RV College of Engineering",
      intent: "marriage_soon",
      city: "delhi_ncr",
      ...LINES,
    });

    const profile = await getOwnProfile(db, ananya.id, NOW);

    expect(profile).toMatchObject({
      userId: ananya.id,
      email: "ananya@example.com",
      firstName: "Ananya",
      memberCode: ananya.memberCode,
      employer: "Infosys",
      college: "RV College of Engineering",
      birthYear: 2001,
      age: 25,
      city: "delhi_ncr",
      cityName: "Delhi NCR",
      intent: "marriage_soon",
      intentLabel: "Marriage in the next couple of years",
      aboutWeekend: LINES.aboutWeekend,
      status: "active",
      canAsk: true,
      canAnswer: false,
      verification: "elitmus",
      isDemo: false,
    });
    expect(profile?.joinedAt.getTime()).toBe(NOW.getTime());
    // The age moves with the clock it is given.
    expect((await getOwnProfile(db, ananya.id, addDays(NOW, 366)))?.age).toBe(26);
  });

  it("never carries the password hash", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db);

    expect(JSON.stringify(await getOwnProfile(db, ananya.id, NOW))).not.toContain("not-a-real-hash");
  });
});

describe("pausing and resuming", () => {
  it("pauses a live profile and makes it live again", async () => {
    const db = await testDb();
    const member = await readyToJoin(db, makeAsker, { status: "active" });

    expect(await pauseMembership(db, member.id, NOW)).toEqual({ ok: true });
    expect((await memberRow(db, member.id)).status).toBe("paused");

    expect(await resumeMembership(db, member.id, addDays(NOW, 1))).toEqual({ ok: true });
    expect((await memberRow(db, member.id)).status).toBe("active");
  });

  it("dates the pause, so an introduction she made in that time costs its answerer no lockout", async () => {
    const db = await testDb();
    const member = await readyToJoin(db, makeAsker, { status: "active" });

    await pauseMembership(db, member.id, NOW);
    expect((await memberRow(db, member.id)).lastOutOfViewAt).toEqual(NOW);
  });

  it("writes the pause only over an active status, so a suspension landing in between is never turned into a pause", async () => {
    const db = await testDb();
    const member = await readyToJoin(db, makeAsker, { status: "active" });
    const sent: string[] = [];
    const watched = drizzle((db as unknown as { $client: PGlite }).$client, {
      schema,
      logger: { logQuery: (query) => sent.push(query) },
    }) as unknown as Db;

    await pauseMembership(watched, member.id, NOW);

    const writes = sent.filter((query) => /^update "members" set "status"/i.test(query));
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('where ("members"."user_id" = $3 and "members"."status" = $4)');
  });

  it.each(["onboarding", "paused", "suspended"] as const)("cannot pause a member who is %s", async (status) => {
    const db = await testDb();
    const member = await readyToJoin(db, makeAsker, { status });

    expect(await pauseMembership(db, member.id, NOW)).toMatchObject({ ok: false, error: "not_active" });
    expect((await memberRow(db, member.id)).status).toBe(status);
  });

  it.each(["onboarding", "active", "suspended"] as const)(
    "cannot resume a member who is %s: only a pause can be lifted this way",
    async (status) => {
      const db = await testDb();
      const member = await readyToJoin(db, makeAsker, { status });

      expect(await resumeMembership(db, member.id, NOW)).toMatchObject({ ok: false, error: "not_paused" });
      expect((await memberRow(db, member.id)).status).toBe(status);
    },
  );

  it("will not resume while a required consent stays withdrawn, and will once it is given again", async () => {
    const db = await testDb();
    const member = await readyToJoin(db, makeAsker, { status: "active" });
    expect(await withdrawConsent(db, member.id, "declare:single", NOW)).toEqual({ paused: true });

    expect(await resumeMembership(db, member.id, NOW)).toMatchObject({ ok: false, error: "consent_needed" });
    expect((await memberRow(db, member.id)).status).toBe("paused");

    await declareSingle(db, member.id, addDays(NOW, 1));
    expect(await resumeMembership(db, member.id, addDays(NOW, 1))).toEqual({ ok: true });
  });

  it("asks an eLitmus-verified member for the import consents too, but not an invited one", async () => {
    const db = await testDb();
    const invited = await readyToJoin(db, makeAsker, { status: "paused", verification: "invited" });
    const verified = await readyToJoin(db, makeAsker, { status: "paused", verification: "elitmus" });

    expect(await resumeMembership(db, invited.id, NOW)).toEqual({ ok: true });
    expect(await resumeMembership(db, verified.id, NOW)).toMatchObject({ ok: false, error: "consent_needed" });

    for (const item of ["import:name", "import:degree", "import:grad_year"] as const) {
      await recordConsent(db, verified.id, item, true, NOW);
    }
    expect(await resumeMembership(db, verified.id, NOW)).toEqual({ ok: true });
  });

  it("refuses someone who has not started joining", async () => {
    const db = await testDb();
    const user = await makeAccount(db);

    expect(await pauseMembership(db, user.id, NOW)).toMatchObject({ ok: false, error: "no_membership" });
    expect(await resumeMembership(db, user.id, NOW)).toMatchObject({ ok: false, error: "no_membership" });
  });
});
