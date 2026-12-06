import { describe, expect, it } from "vitest";

import { myAnswerIdFor } from "@/app/(app)/answer/my-answer";

import { makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "./factories";
import { createTestDb } from "./test-db";

describe("finding his own answer to a question", () => {
  it("finds the answer he wrote to that question", async () => {
    const db = await createTestDb();
    const asker = await makeAsker(db);
    const answerer = await makeAnswerer(db);
    const question = await makeQuestion(db, asker.id);
    const mine = await makeAnswer(db, question.id, answerer.id);

    expect(await myAnswerIdFor(db, answerer.id, question.id)).toBe(mine.id);
  });

  it("never finds someone else's answer, and finds nothing for a question he has not answered", async () => {
    const db = await createTestDb();
    const asker = await makeAsker(db);
    const answerer = await makeAnswerer(db);
    const someoneElse = await makeAnswerer(db);
    const answered = await makeQuestion(db, asker.id);
    const unanswered = await makeQuestion(db, asker.id);
    await makeAnswer(db, answered.id, someoneElse.id);

    expect(await myAnswerIdFor(db, answerer.id, answered.id)).toBeNull();
    expect(await myAnswerIdFor(db, answerer.id, unanswered.id)).toBeNull();
  });

  it("turns away an address that is not shaped like a question id", async () => {
    const db = await createTestDb();
    const answerer = await makeAnswerer(db);
    expect(await myAnswerIdFor(db, answerer.id, "not-a-question")).toBeNull();
  });
});
