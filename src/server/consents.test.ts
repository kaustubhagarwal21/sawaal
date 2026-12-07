import { asc, eq } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";

import type { Db } from "@/db";
import { consents, events, members, users } from "@/db/schema";
import { addDays } from "@/lib/time";

import { NOW, makeAnswerer, makeAsker } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import {
  CONSENT_ITEMS,
  NOTICE_VERSION,
  consentCounts,
  currentConsents,
  hasConsent,
  isConsentItem,
  missingRequiredConsents,
  recordConsent,
  requiredItemsFor,
  withdrawConsent,
} from "./consents";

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

/** Someone with an account who has not started joining: consent is asked for before a profile exists. */
async function makeAccount(db: Db, email: string) {
  const [user] = await db
    .insert(users)
    .values({ email, passwordHash: "not-a-real-hash", displayName: "New", createdAt: NOW })
    .returning();
  return user;
}

function ledgerOf(db: Db, userId: string) {
  return db.select().from(consents).where(eq(consents.userId, userId)).orderBy(asc(consents.id));
}

async function statusOf(db: Db, userId: string) {
  const [row] = await db.select({ status: members.status }).from(members).where(eq(members.userId, userId));
  return row.status;
}

describe("the catalogue of consents", () => {
  it("asks for each thing separately, and marks which a live profile depends on", () => {
    const required = Object.fromEntries(CONSENT_ITEMS.map((item) => [item.id, item.required]));
    expect(required).toEqual({
      "process:gender_and_seeking": true,
      "import:name": true,
      "import:degree": true,
      "import:grad_year": true,
      "import:college": false,
      "declare:single": true,
      "email:product_news": false,
    });
  });

  it("gives every item a label and an explanation to show beside the tick box", () => {
    for (const item of CONSENT_ITEMS) {
      expect(item.label.length).toBeGreaterThan(10);
      expect(item.explanation.length).toBeGreaterThan(20);
    }
  });

  it("recognises its own items and nothing else", () => {
    expect(isConsentItem("import:college")).toBe(true);
    expect(isConsentItem("import:score")).toBe(false);
  });

  it("asks only eLitmus-verified members to keep the import consents", () => {
    expect(requiredItemsFor("elitmus")).toEqual([
      "process:gender_and_seeking",
      "import:name",
      "import:degree",
      "import:grad_year",
      "declare:single",
    ]);
    expect(requiredItemsFor("invited")).toEqual(["process:gender_and_seeking", "declare:single"]);
  });
});

describe("the consent ledger is append-only", () => {
  it("keeps every earlier answer, unchanged, when the member changes their mind", async () => {
    const db = await testDb();
    const user = await makeAccount(db, "new@example.com");

    await recordConsent(db, user.id, "email:product_news", true, NOW);
    const [first] = await ledgerOf(db, user.id);

    await withdrawConsent(db, user.id, "email:product_news", addDays(NOW, 1));
    await recordConsent(db, user.id, "email:product_news", true, addDays(NOW, 2));

    const ledger = await ledgerOf(db, user.id);
    expect(ledger.map((row) => row.granted)).toEqual([true, false, true]);
    expect(ledger.map((row) => row.at.getTime())).toEqual([
      NOW.getTime(),
      addDays(NOW, 1).getTime(),
      addDays(NOW, 2).getTime(),
    ]);
    // The first row is exactly as it was written.
    expect(ledger[0]).toEqual(first);
  });

  it("stamps each row with the given time and the version of the notice that was shown", async () => {
    const db = await testDb();
    const user = await makeAccount(db, "new@example.com");
    const then = addDays(NOW, 40);

    await recordConsent(db, user.id, "process:gender_and_seeking", true, then);

    const [row] = await ledgerOf(db, user.id);
    expect(row.at.getTime()).toBe(then.getTime());
    expect(row.noticeVersion).toBe(NOTICE_VERSION);
    expect(NOTICE_VERSION).toBe("2026-11");
  });
});

