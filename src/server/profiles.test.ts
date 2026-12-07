import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { KEEP_DAYS, RESPONSE_WINDOW_HOURS } from "@/config/rules";
import { answers, blocks, memberPhotos, members, profileViews, users } from "@/db/schema";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { closeIntroduction, introduce, respondYes, settleLapses, stepBack, withdraw } from "./introductions";
import { firstNameOf, getPhotoFor, getProfileFor } from "./profiles";

const PHOTO = { contentType: "image/svg+xml", data: "<svg xmlns='http://www.w3.org/2000/svg'/>" };

/** Ananya asks, Rohit answers, and each has a photo. Nobody has decided anything yet. */
async function askedAndAnswered() {
  const db = await createTestDb();
  const ananya = await makeAsker(db, {
    name: "Ananya Rao",
    email: "ananya@example.com",
    roleTitle: "Product designer",
    degree: "B.Des",
    gradYear: 2023,
    college: "Srishti Institute",
    showCollege: true,
    employer: "Hidden Employer Ltd",
    homeState: "Kerala",
    languages: ["English", "Malayalam"],
    intent: "marriage_soon",
    aboutWeekend: "Usually on a long walk.",
    aboutSurprise: "I can repair a bicycle.",
    aboutLookingFor: "Someone who reads the instructions.",
  });
  const rohit = await makeAnswerer(db, {
    name: "Rohit",
    email: "rohit@example.com",
    roleTitle: "Backend engineer",
    college: "Quiet College",
    showCollege: false,
    employer: "Another Employer Ltd",
  });
  await db.insert(memberPhotos).values([
    { userId: ananya.id, ...PHOTO, updatedAt: NOW },
    { userId: rohit.id, ...PHOTO, updatedAt: NOW },
  ]);
  const question = await makeQuestion(db, ananya.id);
  const answer = await makeAnswer(db, question.id, rohit.id);
  return { db, ananya, rohit, question, answer };
}

/** The same, and she has introduced herself to him. */
async function introduced() {
  const world = await askedAndAnswered();
  const result = await introduce(world.db, world.ananya.id, world.answer.id, "", NOW);
  if (!result.ok) throw new Error(result.message);
  return { ...world, introductionId: result.introductionId };
}

describe("a profile is shown only through the visibility rule", () => {
  it("gives nothing, profile or photo, to two members with nothing between them", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    await db.insert(memberPhotos).values({ userId: ananya.id, ...PHOTO, updatedAt: NOW });

    expect(await getProfileFor(db, rohit.id, ananya.id, NOW)).toBeNull();
    expect(await getPhotoFor(db, rohit.id, ananya.id, NOW)).toBeNull();
    expect(await getProfileFor(db, ananya.id, rohit.id, NOW)).toBeNull();
  });

  it("lets her read the writer of a live answer, and shows him nothing of her", async () => {
    const { db, ananya, rohit } = await askedAndAnswered();

    expect((await getProfileFor(db, ananya.id, rohit.id, NOW))?.access).toBe("full");
    expect(await getPhotoFor(db, ananya.id, rohit.id, NOW)).toEqual(PHOTO);

    expect(await getProfileFor(db, rohit.id, ananya.id, NOW)).toBeNull();
    expect(await getPhotoFor(db, rohit.id, ananya.id, NOW)).toBeNull();
  });

  it("keeps showing him to her for as long after a pass as after a keep, then stops", async () => {
    const { db, ananya, rohit, answer } = await askedAndAnswered();
    await db.update(answers).set({ decision: "pass", decidedAt: NOW, readAt: NOW }).where(eq(answers.id, answer.id));

    // His Seen-by list mirrors this view, so a pass must not end it any sooner than a keep would.
    expect((await getProfileFor(db, ananya.id, rohit.id, NOW))?.access).toBe("full");

    const horizon = addDays(NOW, KEEP_DAYS);
    expect(await getProfileFor(db, ananya.id, rohit.id, horizon)).toBeNull();
    expect(await getPhotoFor(db, ananya.id, rohit.id, horizon)).toBeNull();
  });

  it("shows nothing across a block, even during an introduction", async () => {
    const { db, ananya, rohit } = await introduced();
    await db.insert(blocks).values({ blockerId: ananya.id, blockedId: rohit.id, at: NOW });

    expect(await getProfileFor(db, rohit.id, ananya.id, NOW)).toBeNull();
    expect(await getPhotoFor(db, rohit.id, ananya.id, NOW)).toBeNull();
  });

  it("always shows a member their own full profile", async () => {
    const { db, ananya } = await askedAndAnswered();

    const mine = await getProfileFor(db, ananya.id, ananya.id, NOW);
    expect(mine?.access).toBe("self");
    expect(mine?.profile).toMatchObject({ firstName: "Ananya", roleTitle: "Product designer" });
    expect(await getPhotoFor(db, ananya.id, ananya.id, NOW)).toEqual(PHOTO);
  });

  it("has nothing to show for an account that never started a profile", async () => {
    const db = await createTestDb();
    const [founder] = await db
      .insert(users)
      .values({ email: "founder@example.com", passwordHash: "x", displayName: "Founder", role: "founder", createdAt: NOW })
      .returning();

    expect(await getProfileFor(db, founder.id, founder.id, NOW)).toBeNull();
  });
});

