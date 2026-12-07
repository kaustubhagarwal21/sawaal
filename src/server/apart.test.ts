import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { FAIR_DRAW_HOURS } from "@/config/rules";
import type { Db } from "@/db";
import { blocks, events, members } from "@/db/schema";
import type { WhoMayAnswer } from "@/lib/eligibility";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { employerKeyOf, keptApartOnQuestion } from "./apart";
import { addToAvoidList, clearAvoidList } from "./avoid";
import { countEligible, eligibleAnswerers, openQuestionsFor, whyCannotAnswer } from "./eligibility";
import { findMember } from "./facts";
import { CANNOT_MEET_MESSAGE, introduce } from "./introductions";
import { setPrivacyChoices, updateProfile, type PrivacyChoices } from "./members";
import { profileAccess, whoCanSeeMe } from "./visibility";

/** Posted a day and an hour before NOW, so the fair draw is over and anyone eligible may answer. */
const POSTED = addHours(NOW, -(FAIR_DRAW_HOURS + 1));
/** A moment after the changes the tests make at NOW. */
const LATER = addHours(NOW, 1);
/** Once the fair draw of a question posted at LATER is over. */
const AFTER_LATER_DRAW = addHours(LATER, FAIR_DRAW_HOURS + 1);

const NOTHING_TICKED: PrivacyChoices = { hideFromCollege: false, hideFromEmployer: false, hideFromHomeState: false };

const ANYONE: WhoMayAnswer = {
  minAge: 18,
  maxAge: 70,
  intents: [],
  requireSharedLanguage: false,
  requireSameHomeState: false,
};

/** The open questions he is shown, as ids in a fixed order. */
async function shownTo(db: Db, answererId: string, at: Date): Promise<string[]> {
  return (await openQuestionsFor(db, answererId, at)).map((item) => item.questionId).sort();
}

/** The list and the single check must always agree: he is refused exactly the questions he is not shown. */
async function expectChecksAgree(db: Db, answererId: string, questionIds: string[], at: Date) {
  const shown = await shownTo(db, answererId, at);
  for (const questionId of questionIds) {
    expect((await whyCannotAnswer(db, answererId, questionId, at)) === null).toBe(shown.includes(questionId));
  }
}

