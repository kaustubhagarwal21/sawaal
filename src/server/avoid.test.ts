import { describe, expect, it } from "vitest";

import { avoidList, orders, outbox } from "@/db/schema";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { addToAvoidList, avoidEachOther, avoidListSize, clearAvoidList, excludedByAvoidLists, hashEmail } from "./avoid";
import { refundIntroductionFee } from "./refunds";

describe("the avoid list", () => {
  it("stores only hashes, and treats an address the same however it is typed", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);

    expect(await addToAvoidList(db, ananya.id, ["  Ex.Boyfriend@Example.com ", "ex.boyfriend@example.com", "not an email"], NOW)).toBe(1);

    const [row] = await db.select().from(avoidList);
    expect(row.emailHash).toBe(hashEmail("ex.boyfriend@example.com"));
    expect(row.emailHash).not.toContain("ex.boyfriend");
    expect(await avoidListSize(db, ananya.id)).toBe(1);
  });

  it("keeps two people apart in both directions when either has listed the other", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { email: "ananya@example.com" });
    const ex = await makeAnswerer(db, { email: "ex@example.com" });
    const rohit = await makeAnswerer(db, { email: "rohit@example.com" });
    await addToAvoidList(db, ananya.id, ["ex@example.com"], NOW);

    // From her side: of these two men, the one she listed is excluded.
    expect(await excludedByAvoidLists(db, ananya, [ex, rohit])).toEqual(new Set([ex.id]));
    // From his side: she is excluded for him too, although he listed nobody.
    expect(await excludedByAvoidLists(db, ex, [ananya])).toEqual(new Set([ananya.id]));
    expect(await avoidEachOther(db, ananya, ex)).toBe(true);
    expect(await avoidEachOther(db, ananya, rohit)).toBe(false);

    await clearAvoidList(db, ananya.id);
    expect(await avoidEachOther(db, ananya, ex)).toBe(false);
  });
});

describe("refunding an introduction fee", () => {
  it("marks the paid order refunded, tells the payer, and does nothing a second time", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    const question = await makeQuestion(db, ananya.id);
    const answer = await makeAnswer(db, question.id, rohit.id);
    const introduction = await makeIntroduction(db, answer, ananya.id, { status: "open" });
    await db.insert(orders).values({ userId: rohit.id, introductionId: introduction.id, amountInr: 149, createdAt: NOW });

    expect(await refundIntroductionFee(db, introduction.id, "She did not reply within 7 days.", NOW)).toBe(149);

    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ status: "refunded", refundReason: "She did not reply within 7 days." });
    expect(order.refundedAt?.getTime()).toBe(NOW.getTime());
    const notices = await db.select().from(outbox);
    expect(notices).toHaveLength(1);
    expect(notices[0].toUserId).toBe(rohit.id);

    expect(await refundIntroductionFee(db, introduction.id, "again", NOW)).toBe(0);
  });
});
