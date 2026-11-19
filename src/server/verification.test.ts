import { asc, eq } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";

import type { Db } from "@/db";
import { consents, elitmusDirectory, events, members, users } from "@/db/schema";
import { addDays } from "@/lib/time";

import { NOW, makeAnswerer, makeAsker } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { demoCodeFor, importFromElitmus, lookUpCandidate, verifyAsInvited } from "./verification";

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

const CANDIDATE_ID = "1234567";
const EMAIL = "ananya.rao@example.com";
const ALL_FIELDS = ["import:name", "import:degree", "import:grad_year", "import:college"];
const WITHOUT_COLLEGE = ["import:name", "import:degree", "import:grad_year"];

/** One record in the stand-in for eLitmus's candidate records. */
async function seedRecord(db: Db, input: Partial<typeof elitmusDirectory.$inferInsert> = {}) {
  await db.insert(elitmusDirectory).values({
    candidateId: CANDIDATE_ID,
    email: EMAIL,
    fullName: "Ananya Rao Kulkarni",
    college: "RV College of Engineering",
    degree: "B.E. Computer Science",
    gradYear: 2023,
    ...input,
  });
}

/** Someone part-way through joining, not yet verified. */
function makeJoiner(db: Db, name = "Unverified") {
  return makeAsker(db, { name, status: "onboarding", verification: "none", verifiedAt: null, canAsk: false });
}

function request(input: Partial<Parameters<typeof importFromElitmus>[2]> = {}) {
  return { candidateId: CANDIDATE_ID, email: EMAIL, code: demoCodeFor(CANDIDATE_ID), items: ALL_FIELDS, ...input };
}

async function memberRow(db: Db, userId: string) {
  const [row] = await db.select().from(members).where(eq(members.userId, userId));
  return row;
}

async function recordRow(db: Db, candidateId = CANDIDATE_ID) {
  const [row] = await db.select().from(elitmusDirectory).where(eq(elitmusDirectory.candidateId, candidateId));
  return row;
}

function ledgerOf(db: Db, userId: string) {
  return db.select().from(consents).where(eq(consents.userId, userId)).orderBy(asc(consents.id));
}

describe("looking up an eLitmus record", () => {
  it("finds the record when the candidate id and its registered email are both given", async () => {
    const db = await testDb();
    await seedRecord(db);

    expect(await lookUpCandidate(db, CANDIDATE_ID, EMAIL)).toEqual({
      ok: true,
      candidateId: CANDIDATE_ID,
      fields: {
        fullName: "Ananya Rao Kulkarni",
        degree: "B.E. Computer Science",
        college: "RV College of Engineering",
        gradYear: 2023,
      },
    });
  });

  it("matches the email whatever its capitals or the spaces around it", async () => {
    const db = await testDb();
    await seedRecord(db, { email: "Ananya.Rao@Example.com" });

    expect((await lookUpCandidate(db, ` ${CANDIDATE_ID} `, "  ANANYA.RAO@example.COM ")).ok).toBe(true);
  });

  it.each(["123456", "12345678", "12345a7", "", "12 3456"])(
    "refuses %j as a candidate id: it must be exactly seven digits",
    async (candidateId) => {
      const db = await testDb();
      await seedRecord(db);

      expect(await lookUpCandidate(db, candidateId, EMAIL)).toMatchObject({ ok: false, error: "bad_format" });
    },
  );

  it("gives one identical answer for an id that does not exist and for an id with the wrong email", async () => {
    const db = await testDb();
    await seedRecord(db);

    const noSuchId = await lookUpCandidate(db, "7654321", EMAIL);
    const wrongEmail = await lookUpCandidate(db, CANDIDATE_ID, "someone.else@example.com");

    expect(noSuchId).toMatchObject({ ok: false, error: "not_found" });
    // Nothing at all differs, so the form cannot be used to discover which ids exist.
    expect(wrongEmail).toEqual(noSuchId);
  });

  it("says so when the record has already verified an account", async () => {
    const db = await testDb();
    const owner = await makeAsker(db);
    await seedRecord(db, { claimedBy: owner.id });

    expect(await lookUpCandidate(db, CANDIDATE_ID, EMAIL)).toMatchObject({ ok: false, error: "already_claimed" });
  });

  it("hides even that from someone who does not know the record's email", async () => {
    const db = await testDb();
    const owner = await makeAsker(db);
    await seedRecord(db, { claimedBy: owner.id });

    expect(await lookUpCandidate(db, CANDIDATE_ID, "guess@example.com")).toMatchObject({ error: "not_found" });
  });
});