describe("a member's current consents", () => {
  it("lists every item as not granted, with no date, for someone never asked", async () => {
    const db = await testDb();
    const user = await makeAccount(db, "new@example.com");

    const list = await currentConsents(db, user.id);
    expect(list.map((row) => row.item)).toEqual(CONSENT_ITEMS.map((item) => item.id));
    expect(list.every((row) => row.granted === false && row.at === null)).toBe(true);
    expect(list[0]).toMatchObject({ label: CONSENT_ITEMS[0].label, explanation: CONSENT_ITEMS[0].explanation });
  });

  it("shows the latest answer to each item and when it was given", async () => {
    const db = await testDb();
    const user = await makeAccount(db, "new@example.com");
    await recordConsent(db, user.id, "import:college", true, NOW);
    await recordConsent(db, user.id, "import:college", false, addDays(NOW, 3));
    await recordConsent(db, user.id, "declare:single", true, addDays(NOW, 1));

    const list = await currentConsents(db, user.id);
    const college = list.find((row) => row.item === "import:college");
    const single = list.find((row) => row.item === "declare:single");
    expect(college).toMatchObject({ granted: false, required: false });
    expect(college?.at?.getTime()).toBe(addDays(NOW, 3).getTime());
    expect(single).toMatchObject({ granted: true, required: true });

    expect(await hasConsent(db, user.id, "import:college")).toBe(false);
    expect(await hasConsent(db, user.id, "declare:single")).toBe(true);
    expect(await hasConsent(db, user.id, "email:product_news")).toBe(false);
  });

  it("goes by the order answers were given, even when two carry the same time", async () => {
    const db = await testDb();
    const user = await makeAccount(db, "new@example.com");
    await recordConsent(db, user.id, "email:product_news", true, NOW);
    await recordConsent(db, user.id, "email:product_news", false, NOW);

    expect(await hasConsent(db, user.id, "email:product_news")).toBe(false);
    expect((await currentConsents(db, user.id)).find((row) => row.item === "email:product_news")?.granted).toBe(false);
  });

  it("never mixes up two members' answers", async () => {
    const db = await testDb();
    const one = await makeAccount(db, "one@example.com");
    const other = await makeAccount(db, "other@example.com");
    await recordConsent(db, one.id, "email:product_news", true, NOW);

    expect(await hasConsent(db, other.id, "email:product_news")).toBe(false);
  });

  it("names the required consents a member has not currently given", async () => {
    const db = await testDb();
    const user = await makeAccount(db, "new@example.com");
    await recordConsent(db, user.id, "process:gender_and_seeking", true, NOW);

    expect(await missingRequiredConsents(db, user.id, "invited")).toEqual(["declare:single"]);
    await recordConsent(db, user.id, "declare:single", true, NOW);
    expect(await missingRequiredConsents(db, user.id, "invited")).toEqual([]);
    expect(await missingRequiredConsents(db, user.id, "elitmus")).toEqual([
      "import:name",
      "import:degree",
      "import:grad_year",
    ]);
  });
});

