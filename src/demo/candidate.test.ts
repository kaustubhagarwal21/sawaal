import { randomInt } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi, type Mock } from "vitest";

import type { Db } from "@/db";
import { elitmusDirectory, users } from "@/db/schema";
import { demoCodeFor, importFromElitmus, lookUpCandidate } from "@/server/verification";

import { NOW, makeAnswerer, makeAsker } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { issueDemoCandidate } from "./candidate";

// Demo mode is read once, when the settings file loads. To test the refusal
// outside demo mode, this file reads it through a switch it can turn off.
const demo = vi.hoisted(() => ({ on: true }));
vi.mock("@/config/demo", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/config/demo")>();
  return {
    ...real,
    get DEMO_MODE() {
      return demo.on;
    },
  };
});

// Candidate ids are random, so the only way to test a clash is to decide,
// for one test, what the random numbers will be. Everywhere else this
// wrapper passes straight through to the real function.
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:crypto")>();
  return { ...real, randomInt: vi.fn(real.randomInt) };
});

const NEEDED_FOR_THE_TICK = ["import:name", "import:degree", "import:grad_year"];

/** Someone part-way through joining who has not yet shown who they are. Born in 2001. */
function makeJoiner(db: Db, name = "Ananya") {
  return makeAsker(db, { name, status: "onboarding", verification: "none", verifiedAt: null, canAsk: false });
}

function directory(db: Db) {
  return db.select().from(elitmusDirectory);
}

describe("a demo eLitmus record", () => {
  it("is made for the account: a new seven-digit id, its own email, its first name with a surname", async () => {
    const db = await createTestDb();
    const joiner = await makeJoiner(db);

    const issued = await issueDemoCandidate(db, joiner.id, NOW);

    expect(issued).toMatchObject({ ok: true, email: joiner.email });
    if (!issued.ok) return;
    expect(issued.candidateId).toMatch(/^[1-9]\d{6}$/);

    const rows = await directory(db);
    expect(rows).toHaveLength(1);
    const [record] = rows;
    expect(record).toMatchObject({ candidateId: issued.candidateId, email: joiner.email, claimedBy: null });
    expect(record.fullName).toMatch(/^Ananya [A-Z][a-z]+$/);
    expect(record.college.length).toBeGreaterThan(0);
    expect(record.degree.length).toBeGreaterThan(0);
  });

  it("dates the graduation from the year of birth, and never later than this year", async () => {
    const db = await createTestDb();
    const twentyFive = await makeJoiner(db, "Ananya");
    const justEighteen = await makeAsker(db, {
      name: "Simran",
      birthYear: 2007,
      status: "onboarding",
      verification: "none",
      verifiedAt: null,
    });

    await issueDemoCandidate(db, twentyFive.id, NOW);
    await issueDemoCandidate(db, justEighteen.id, NOW);

    const rows = await directory(db);
    expect(rows.find((row) => row.email === twentyFive.email)?.gradYear).toBe(2023);
    expect(rows.find((row) => row.email === justEighteen.email)?.gradYear).toBe(NOW.getUTCFullYear());
  });

  it("is given back again, not made twice, while it has not been used", async () => {
    const db = await createTestDb();
    const joiner = await makeJoiner(db);

    const first = await issueDemoCandidate(db, joiner.id, NOW);
    const second = await issueDemoCandidate(db, joiner.id, NOW);

    expect(second).toEqual(first);
    expect(await directory(db)).toHaveLength(1);
  });

  it("verifies the account through the ordinary eLitmus path, with the code shown on the screen", async () => {
    const db = await createTestDb();
    const joiner = await makeJoiner(db, "Ananya");
    const issued = await issueDemoCandidate(db, joiner.id, NOW);
    if (!issued.ok) throw new Error("a joiner in demo mode should get a record");

    expect((await lookUpCandidate(db, issued.candidateId, issued.email)).ok).toBe(true);
    const imported = await importFromElitmus(
      db,
      joiner.id,
      {
        candidateId: issued.candidateId,
        email: issued.email,
        code: demoCodeFor(issued.candidateId),
        items: NEEDED_FOR_THE_TICK,
      },
      NOW,
    );

    expect(imported).toMatchObject({ ok: true, imported: { firstName: "Ananya", gradYear: 2023, college: null } });
    const [user] = await db.select().from(users).where(eq(users.id, joiner.id));
    expect(user.displayName).toBe("Ananya");
    // Once used, the account is verified and has no need of another.
    expect(await issueDemoCandidate(db, joiner.id, NOW)).toMatchObject({ ok: false, error: "already_verified" });
  });

  it("is made afresh when the only record with that email was used by a different account", async () => {
    const db = await createTestDb();
    const joiner = await makeJoiner(db);
    const other = await makeAnswerer(db);
    await db.insert(elitmusDirectory).values({
      candidateId: "3333333",
      email: joiner.email,
      fullName: "Someone Else",
      college: "A college",
      degree: "A degree",
      gradYear: 2020,
      claimedBy: other.id,
    });

    const issued = await issueDemoCandidate(db, joiner.id, NOW);

    expect(issued).toMatchObject({ ok: true, email: joiner.email });
    expect(issued.ok && issued.candidateId).not.toBe("3333333");
    expect(await directory(db)).toHaveLength(2);
  });

  it("never gives out an id that is already in the directory", async () => {
    const db = await createTestDb();
    const joiner = await makeJoiner(db);
    await db.insert(elitmusDirectory).values({
      candidateId: "4127365",
      email: "someone@example.com",
      fullName: "Someone Else",
      college: "A college",
      degree: "A degree",
      gradYear: 2020,
    });
    // The first id drawn is the one already taken; the second is free.
    (randomInt as unknown as Mock).mockReturnValueOnce(4127365).mockReturnValueOnce(5550123);

    const issued = await issueDemoCandidate(db, joiner.id, NOW);

    expect(issued).toEqual({ ok: true, candidateId: "5550123", email: joiner.email });
    const [taken] = await db.select().from(elitmusDirectory).where(eq(elitmusDirectory.candidateId, "4127365"));
    expect(taken).toMatchObject({ email: "someone@example.com", fullName: "Someone Else" });
  });
});

describe("who can have a demo record", () => {
  it("is nobody when the deployment is not in demo mode", async () => {
    const db = await createTestDb();
    const joiner = await makeJoiner(db);
    demo.on = false;
    onTestFinished(() => {
      demo.on = true;
    });

    expect(await issueDemoCandidate(db, joiner.id, NOW)).toMatchObject({ ok: false, error: "demo_only" });
    expect(await directory(db)).toEqual([]);
  });

  it("is not someone who has an account but has not started joining", async () => {
    const db = await createTestDb();
    const [account] = await db
      .insert(users)
      .values({ email: "new@example.com", passwordHash: "not-a-real-hash", displayName: "New", createdAt: NOW })
      .returning();

    expect(await issueDemoCandidate(db, account.id, NOW)).toMatchObject({ ok: false, error: "not_joining" });
    expect(await directory(db)).toEqual([]);
  });

  it.each([
    ["part-way through joining", "onboarding"],
    ["already a member", "active"],
  ] as const)("is not someone verified and %s", async (_situation, status) => {
    const db = await createTestDb();
    const verified = await makeAsker(db, { status, verification: "invited" });

    expect(await issueDemoCandidate(db, verified.id, NOW)).toMatchObject({ ok: false, error: "already_verified" });
    expect(await directory(db)).toEqual([]);
  });
});