describe("the one-time code shown in the demo", () => {
  it("is six digits and always the same for the same candidate id", () => {
    expect(demoCodeFor(CANDIDATE_ID)).toMatch(/^\d{6}$/);
    expect(demoCodeFor(CANDIDATE_ID)).toBe(demoCodeFor(CANDIDATE_ID));
    expect(demoCodeFor("0000001")).toMatch(/^\d{6}$/);
  });

  it("differs from one candidate id to the next", () => {
    const codes = new Set(["1234567", "1234568", "7654321", "1000000"].map(demoCodeFor));
    expect(codes.size).toBe(4);
  });
});

describe("importing from eLitmus", () => {
  it("copies the ticked fields, keeps only the first name, and marks the member verified", async () => {
    const db = await testDb();
    await seedRecord(db);
    const joiner = await makeJoiner(db);
    const later = addDays(NOW, 2);

    const result = await importFromElitmus(db, joiner.id, request(), later);

    expect(result).toEqual({
      ok: true,
      imported: {
        firstName: "Ananya",
        degree: "B.E. Computer Science",
        gradYear: 2023,
        college: "RV College of Engineering",
      },
    });
    const member = await memberRow(db, joiner.id);
    expect(member).toMatchObject({
      degree: "B.E. Computer Science",
      gradYear: 2023,
      college: "RV College of Engineering",
      verification: "elitmus",
      status: "onboarding",
    });
    expect(member.verifiedAt?.getTime()).toBe(later.getTime());

    const [user] = await db.select().from(users).where(eq(users.id, joiner.id));
    expect(user.displayName).toBe("Ananya");
    expect((await recordRow(db)).claimedBy).toBe(joiner.id);

    const [event] = await db.select().from(events).where(eq(events.type, "verified"));
    expect(event).toMatchObject({ userId: joiner.id, meta: { method: "elitmus" } });
    expect(event.at.getTime()).toBe(later.getTime());
  });

  it("does not import the college when its box is left unticked, and records the refusal", async () => {
    const db = await testDb();
    await seedRecord(db);
    const joiner = await makeJoiner(db);

    const result = await importFromElitmus(db, joiner.id, request({ items: WITHOUT_COLLEGE }), NOW);

    expect(result).toMatchObject({ ok: true, imported: { college: null } });
    expect((await memberRow(db, joiner.id)).college).toBeNull();

    const ledger = await ledgerOf(db, joiner.id);
    expect(ledger.map((row) => [row.item, row.granted])).toEqual([
      ["import:name", true],
      ["import:degree", true],
      ["import:grad_year", true],
      ["import:college", false],
    ]);
    expect(ledger.every((row) => row.at.getTime() === NOW.getTime())).toBe(true);
  });

  it("writes one consent row per field, each a yes, when every box is ticked", async () => {
    const db = await testDb();
    await seedRecord(db);
    const joiner = await makeJoiner(db);

    await importFromElitmus(db, joiner.id, request(), NOW);

    const ledger = await ledgerOf(db, joiner.id);
    expect(ledger.map((row) => row.item)).toEqual(ALL_FIELDS);
    expect(ledger.every((row) => row.granted)).toBe(true);
  });

  it("ignores ticks for anything that is not an import field", async () => {
    const db = await testDb();
    await seedRecord(db);
    const joiner = await makeJoiner(db);

    await importFromElitmus(db, joiner.id, request({ items: [...ALL_FIELDS, "email:product_news", "import:score"] }), NOW);

    expect((await ledgerOf(db, joiner.id)).map((row) => row.item)).toEqual(ALL_FIELDS);
  });

  it("refuses someone who has not started joining", async () => {
    const db = await testDb();
    await seedRecord(db);
    const [account] = await db
      .insert(users)
      .values({ email: "new@example.com", passwordHash: "not-a-real-hash", displayName: "New", createdAt: NOW })
      .returning();

    expect(await importFromElitmus(db, account.id, request(), NOW)).toMatchObject({ ok: false, error: "no_membership" });
  });

  it.each(["active", "paused", "suspended"] as const)(
    "refuses a member who is %s: importing is a step of joining only",
    async (status) => {
      const db = await testDb();
      await seedRecord(db);
      const member = await makeAsker(db, { status, verification: "none" });

      expect(await importFromElitmus(db, member.id, request(), NOW)).toMatchObject({ error: "no_membership" });
      expect((await recordRow(db)).claimedBy).toBeNull();
    },
  );

  it("refuses a second verification of the same account", async () => {
    const db = await testDb();
    await seedRecord(db);
    await seedRecord(db, { candidateId: "7654321", email: "second@example.com" });
    const joiner = await makeJoiner(db);
    await importFromElitmus(db, joiner.id, request(), NOW);

    const again = await importFromElitmus(
      db,
      joiner.id,
      request({ candidateId: "7654321", email: "second@example.com", code: demoCodeFor("7654321") }),
      NOW,
    );

    expect(again).toMatchObject({ ok: false, error: "already_verified" });
    expect((await recordRow(db, "7654321")).claimedBy).toBeNull();
  });

  it("repeats the checks on the candidate id and email, with the same single message for both mismatches", async () => {
    const db = await testDb();
    await seedRecord(db);
    const joiner = await makeJoiner(db);

    expect(await importFromElitmus(db, joiner.id, request({ candidateId: "12345" }), NOW)).toMatchObject({
      error: "bad_format",
    });
    const noSuchId = await importFromElitmus(db, joiner.id, request({ candidateId: "7654321" }), NOW);
    const wrongEmail = await importFromElitmus(db, joiner.id, request({ email: "guess@example.com" }), NOW);
    expect(noSuchId).toMatchObject({ ok: false, error: "not_found" });
    expect(wrongEmail).toEqual(noSuchId);
  });

  it("refuses a record that someone else has already used", async () => {
    const db = await testDb();
    await seedRecord(db);
    const first = await makeJoiner(db, "First");
    const second = await makeJoiner(db, "Second");
    expect((await importFromElitmus(db, first.id, request(), NOW)).ok).toBe(true);

    expect(await importFromElitmus(db, second.id, request(), NOW)).toMatchObject({ ok: false, error: "already_claimed" });
    expect((await recordRow(db)).claimedBy).toBe(first.id);
    expect((await memberRow(db, second.id)).verification).toBe("none");
  });

  it("refuses a wrong code and writes nothing at all", async () => {
    const db = await testDb();
    await seedRecord(db);
    const joiner = await makeJoiner(db);
    const wrong = demoCodeFor(CANDIDATE_ID) === "000000" ? "000001" : "000000";

    expect(await importFromElitmus(db, joiner.id, request({ code: wrong }), NOW)).toMatchObject({
      ok: false,
      error: "wrong_code",
    });
    expect((await recordRow(db)).claimedBy).toBeNull();
    expect(await ledgerOf(db, joiner.id)).toEqual([]);
    expect(await memberRow(db, joiner.id)).toMatchObject({ verification: "none", degree: null });
  });

  it.each(["import:name", "import:degree", "import:grad_year"])(
    "refuses when %s is left unticked: the tick needs all three",
    async (missing) => {
      const db = await testDb();
      await seedRecord(db);
      const joiner = await makeJoiner(db);
      const items = ALL_FIELDS.filter((item) => item !== missing);

      expect(await importFromElitmus(db, joiner.id, request({ items }), NOW)).toMatchObject({
        ok: false,
        error: "missing_required",
      });
      expect((await recordRow(db)).claimedBy).toBeNull();
      expect(await ledgerOf(db, joiner.id)).toEqual([]);
    },
  );
});