describe("the staged reveal", () => {
  it("shows him only her first name, age, city, lines and photo while he has not said yes", async () => {
    const { db, ananya, rohit } = await introduced();

    const view = await getProfileFor(db, rohit.id, ananya.id, NOW);
    expect(view?.access).toBe("intro");
    expect(view?.profile).toEqual({
      userId: ananya.id,
      firstName: "Ananya",
      age: 25,
      cityName: "Bengaluru",
      aboutWeekend: "Usually on a long walk.",
      aboutSurprise: "I can repair a bicycle.",
      aboutLookingFor: "Someone who reads the instructions.",
      hasPhoto: true,
      verified: true,
      isDemo: false,
    });
    // Spelt out, because these absences are the point of the first stage.
    for (const field of [
      "roleTitle",
      "degree",
      "gradYear",
      "college",
      "homeState",
      "languages",
      "intentLabel",
      "verificationLabel",
    ]) {
      expect(view?.profile).not.toHaveProperty(field);
    }
    expect(await getPhotoFor(db, rohit.id, ananya.id, NOW)).toEqual(PHOTO);
  });

  it("shows him the rest once he has said yes", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();
    await respondYes(db, rohit.id, introductionId, { useWaiver: false, simulatePayment: "success" }, NOW);

    const view = await getProfileFor(db, rohit.id, ananya.id, NOW);
    expect(view?.access).toBe("full");
    expect(view?.profile).toMatchObject({
      firstName: "Ananya",
      roleTitle: "Product designer",
      degree: "B.Des",
      gradYear: 2023,
      college: "Srishti Institute",
      homeState: "Kerala",
      languages: ["English", "Malayalam"],
      intentLabel: "Marriage in the next couple of years",
      verificationLabel: "Identity and degree checked against an eLitmus record (simulated)",
    });
  });

  it("never includes an employer, an email address or a member code, at any stage", async () => {
    const { db, ananya, rohit, introductionId } = await introduced();

    const early = JSON.stringify(await getProfileFor(db, rohit.id, ananya.id, NOW));
    await respondYes(db, rohit.id, introductionId, { useWaiver: false, simulatePayment: "success" }, NOW);
    const late = JSON.stringify(await getProfileFor(db, rohit.id, ananya.id, NOW));
    const own = JSON.stringify(await getProfileFor(db, ananya.id, ananya.id, NOW));

    for (const shown of [early, late, own]) {
      expect(shown).not.toContain("Hidden Employer");
      expect(shown).not.toContain("ananya@example.com");
      expect(shown).not.toContain(ananya.memberCode);
      expect(shown).not.toContain("Rao");
    }
  });

  it("shows a college only if its owner chose to show it", async () => {
    const { db, ananya, rohit } = await askedAndAnswered();

    const view = await getProfileFor(db, ananya.id, rohit.id, NOW);
    expect(view?.access).toBe("full");
    expect(view?.profile).toMatchObject({ roleTitle: "Backend engineer", college: null });
    expect(JSON.stringify(view)).not.toContain("Quiet College");
  });

  it("says whether there is a photo, and whether the member has been checked", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const unchecked = await makeAnswerer(db, { verification: "none", verifiedAt: null });
    const question = await makeQuestion(db, ananya.id);
    await makeAnswer(db, question.id, unchecked.id);

    const view = await getProfileFor(db, ananya.id, unchecked.id, NOW);
    expect(view?.profile).toMatchObject({ hasPhoto: false, verified: false, verificationLabel: "Not yet checked" });
    expect(await getPhotoFor(db, ananya.id, unchecked.id, NOW)).toBeNull();
  });

  it("uses only the first word of an account's name", () => {
    expect(firstNameOf("  Ananya  Rao ")).toBe("Ananya");
    expect(firstNameOf("Rohit")).toBe("Rohit");
  });
});

