import { readFileSync } from "node:fs";
import path from "node:path";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import * as lookups from "@/app/(app)/introductions/lookups";
import { introductions } from "@/db/schema";
import { getProfileFor } from "@/server/profiles";
import { blockByAnswer } from "@/server/safety";

import { makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion, NOW } from "./factories";
import { createTestDb } from "./test-db";

const { myAnswerInIntroduction, myAnswerIntroducedBy } = lookups;

describe("reads the introduction screens make for themselves", () => {
  it("find the answerer's own answer behind an introduction, and nothing for anyone else", async () => {
    const db = await createTestDb();
    const asker = await makeAsker(db);
    const answerer = await makeAnswerer(db);
    const stranger = await makeAnswerer(db);
    const first = await makeQuestion(db, asker.id);
    const second = await makeQuestion(db, asker.id, { text: "Walk me through your last Sunday." });
    const older = await makeAnswer(db, first.id, answerer.id);
    const newer = await makeAnswer(db, second.id, answerer.id);
    const introduction = await makeIntroduction(db, older, asker.id, { status: "closed" });
    await makeIntroduction(db, newer, asker.id, { createdAt: new Date(NOW.getTime() + 60_000) });

    expect(await myAnswerInIntroduction(db, answerer.id, introduction.id)).toBe(older.id);
    // The person who asked is not the writer of the answer, and a stranger has nothing to do with it.
    expect(await myAnswerInIntroduction(db, asker.id, introduction.id)).toBeNull();
    expect(await myAnswerInIntroduction(db, stranger.id, introduction.id)).toBeNull();

    // Through which answer the asker last introduced themselves to me.
    expect(await myAnswerIntroducedBy(db, answerer.id, asker.id, NOW)).toBe(newer.id);
    expect(await myAnswerIntroducedBy(db, stranger.id, asker.id, NOW)).toBeNull();
  });

  it("name only an answer whose introduction still names the asker to me: going, or replied to", async () => {
    const db = await createTestDb();
    const asker = await makeAsker(db);
    const answerer = await makeAnswerer(db);
    const first = await makeQuestion(db, asker.id);
    const second = await makeQuestion(db, asker.id, { text: "Walk me through your last Sunday." });
    const older = await makeAnswer(db, first.id, answerer.id);
    const newer = await makeAnswer(db, second.id, answerer.id);
    // The older one is a conversation after his yes; the newer one she withdrew before he replied.
    await makeIntroduction(db, older, asker.id, { status: "open", respondedAt: NOW });
    const withdrawn = await makeIntroduction(db, newer, asker.id, {
      status: "withdrawn",
      createdAt: new Date(NOW.getTime() + 60_000),
      endedAt: new Date(NOW.getTime() + 120_000),
      endedBy: asker.id,
    });
    const later = new Date(NOW.getTime() + 180_000);

    // The withdrawn one names nobody on his screens, so the menu does not name its answer either.
    expect(await myAnswerIntroducedBy(db, answerer.id, asker.id, later)).toBe(older.id);
    // Had he replied before she withdrew, it would still name her, and it is the latest.
    await db.update(introductions).set({ respondedAt: NOW }).where(eq(introductions.id, withdrawn.id));
    expect(await myAnswerIntroducedBy(db, answerer.id, asker.id, later)).toBe(newer.id);
  });

  it("offer no way to ask whether someone was blocked", () => {
    expect(Object.keys(lookups).sort()).toEqual(["myAnswerInIntroduction", "myAnswerIntroducedBy"]);
  });
});

describe("a profile the member may not see", () => {
  it("looks the same to the server whether he took his answer to her question back or never met her", async () => {
    const db = await createTestDb();
    const asker = await makeAsker(db, { name: "Ananya" });
    const stranger = await makeAsker(db, { name: "Meera" });
    const answerer = await makeAnswerer(db, { name: "Rohit" });
    const answer = await makeAnswer(db, (await makeQuestion(db, asker.id)).id, answerer.id);
    await blockByAnswer(db, answerer.id, answer.id, NOW);

    expect(await getProfileFor(db, answerer.id, asker.id, NOW)).toBeNull();
    expect(await getProfileFor(db, answerer.id, stranger.id, NOW)).toBeNull();
  });

  it("is not found on the profile page, with no page that speaks of a block", () => {
    const page = readFileSync(path.join(import.meta.dirname, "../src/app/(app)/person/[id]/page.tsx"), "utf8");
    expect(page).toContain("if (!view) notFound();");
    expect(page).not.toMatch(/haveIBlocked|title="Blocked"|You blocked/);
  });
});
