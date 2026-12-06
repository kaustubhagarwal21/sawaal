import { describe, expect, it } from "vitest";

import { haveIBlocked, myAnswerInIntroduction, myAnswerIntroducedBy } from "@/app/(app)/introductions/lookups";
import { blocks } from "@/db/schema";

import { makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion, NOW } from "./factories";
import { createTestDb } from "./test-db";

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
    expect(await myAnswerIntroducedBy(db, answerer.id, asker.id)).toBe(newer.id);
    expect(await myAnswerIntroducedBy(db, stranger.id, asker.id)).toBeNull();
  });

  it("look only at the member's own blocks, never at whether someone blocked them", async () => {
    const db = await createTestDb();
    const asker = await makeAsker(db);
    const answerer = await makeAnswerer(db);
    await db.insert(blocks).values({ blockerId: answerer.id, blockedId: asker.id, at: NOW });

    expect(await haveIBlocked(db, answerer.id, asker.id)).toBe(true);
    expect(await haveIBlocked(db, asker.id, answerer.id)).toBe(false);
  });
});
