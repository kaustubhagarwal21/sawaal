import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { MESSAGE_MAX_CHARS, RESPONSE_WINDOW_HOURS } from "@/config/rules";
import { blocks, members, messages } from "@/db/schema";
import { addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { listMessages, sendMessage } from "./chat";
import { closeIntroduction, introduce, respondYes, settleLapses, stepBack, withdraw } from "./introductions";

const OPENING = "Your steel box made me laugh.";

/** Ananya asked, Rohit answered, and she has introduced herself with an opening line. */
async function introduced() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, { name: "Ananya" });
  const rohit = await makeAnswerer(db, { name: "Rohit" });
  const question = await makeQuestion(db, ananya.id);
  const answer = await makeAnswer(db, question.id, rohit.id);
  const result = await introduce(db, ananya.id, answer.id, OPENING, NOW);
  if (!result.ok) throw new Error(result.message);
  return { db, ananya, rohit, introductionId: result.introductionId };
}

/** The same, and he has said yes: the conversation is open. */
async function talking() {
  const world = await introduced();
  const yes = await respondYes(world.db, world.rohit.id, world.introductionId, { useWaiver: false, simulatePayment: "success" }, NOW);
  if (!yes.ok) throw new Error(yes.message);
  return world;
}

describe("reading a conversation", () => {
  it("shows him her opening line while he decides, but he cannot write yet", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();

    const his = await listMessages(db, rohit.id, introductionId, {}, NOW);
    expect(his).toEqual({
      ok: true,
      status: "offered",
      canSend: false,
      messages: [{ id: expect.any(Number), mine: false, body: OPENING, createdAt: NOW }],
    });

    const hers = await listMessages(db, ananya.id, introductionId, {}, NOW);
    expect(hers).toMatchObject({ ok: true, canSend: false, messages: [{ mine: true, body: OPENING }] });
  });

  it("lets both write once he has said yes, and marks whose message is whose", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    await sendMessage(db, rohit.id, introductionId, { body: "Thank you for writing." }, addHours(NOW, 1));

    const his = await listMessages(db, rohit.id, introductionId, {}, addHours(NOW, 2));
    if (!his.ok) throw new Error(his.message);
    expect(his.status).toBe("open");
    expect(his.canSend).toBe(true);
    expect(his.messages.map((message) => [message.mine, message.body])).toEqual([
      [false, OPENING],
      [true, "Thank you for writing."],
    ]);

    const hers = await listMessages(db, ananya.id, introductionId, {}, addHours(NOW, 2));
    if (!hers.ok) throw new Error(hers.message);
    expect(hers.canSend).toBe(true);
    expect(hers.messages.map((message) => message.mine)).toEqual([true, false]);
  });

  it("returns only what is new when asked for messages after one already seen", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    const first = await sendMessage(db, rohit.id, introductionId, { body: "One." }, addHours(NOW, 1));
    await sendMessage(db, ananya.id, introductionId, { body: "Two." }, addHours(NOW, 2));
    if (!first.ok) throw new Error(first.message);

    const fresh = await listMessages(db, rohit.id, introductionId, { afterId: first.message.id }, addHours(NOW, 3));
    if (!fresh.ok) throw new Error(fresh.message);
    expect(fresh.messages.map((message) => message.body)).toEqual(["Two."]);
  });

  it("is closed to anyone who is not one of the two", async () => {
    const { db, introductionId } = await talking();
    const imran = await makeAnswerer(db);

    expect(await listMessages(db, imran.id, introductionId, {}, NOW)).toMatchObject({ ok: false, error: "not_yours" });
    expect(await listMessages(db, imran.id, randomUUID(), {}, NOW)).toMatchObject({ ok: false, error: "not_yours" });
  });

  it.each(["withdrawn", "declined", "lapsed", "closed"] as const)(
    "is closed to him once the introduction is %s, while she keeps her own history",
    async (ending) => {
      const world = ending === "closed" ? await talking() : await introduced();
      const { db, ananya, rohit, introductionId } = world;
      let at = NOW;
      if (ending === "withdrawn") await withdraw(db, ananya.id, introductionId, "", at);
      if (ending === "declined") await stepBack(db, rohit.id, introductionId, at);
      if (ending === "closed") await closeIntroduction(db, rohit.id, introductionId, "", at);
      if (ending === "lapsed") {
        at = addHours(NOW, RESPONSE_WINDOW_HOURS + 1);
        await settleLapses(db, at);
      }

      expect(await listMessages(db, rohit.id, introductionId, {}, at)).toMatchObject({ ok: false, error: "ended" });

      const hers = await listMessages(db, ananya.id, introductionId, {}, at);
      expect(hers).toMatchObject({ ok: true, status: ending, canSend: false, messages: [{ mine: true, body: OPENING }] });
    },
  );

  it("is closed to him at once if she blocks him, even before the introduction is ended", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    await db.insert(blocks).values({ blockerId: ananya.id, blockedId: rohit.id, at: NOW });

    expect(await listMessages(db, rohit.id, introductionId, {}, NOW)).toMatchObject({ ok: false, error: "ended" });
    expect(await listMessages(db, ananya.id, introductionId, {}, NOW)).toMatchObject({ ok: true, canSend: false });
  });
});