describe("withdrawing a consent", () => {
  it("pauses a live profile when the consent is one it depends on", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db);
    await recordConsent(db, ananya.id, "process:gender_and_seeking", true, NOW);

    const result = await withdrawConsent(db, ananya.id, "process:gender_and_seeking", addDays(NOW, 1));

    expect(result).toEqual({ paused: true });
    expect(await statusOf(db, ananya.id)).toBe("paused");
    expect(await hasConsent(db, ananya.id, "process:gender_and_seeking")).toBe(false);
  });

  it("leaves the profile live when the consent is optional", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db);
    await recordConsent(db, ananya.id, "email:product_news", true, NOW);

    expect(await withdrawConsent(db, ananya.id, "email:product_news", NOW)).toEqual({ paused: false });
    expect(await withdrawConsent(db, ananya.id, "import:college", NOW)).toEqual({ paused: false });
    expect(await statusOf(db, ananya.id)).toBe("active");
  });

  it("removes the imported college, and the two choices that used it, when that consent is withdrawn", async () => {
    const db = await testDb();
    const rohit = await makeAnswerer(db, { college: "BMS College of Engineering", showCollege: true, hideFromCollege: true });

    expect(await withdrawConsent(db, rohit.id, "import:college", addDays(NOW, 1))).toEqual({ paused: false });

    const [row] = await db.select().from(members).where(eq(members.userId, rohit.id));
    expect(row).toMatchObject({ college: null, showCollege: false, hideFromCollege: false, status: "active" });
  });

  it("records the college choices it replaced for a member who has joined, and nothing for anyone still joining", async () => {
    const db = await testDb();
    const joined = await makeAnswerer(db, { college: "BMS College of Engineering", hideFromCollege: true });
    const joining = await makeAnswerer(db, { college: "BMS College of Engineering", status: "onboarding" });
    const noProfile = await makeAccount(db, "new@example.com");

    await withdrawConsent(db, joined.id, "import:college", NOW);
    await withdrawConsent(db, joining.id, "import:college", NOW);
    await withdrawConsent(db, noProfile.id, "import:college", NOW);
    // Only the college is one of the choices that keep people apart.
    await withdrawConsent(db, joined.id, "email:product_news", NOW);

    const recorded = await db.select().from(events);
    expect(recorded.map((row) => [row.type, row.userId])).toEqual([["privacy_choices_set", joined.id]]);
    // Still joining, the college goes all the same.
    const [row] = await db.select().from(members).where(eq(members.userId, joining.id));
    expect(row.college).toBeNull();
  });

  it("dates a pause it causes, as any pause is dated", async () => {
    const db = await testDb();
    const ananya = await makeAsker(db);
    const when = addDays(NOW, 1);

    await withdrawConsent(db, ananya.id, "declare:single", when);
    const [row] = await db.select().from(members).where(eq(members.userId, ananya.id));
    expect(row.lastOutOfViewAt).toEqual(when);
  });

  it("pauses an eLitmus-verified member who withdraws an import, but not an invited member who never imported", async () => {
    const db = await testDb();
    const verified = await makeAnswerer(db, { verification: "elitmus" });
    const invited = await makeAnswerer(db, { verification: "invited" });

    expect(await withdrawConsent(db, verified.id, "import:degree", NOW)).toEqual({ paused: true });
    expect(await withdrawConsent(db, invited.id, "import:degree", NOW)).toEqual({ paused: false });
    expect(await statusOf(db, invited.id)).toBe("active");
  });

  it.each(["onboarding", "suspended", "paused"] as const)(
    "records the withdrawal and changes nothing else for a member who is %s",
    async (status) => {
      const db = await testDb();
      const member = await makeAsker(db, { status });

      expect(await withdrawConsent(db, member.id, "declare:single", NOW)).toEqual({ paused: false });
      expect(await statusOf(db, member.id)).toBe(status);
      expect(await ledgerOf(db, member.id)).toHaveLength(1);
    },
  );

  it("works for someone who has an account but no profile yet", async () => {
    const db = await testDb();
    const user = await makeAccount(db, "new@example.com");
    await recordConsent(db, user.id, "process:gender_and_seeking", true, NOW);

    expect(await withdrawConsent(db, user.id, "process:gender_and_seeking", NOW)).toEqual({ paused: false });
    expect(await hasConsent(db, user.id, "process:gender_and_seeking")).toBe(false);
  });
});

describe("the founder's consent log", () => {
  it("counts each member once per item, by their latest answer", async () => {
    const db = await testDb();
    const one = await makeAccount(db, "one@example.com");
    const two = await makeAccount(db, "two@example.com");
    const three = await makeAccount(db, "three@example.com");

    // One agreed and then withdrew: a refusal, not one of each.
    await recordConsent(db, one.id, "email:product_news", true, NOW);
    await recordConsent(db, one.id, "email:product_news", false, addDays(NOW, 1));
    // Two refused and then agreed.
    await recordConsent(db, two.id, "email:product_news", false, NOW);
    await recordConsent(db, two.id, "email:product_news", true, addDays(NOW, 1));
    await recordConsent(db, three.id, "email:product_news", true, NOW);
    await recordConsent(db, three.id, "declare:single", true, NOW);

    const counts = await consentCounts(db);
    expect(counts.map((row) => row.item)).toEqual(CONSENT_ITEMS.map((item) => item.id));
    expect(counts.find((row) => row.item === "email:product_news")).toMatchObject({ granted: 2, refused: 1 });
    expect(counts.find((row) => row.item === "declare:single")).toMatchObject({ granted: 1, refused: 0 });
    // Nobody was asked about this one, so nobody is counted either way.
    expect(counts.find((row) => row.item === "import:college")).toMatchObject({ granted: 0, refused: 0 });
  });

  it("returns totals only, with nothing that identifies a member", async () => {
    const db = await testDb();
    const one = await makeAccount(db, "one@example.com");
    await recordConsent(db, one.id, "declare:single", true, NOW);

    for (const row of await consentCounts(db)) {
      expect(Object.keys(row).sort()).toEqual(["granted", "item", "label", "refused"]);
    }
  });
});