describe("verifying an invited member", () => {
  it("marks them as checked by invitation, at the given time", async () => {
    const db = await testDb();
    const joiner = await makeJoiner(db);
    const later = addDays(NOW, 1);

    expect(await verifyAsInvited(db, joiner.id, later)).toEqual({ ok: true, verification: "invited" });

    const member = await memberRow(db, joiner.id);
    expect(member.verification).toBe("invited");
    expect(member.verifiedAt?.getTime()).toBe(later.getTime());
    // Nothing was imported, so nothing was asked and nothing is in the ledger.
    expect(await ledgerOf(db, joiner.id)).toEqual([]);
  });

  it("refuses someone who has not started joining", async () => {
    const db = await testDb();
    const [account] = await db
      .insert(users)
      .values({ email: "new@example.com", passwordHash: "not-a-real-hash", displayName: "New", createdAt: NOW })
      .returning();

    expect(await verifyAsInvited(db, account.id, NOW)).toMatchObject({ ok: false, error: "no_membership" });
  });

  it("does not replace a verification the member already has", async () => {
    const db = await testDb();
    const rohit = await makeAnswerer(db, { verification: "elitmus" });

    expect(await verifyAsInvited(db, rohit.id, addDays(NOW, 5))).toMatchObject({ ok: false, error: "already_verified" });
    const member = await memberRow(db, rohit.id);
    expect(member.verification).toBe("elitmus");
    expect(member.verifiedAt?.getTime()).toBe(NOW.getTime());
  });
});