describe("reading a conversation when suspended", () => {
  it("is refused to a member who has been suspended, on every address, her own history included", async () => {
    const { db, ananya, introductionId } = await talking();
    await db.update(members).set({ status: "suspended" }).where(eq(members.userId, ananya.id));

    expect(await listMessages(db, ananya.id, introductionId, {}, NOW)).toMatchObject({ ok: false, error: "ended" });
  });
});

describe("sending a message", () => {
  it("stores the tidied text with the time it was sent", async () => {
    const { db, ananya, introductionId } = await talking();
    const at = addHours(NOW, 4);

    const sent = await sendMessage(db, ananya.id, introductionId, { body: "  Do you still\n keep the bills?  " }, at);
    expect(sent).toEqual({
      ok: true,
      message: { id: expect.any(Number), mine: true, body: "Do you still keep the bills?", createdAt: at },
    });

    const rows = await db.select().from(messages);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ introductionId, senderId: ananya.id, body: "Do you still keep the bills?" });
    expect(rows[1].createdAt.getTime()).toBe(at.getTime());
  });

  it("is refused to anyone who is not one of the two", async () => {
    const { db, introductionId } = await talking();
    const imran = await makeAnswerer(db);

    expect(await sendMessage(db, imran.id, introductionId, { body: "Hello." }, NOW)).toMatchObject({ error: "not_yours" });
    expect(await sendMessage(db, imran.id, randomUUID(), { body: "Hello." }, NOW)).toMatchObject({ error: "not_yours" });
    expect(await db.select().from(messages)).toHaveLength(1);
  });

  it("is refused before he has said yes and after the conversation has ended", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    expect(await sendMessage(db, rohit.id, introductionId, { body: "Hello." }, NOW)).toMatchObject({ error: "not_open" });
    expect(await sendMessage(db, ananya.id, introductionId, { body: "Hello." }, NOW)).toMatchObject({ error: "not_open" });

    await respondYes(db, rohit.id, introductionId, { useWaiver: false, simulatePayment: "success" }, NOW);
    expect((await sendMessage(db, rohit.id, introductionId, { body: "Hello." }, NOW)).ok).toBe(true);

    await closeIntroduction(db, ananya.id, introductionId, "", NOW);
    expect(await sendMessage(db, rohit.id, introductionId, { body: "One more thing." }, NOW)).toMatchObject({ error: "not_open" });
    expect(await sendMessage(db, ananya.id, introductionId, { body: "One more thing." }, NOW)).toMatchObject({ error: "not_open" });
    expect(await db.select().from(messages)).toHaveLength(2);
  });

  it("is refused in both directions across a block", async () => {
    const { db, ananya, rohit, introductionId } = await talking();
    await db.insert(blocks).values({ blockerId: rohit.id, blockedId: ananya.id, at: NOW });

    expect(await sendMessage(db, ananya.id, introductionId, { body: "Hello." }, NOW)).toMatchObject({ error: "not_open" });
    expect(await sendMessage(db, rohit.id, introductionId, { body: "Hello." }, NOW)).toMatchObject({ error: "not_open" });
  });

  it(`must be between 1 and ${MESSAGE_MAX_CHARS} characters`, async () => {
    const { db, rohit, introductionId } = await talking();

    expect(await sendMessage(db, rohit.id, introductionId, { body: "   \n " }, NOW)).toMatchObject({ error: "bad_text" });
    expect(
      await sendMessage(db, rohit.id, introductionId, { body: "x".repeat(MESSAGE_MAX_CHARS + 1) }, NOW),
    ).toMatchObject({ error: "bad_text" });
    expect(await db.select().from(messages)).toHaveLength(1);

    expect((await sendMessage(db, rohit.id, introductionId, { body: "x".repeat(MESSAGE_MAX_CHARS) }, NOW)).ok).toBe(true);
  });

  it.each([
    ["a phone number", "Call me on 98765 43210 tonight"],
    ["a payment id", "Send it to rohit@okaxis"],
    ["a link", "Find me at insta.com/rohit"],
  ])("warns once before sending %s, and sends it if he insists", async (_, body) => {
    const { db, rohit, introductionId } = await talking();

    const warned = await sendMessage(db, rohit.id, introductionId, { body }, NOW);
    expect(warned).toMatchObject({ ok: false, error: "contact_warning" });
    if (!warned.ok) expect(warned.message).toContain("commonest pattern in scams");
    expect(await db.select().from(messages)).toHaveLength(1);

    // Explicitly saying no to "send anyway" is the same as not saying yes.
    expect(await sendMessage(db, rohit.id, introductionId, { body, sendAnyway: false }, NOW)).toMatchObject({
      error: "contact_warning",
    });

    const sent = await sendMessage(db, rohit.id, introductionId, { body, sendAnyway: true }, NOW);
    expect(sent).toMatchObject({ ok: true, message: { body } });
    expect(await db.select().from(messages)).toHaveLength(2);
  });

  it("does not warn about an ordinary message", async () => {
    const { db, rohit, introductionId } = await talking();

    expect((await sendMessage(db, rohit.id, introductionId, { body: "Coffee on Saturday at 5?" }, NOW)).ok).toBe(true);
  });
});