describe("an answerer's own changes never change the open questions he is shown", () => {
  it("adding her address to his avoid list leaves them as they were; her next question is kept from him", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { email: "ananya@example.com" });
    const meera = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    const hers = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    const other = await makeQuestion(db, meera.id, { openedAt: POSTED });
    const before = await shownTo(db, rohit.id, NOW);
    expect(before).toEqual([hers.id, other.id].sort());

    await addToAvoidList(db, rohit.id, ["Ananya@Example.com"], NOW);

    expect(await shownTo(db, rohit.id, NOW)).toEqual(before);
    expect(await whyCannotAnswer(db, rohit.id, hers.id, NOW)).toBeNull();

    // A question posted after the address went on his list is kept from him.
    const priya = await makeAsker(db, { email: "priya@example.com" });
    await addToAvoidList(db, rohit.id, ["priya@example.com"], NOW);
    const next = await makeQuestion(db, priya.id, { openedAt: LATER });
    expect(await shownTo(db, rohit.id, AFTER_LATER_DRAW)).toEqual([hers.id, other.id].sort());
    expect(await whyCannotAnswer(db, rohit.id, next.id, AFTER_LATER_DRAW)).toBe("not_eligible");
    await expectChecksAgree(db, rohit.id, [hers.id, other.id, next.id], AFTER_LATER_DRAW);
  });

  it.each([
    [
      "keeping apart from his employer, typed to match hers",
      { employer: "Infosys" },
      {},
      { ...NOTHING_TICKED, hideFromEmployer: true, employer: "Infosys Ltd" },
    ],
    [
      "typing her employer as his while she keeps apart from colleagues",
      { employer: "Tata Consultancy Services", hideFromEmployer: true },
      {},
      { ...NOTHING_TICKED, employer: "TCS" },
    ],
    [
      "keeping apart from his home state, which is hers",
      { homeState: "Kerala" },
      { homeState: "Kerala" },
      { ...NOTHING_TICKED, hideFromHomeState: true },
    ],
    [
      "keeping apart from his college, which is hers",
      { college: "RV College of Engineering" },
      { college: "RV College of Engineering" },
      { ...NOTHING_TICKED, hideFromCollege: true },
    ],
  ] as const)("%s leaves them as they were; a question posted afterwards is kept from him", async (_, her, his, change) => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, her);
    const rohit = await makeAnswerer(db, his);
    const hers = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    expect(await shownTo(db, rohit.id, NOW)).toEqual([hers.id]);

    expect((await setPrivacyChoices(db, rohit.id, change, NOW)).ok).toBe(true);

    expect(await shownTo(db, rohit.id, NOW)).toEqual([hers.id]);
    expect(await whyCannotAnswer(db, rohit.id, hers.id, NOW)).toBeNull();

    const likeHer = await makeAsker(db, her);
    const next = await makeQuestion(db, likeHer.id, { openedAt: LATER });
    expect(await shownTo(db, rohit.id, AFTER_LATER_DRAW)).toEqual([hers.id]);
    await expectChecksAgree(db, rohit.id, [hers.id, next.id], AFTER_LATER_DRAW);
  });

  it("unticking does not bring back a question his tick kept from him", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { employer: "Infosys" });
    const rohit = await makeAnswerer(db, { employer: "Infosys", hideFromEmployer: true });
    const hers = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    expect(await shownTo(db, rohit.id, NOW)).toEqual([]);

    await setPrivacyChoices(db, rohit.id, { ...NOTHING_TICKED, employer: "" }, NOW);
    await setPrivacyChoices(db, rohit.id, NOTHING_TICKED, addHours(NOW, 1));

    expect(await shownTo(db, rohit.id, LATER)).toEqual([]);
    expect(await whyCannotAnswer(db, rohit.id, hers.id, LATER)).toBe("not_eligible");

    // A question posted afterwards is judged with what he has now.
    const next = await makeQuestion(db, (await makeAsker(db, { employer: "Infosys" })).id, { openedAt: addHours(NOW, 2) });
    expect(await shownTo(db, rohit.id, addHours(NOW, FAIR_DRAW_HOURS + 3))).toEqual([next.id]);
  });

  it("judges a question posted before he joined with the choices he made while joining", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { email: "ananya@example.com", homeState: "Kerala" });
    const meera = await makeAsker(db, { email: "meera@example.com" });
    const hers = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    const meeras = await makeQuestion(db, meera.id, { openedAt: POSTED });

    // He starts joining after both were posted, and makes his choices on the way.
    const rohit = await makeAnswerer(db, { homeState: "Kerala", status: "onboarding" });
    await setPrivacyChoices(db, rohit.id, { ...NOTHING_TICKED, hideFromHomeState: true }, addHours(POSTED, 1));
    await addToAvoidList(db, rohit.id, ["meera@example.com"], addHours(POSTED, 1));
    await db.update(members).set({ status: "active" }).where(eq(members.userId, rohit.id));
    await db.insert(events).values({ type: "joined", userId: rohit.id, at: addHours(POSTED, 2) });

    expect(await shownTo(db, rohit.id, NOW)).toEqual([]);
    await expectChecksAgree(db, rohit.id, [hers.id, meeras.id], NOW);
  });

  it("clearing his avoid list brings nothing back: the questions already open stop being offered, later ones are offered", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { email: "ananya@example.com" });
    const meera = await makeAsker(db);
    const rohit = await makeAnswerer(db);
    await addToAvoidList(db, rohit.id, ["ananya@example.com"], addDays(POSTED, -1));
    const hers = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    const meeras = await makeQuestion(db, meera.id, { openedAt: POSTED });
    expect(await shownTo(db, rohit.id, NOW)).toEqual([meeras.id]);

    await clearAvoidList(db, rohit.id, NOW);

    // Hers would have come back and said who asked it, so none that was open comes back or stays.
    expect(await shownTo(db, rohit.id, NOW)).toEqual([]);
    await expectChecksAgree(db, rohit.id, [hers.id, meeras.id], NOW);

    const priya = await makeAsker(db);
    const next = await makeQuestion(db, priya.id, { openedAt: LATER });
    expect(await shownTo(db, rohit.id, AFTER_LATER_DRAW)).toEqual([next.id]);
  });
});