describe("his view of her ends with the introduction", () => {
  async function expectNothingOfHer(world: Awaited<ReturnType<typeof introduced>>, at: Date) {
    expect(await getProfileFor(world.db, world.rohit.id, world.ananya.id, at)).toBeNull();
    expect(await getPhotoFor(world.db, world.rohit.id, world.ananya.id, at)).toBeNull();
  }

  it("when she withdraws", async () => {
    const world = await introduced();
    expect(await getProfileFor(world.db, world.rohit.id, world.ananya.id, NOW)).not.toBeNull();

    expect((await withdraw(world.db, world.ananya.id, world.introductionId, "", NOW)).ok).toBe(true);
    await expectNothingOfHer(world, NOW);
  });

  it("when she withdraws after his yes", async () => {
    const world = await introduced();
    await respondYes(world.db, world.rohit.id, world.introductionId, { useWaiver: false, simulatePayment: "success" }, NOW);
    expect((await getProfileFor(world.db, world.rohit.id, world.ananya.id, NOW))?.access).toBe("full");

    expect((await withdraw(world.db, world.ananya.id, world.introductionId, "", NOW)).ok).toBe(true);
    await expectNothingOfHer(world, NOW);
  });

  it("when he steps back", async () => {
    const world = await introduced();

    expect((await stepBack(world.db, world.rohit.id, world.introductionId, NOW)).ok).toBe(true);
    await expectNothingOfHer(world, NOW);
  });

  it("when he lets it lapse", async () => {
    const world = await introduced();
    const later = addHours(NOW, RESPONSE_WINDOW_HOURS + 1);

    expect(await settleLapses(world.db, later)).toBe(1);
    await expectNothingOfHer(world, later);
  });

  it("when either of them closes the conversation", async () => {
    const world = await introduced();
    await respondYes(world.db, world.rohit.id, world.introductionId, { useWaiver: false, simulatePayment: "success" }, NOW);

    expect((await closeIntroduction(world.db, world.rohit.id, world.introductionId, "", NOW)).ok).toBe(true);
    await expectNothingOfHer(world, NOW);
    // And hers of him: a closed conversation ends both views.
    expect(await getProfileFor(world.db, world.ananya.id, world.rohit.id, NOW)).toBeNull();
    expect(await getPhotoFor(world.db, world.ananya.id, world.rohit.id, NOW)).toBeNull();
  });
});

describe("recording that a profile was opened", () => {
  it("notes a view when asked to, at either stage of the reveal", async () => {
    const { db, ananya, rohit } = await introduced();

    await getProfileFor(db, rohit.id, ananya.id, NOW, { recordView: true });
    await getProfileFor(db, ananya.id, rohit.id, NOW, { recordView: true });

    const views = await db.select().from(profileViews);
    expect(views.map((view) => [view.viewerId, view.subjectId])).toEqual([
      [rohit.id, ananya.id],
      [ananya.id, rohit.id],
    ]);
    expect(views[0].at.getTime()).toBe(NOW.getTime());
  });

  it("notes nothing unless asked, for your own profile, or when nothing was shown", async () => {
    const { db, ananya, rohit } = await askedAndAnswered();

    await getProfileFor(db, ananya.id, rohit.id, NOW);
    await getProfileFor(db, ananya.id, ananya.id, NOW, { recordView: true });
    await getProfileFor(db, rohit.id, ananya.id, NOW, { recordView: true });

    expect(await db.select().from(profileViews)).toEqual([]);
  });
});

describe("verified before reading", () => {
  it("shows no profile and no photo to a reader whose identity has not been checked, even where the rule would allow it", async () => {
    const { db, ananya, rohit } = await askedAndAnswered();
    expect(await getProfileFor(db, ananya.id, rohit.id, NOW)).not.toBeNull();

    await db.update(members).set({ verification: "none", verifiedAt: null }).where(eq(members.userId, ananya.id));

    expect(await getProfileFor(db, ananya.id, rohit.id, NOW, { recordView: true })).toBeNull();
    expect(await getPhotoFor(db, ananya.id, rohit.id, NOW)).toBeNull();
    expect(await db.select().from(profileViews)).toEqual([]);
    // Her own profile is still hers to read.
    expect((await getProfileFor(db, ananya.id, ananya.id, NOW))?.access).toBe("self");
  });
});
