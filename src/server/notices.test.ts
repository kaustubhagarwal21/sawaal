import { describe, expect, it } from "vitest";

import { events } from "@/db/schema";

import { NOW, makeAccount, makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { introduce, markMet, respondYes } from "./introductions";
import { pauseMembership, setPrivacyChoices } from "./members";
import { recordEvent, type EventMeta } from "./notices";
import { blockMember, reportMember } from "./safety";

describe("the event log", () => {
  it("stores what it is given: ids of things, counts, flags and choices", async () => {
    const db = await createTestDb();
    const { id } = await makeAccount(db);

    await recordEvent(db, {
      type: "said_yes",
      userId: id,
      meta: { introductionId: "f2c6f8a4-2b7e-4c1d-9f43-1a2b3c4d5e6f", feeBasis: "paid", tags: ["funny"] },
      now: NOW,
    });

    const [row] = await db.select().from(events);
    expect(row).toMatchObject({ type: "said_yes", userId: id, at: NOW });
    expect(row.meta).toEqual({ introductionId: "f2c6f8a4-2b7e-4c1d-9f43-1a2b3c4d5e6f", feeBasis: "paid", tags: ["funny"] });
  });

  it.each(["askerId", "answererId", "subjectId", "reporterId", "userId", "memberId", "blockedId", "viewerId"])(
    "refuses a person's id under %s, and writes nothing",
    async (key) => {
      const db = await createTestDb();
      const meta = { [key]: "f2c6f8a4-2b7e-4c1d-9f43-1a2b3c4d5e6f" } as EventMeta;

      await expect(recordEvent(db, { type: "anything", meta, now: NOW })).rejects.toThrow(/no names, emails or people's ids/);
      expect(await db.select().from(events)).toEqual([]);
    },
  );

  it.each(["name", "displayName", "firstName", "email", "askerEmail"])("refuses a name or an email under %s", async (key) => {
    const db = await createTestDb();
    const meta = { [key]: "Ananya" } as EventMeta;

    await expect(recordEvent(db, { type: "anything", meta, now: NOW })).rejects.toThrow();
  });

  it("refuses anything shaped like an email address, under any key and inside a list", async () => {
    const db = await createTestDb();

    await expect(recordEvent(db, { type: "anything", meta: { note: "ananya@example.com" }, now: NOW })).rejects.toThrow(
      /email/,
    );
    await expect(
      recordEvent(db, { type: "anything", meta: { notes: ["fine", "rohit@example.com"] }, now: NOW }),
    ).rejects.toThrow(/email/);
  });

  it("is stopped by the type checker too, for the usual keys", () => {
    // @ts-expect-error A person's id is not a detail an event may carry.
    const withAnId: EventMeta = { askerId: "someone" };
    // @ts-expect-error Nor is an email address.
    const withAnEmail: EventMeta = { email: "someone@example.com" };
    expect([withAnId, withAnEmail]).toHaveLength(2);
  });

  it("holds no name, email or person's id after a whole introduction, a report, a block and a pause", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { name: "Ananya Rao", email: "ananya@example.com" });
    const rohit = await makeAnswerer(db, { name: "Rohit Shetty", email: "rohit@example.com" });
    const imran = await makeAnswerer(db, { name: "Imran Khan", email: "imran@example.com" });
    const question = await makeQuestion(db, ananya.id);
    const answer = await makeAnswer(db, question.id, rohit.id);
    await makeAnswer(db, question.id, imran.id);

    const introduced = await introduce(db, ananya.id, answer.id, "", NOW);
    if (!introduced.ok) throw new Error(introduced.message);
    expect(
      (await respondYes(db, rohit.id, introduced.introductionId, { useWaiver: false, simulatePayment: "success" }, NOW))
        .ok,
    ).toBe(true);
    expect((await markMet(db, rohit.id, introduced.introductionId, NOW)).ok).toBe(true);
    expect((await reportMember(db, ananya.id, { subjectId: imran.id, category: "other", details: "" }, NOW)).ok).toBe(
      true,
    );
    expect((await blockMember(db, ananya.id, imran.id, NOW)).ok).toBe(true);
    expect(
      (await setPrivacyChoices(db, rohit.id, { hideFromCollege: true, hideFromEmployer: false, hideFromHomeState: true }, NOW))
        .ok,
    ).toBe(true);
    expect((await pauseMembership(db, rohit.id, NOW)).ok).toBe(true);

    const logged = await db.select({ type: events.type, meta: events.meta }).from(events);
    expect(logged.map((row) => row.type)).toEqual(
      expect.arrayContaining(["introduced", "said_yes", "met", "report_filed", "privacy_choices_set", "paused"]),
    );
    const details = JSON.stringify(logged.map((row) => row.meta));
    for (const person of [ananya, rohit, imran]) {
      for (const personal of [person.id, person.email, person.name, person.name.split(" ")[0]]) {
        expect(details).not.toContain(personal);
      }
    }
  });
});