describe("an asker's own changes apply to the questions she posts after them", () => {
  it("an address she adds leaves her open question with him; the next one she posts is kept from him", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const rohit = await makeAnswerer(db, { email: "rohit@example.com" });
    const hers = await makeQuestion(db, ananya.id, { openedAt: POSTED });

    await addToAvoidList(db, ananya.id, ["rohit@example.com"], NOW);
    expect(await shownTo(db, rohit.id, NOW)).toEqual([hers.id]);

    const self = await findMember(db, ananya.id);
    if (self === null) throw new Error("Ananya is missing.");
    expect(await eligibleAnswerers(db, self, ANYONE, LATER)).toEqual([]);
  });

  it("a tick she adds leaves her open question with him; the next one she posts is kept from him", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { homeState: "Kerala" });
    const rohit = await makeAnswerer(db, { homeState: "Kerala" });
    const hers = await makeQuestion(db, ananya.id, { openedAt: POSTED });

    await setPrivacyChoices(db, ananya.id, { ...NOTHING_TICKED, hideFromHomeState: true }, NOW);
    expect(await shownTo(db, rohit.id, NOW)).toEqual([hers.id]);

    const self = await findMember(db, ananya.id);
    if (self === null) throw new Error("Ananya is missing.");
    expect(await eligibleAnswerers(db, self, ANYONE, LATER)).toEqual([]);
  });
});

describe("the live count on the ask screen", () => {
  it("does not move when she adds an address, ticks a box or types an employer", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { college: "RV College of Engineering" });
    const rohit = await makeAnswerer(db, { employer: "Infosys", college: "RV College of Engineering" });
    await makeAnswerer(db);
    expect(await countEligible(db, ananya.id, ANYONE, NOW)).toBe(2);

    await addToAvoidList(db, ananya.id, [rohit.email], NOW);
    await setPrivacyChoices(
      db,
      ananya.id,
      { hideFromCollege: true, hideFromEmployer: true, hideFromHomeState: true, employer: "Infosys" },
      NOW,
    );

    expect(await countEligible(db, ananya.id, ANYONE, NOW)).toBe(2);
    // The question she posts is still kept from all of them.
    const self = await findMember(db, ananya.id);
    if (self === null) throw new Error("Ananya is missing.");
    expect(await eligibleAnswerers(db, self, ANYONE, LATER)).toEqual([]);
  });
});

describe("an introduction is judged by the same rule", () => {
  it("is refused when their choices kept him from her question, in the one sentence used for every such reason", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { email: "ananya@example.com", employer: "Infosys" });
    const listed = await makeAnswerer(db);
    const colleague = await makeAnswerer(db, { employer: "Infosys", hideFromEmployer: true });
    await addToAvoidList(db, listed.id, ["ananya@example.com"], addDays(POSTED, -1));
    const question = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    // Written directly: neither could have answered through the product.
    const fromListed = await makeAnswer(db, question.id, listed.id, { createdAt: addHours(POSTED, 1) });
    const fromColleague = await makeAnswer(db, question.id, colleague.id, { createdAt: addHours(POSTED, 1) });

    for (const answer of [fromListed, fromColleague]) {
      expect(await keptApartOnQuestion(db, question.id, ananya.id, answer.answererId)).toBe(true);
      expect(await introduce(db, ananya.id, answer.id, "", NOW)).toEqual({
        ok: false,
        error: "blocked",
        message: CANNOT_MEET_MESSAGE,
      });
    }
  });

  it("goes ahead when an address or a tick was added by either of them after the question was posted", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { email: "ananya@example.com" });
    const rohit = await makeAnswerer(db, { email: "rohit@example.com" });
    const question = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    const answer = await makeAnswer(db, question.id, rohit.id, { createdAt: addHours(POSTED, 1) });

    await addToAvoidList(db, rohit.id, ["ananya@example.com"], NOW);
    await addToAvoidList(db, ananya.id, ["rohit@example.com"], NOW);
    await setPrivacyChoices(db, rohit.id, { ...NOTHING_TICKED, hideFromHomeState: true }, NOW);

    expect(await keptApartOnQuestion(db, question.id, ananya.id, rohit.id)).toBe(false);
    expect(await introduce(db, ananya.id, answer.id, "", LATER)).toMatchObject({ ok: true });
  });
});

describe("a profile is opened and closed by what happens on a question, and by blocks, never by a later choice", () => {
  it("leaves her view of his profile, and his Seen-by line, as they were when either changes a choice; a block ends both", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db, { email: "ananya@example.com" });
    const rohit = await makeAnswerer(db, { email: "rohit@example.com" });
    const question = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    await makeAnswer(db, question.id, rohit.id, { createdAt: addHours(POSTED, 1) });
    expect(await profileAccess(db, ananya.id, rohit.id, NOW)).toBe("full");
    const seen = await whoCanSeeMe(db, rohit.id, NOW);
    expect(seen).toHaveLength(1);

    await addToAvoidList(db, rohit.id, ["ananya@example.com"], NOW);
    await addToAvoidList(db, ananya.id, ["rohit@example.com"], NOW);
    await setPrivacyChoices(db, rohit.id, { ...NOTHING_TICKED, hideFromHomeState: true }, NOW);
    await setPrivacyChoices(db, ananya.id, { ...NOTHING_TICKED, hideFromHomeState: true }, NOW);

    expect(await profileAccess(db, ananya.id, rohit.id, LATER)).toBe("full");
    expect(await whoCanSeeMe(db, rohit.id, LATER)).toEqual(seen);

    await db.insert(blocks).values({ blockerId: rohit.id, blockedId: ananya.id, at: LATER });
    expect(await profileAccess(db, ananya.id, rohit.id, LATER)).toBe("none");
    expect(await whoCanSeeMe(db, rohit.id, LATER)).toEqual([]);
  });
});

describe("the record of a change of choices", () => {
  it("keeps the choices it replaced, with the employer only as a keyed hash of its key", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db, { employer: "Infosys Limited", hideFromEmployer: true });

    await setPrivacyChoices(db, rohit.id, { ...NOTHING_TICKED, hideFromHomeState: true, employer: "TCS" }, NOW);

    const [row] = await db.select().from(events).where(eq(events.type, "privacy_choices_set"));
    expect(row.meta).toEqual({
      hideFromCollege: false,
      hideFromEmployer: false,
      hideFromHomeState: true,
      before: {
        employerKey: employerKeyOf("Infosys"),
        hideFromCollege: false,
        hideFromEmployer: true,
        hideFromHomeState: false,
      },
    });
    expect(JSON.stringify(row.meta)).not.toMatch(/infosys|tcs|tata/i);
    expect(employerKeyOf("Infosys")).toBe(employerKeyOf("INFOSYS LTD."));
    expect(employerKeyOf("")).toBeNull();
  });
});

describe("her filters are applied to him as he was when the question reached him", () => {
  it("editing his languages or what he is looking for leaves the questions he is shown as they were", async () => {
    const db = await createTestDb();
    const speaksTamil = await makeAsker(db, { languages: ["Tamil"] });
    const wantsMarriage = await makeAsker(db);
    const rohit = await makeAnswerer(db, { languages: ["Tamil", "English"], intent: "marriage_soon" });
    const sharedLanguage = await makeQuestion(db, speaksTamil.id, { openedAt: POSTED, requireSharedLanguage: true });
    const marriageOnly = await makeQuestion(db, wantsMarriage.id, { openedAt: POSTED, intents: ["marriage_soon"] });
    const before = await shownTo(db, rohit.id, NOW);
    expect(before).toEqual([sharedLanguage.id, marriageOnly.id].sort());

    const edit = {
      aboutWeekend: "Long walks.",
      aboutSurprise: "I can fix a bicycle.",
      aboutLookingFor: "Someone kind.",
      roleTitle: "Engineer",
      showCollege: false,
    };
    expect((await updateProfile(db, rohit.id, { ...edit, languages: ["English"], intent: "open" }, NOW)).ok).toBe(true);

    expect(await shownTo(db, rohit.id, NOW)).toEqual(before);
    await expectChecksAgree(db, rohit.id, [sharedLanguage.id, marriageOnly.id], NOW);

    // A question posted afterwards is judged with what he has now.
    const next = await makeQuestion(db, (await makeAsker(db, { languages: ["Tamil"] })).id, {
      openedAt: LATER,
      requireSharedLanguage: true,
    });
    expect(await whyCannotAnswer(db, rohit.id, next.id, AFTER_LATER_DRAW)).toBe("not_eligible");
  });
});
