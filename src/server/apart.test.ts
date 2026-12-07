import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { and, asc, eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { ANSWERS_PER_QUESTION, FAIR_DRAW_HOURS, QUESTION_OPEN_DAYS } from "@/config/rules";
import type { Db } from "@/db";
import { avoidList, blocks, events, members, questions } from "@/db/schema";
import type { WhoMayAnswer } from "@/lib/eligibility";
import { addDays, addHours } from "@/lib/time";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeQuestion } from "../../test/factories";
import { createTestDb } from "../../test/test-db";
import { deleteMyAccount } from "./account";
import { collegeKeyOf, employerKeyOf, keptApartOnQuestion } from "./apart";
import { addToAvoidList, avoidListSize, clearAvoidList } from "./avoid";
import { recordConsent, withdrawConsent } from "./consents";
import { countEligible, eligibleAnswerers, openQuestionsFor, whyCannotAnswer } from "./eligibility";
import { findMember } from "./facts";
import { CANNOT_MEET_MESSAGE, introduce } from "./introductions";
import { setPrivacyChoices, startMembership, updateProfile, type PrivacyChoices } from "./members";
import { closeQuestion } from "./questions";
import { importFromElitmus } from "./verification";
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

/** Everything he can find out about these questions by looking: which he is shown, and what each answer attempt would meet. */
async function whatHeSees(db: Db, answererId: string, questionIds: string[], at: Date) {
  return {
    shown: await shownTo(db, answererId, at),
    refusals: await Promise.all(questionIds.map((questionId) => whyCannotAnswer(db, answererId, questionId, at))),
  };
}

const RV = "RV College of Engineering";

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

describe("an asker cannot clear her avoid list while her question is open", () => {
  it("refuses her in the same words whoever she listed, and her question stays kept from the man she listed", async () => {
    // Two worlds that differ only in whom she listed.
    const results = [];
    for (const listed of ["ex@example.com", "nobody-here@example.com"]) {
      const db = await createTestDb();
      const ananya = await makeAsker(db);
      const ex = await makeAnswerer(db, { email: "ex@example.com" });
      await addToAvoidList(db, ananya.id, [listed], addDays(POSTED, -1));
      const question = await makeQuestion(db, ananya.id, { openedAt: POSTED });
      const before = await whatHeSees(db, ex.id, [question.id], NOW);

      results.push(await clearAvoidList(db, ananya.id, NOW));

      expect(await whatHeSees(db, ex.id, [question.id], NOW)).toEqual(before);
      expect(await avoidListSize(db, ananya.id)).toBe(1);
      expect(await db.select().from(events)).toEqual([]);
    }
    expect(results[0]).toMatchObject({ ok: false, error: "question_open" });
    expect(results[1]).toEqual(results[0]);
  });

  it("refuses her while her question has all its answers and its days are not over, because a place opens again if an answer is removed", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await addToAvoidList(db, ananya.id, ["ex@example.com"], addDays(POSTED, -1));
    const question = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    for (let written = 0; written < ANSWERS_PER_QUESTION; written += 1) {
      await makeAnswer(db, question.id, (await makeAnswerer(db)).id, { createdAt: addHours(POSTED, 1) });
    }

    expect(await clearAvoidList(db, ananya.id, NOW)).toMatchObject({ ok: false, error: "question_open" });
  });

  it("lets her clear it once she has closed her question; the next question she posts reaches the man she had listed", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const ex = await makeAnswerer(db, { email: "ex@example.com" });
    await addToAvoidList(db, ananya.id, ["ex@example.com"], addDays(POSTED, -1));
    const question = await makeQuestion(db, ananya.id, { openedAt: POSTED });

    expect((await closeQuestion(db, ananya.id, question.id, NOW)).ok).toBe(true);
    expect(await clearAvoidList(db, ananya.id, NOW)).toEqual({ ok: true });

    expect(await avoidListSize(db, ananya.id)).toBe(0);
    const self = await findMember(db, ananya.id);
    if (self === null) throw new Error("Ananya is missing.");
    expect((await eligibleAnswerers(db, self, ANYONE, LATER)).map((member) => member.userId)).toEqual([ex.id]);
  });

  it("lets her clear it once her question's days are over, although it is still marked open", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await addToAvoidList(db, ananya.id, ["ex@example.com"], addDays(POSTED, -1));
    await makeQuestion(db, ananya.id, { openedAt: POSTED });
    const over = addDays(POSTED, QUESTION_OPEN_DAYS);

    expect(await clearAvoidList(db, ananya.id, addHours(over, -1))).toMatchObject({ ok: false, error: "question_open" });
    expect(await clearAvoidList(db, ananya.id, over)).toEqual({ ok: true });
    expect(await avoidListSize(db, ananya.id)).toBe(0);
  });

  it("still lets her add to it while her question is open, for the questions she posts next", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await makeQuestion(db, ananya.id, { openedAt: POSTED });

    expect(await addToAvoidList(db, ananya.id, ["ex@example.com"], NOW)).toBe(1);
  });

  it("lets her clear addresses that were all added after her question was posted, since they never applied to it", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    const ex = await makeAnswerer(db, { email: "ex@example.com" });
    const question = await makeQuestion(db, ananya.id, { openedAt: POSTED });
    await addToAvoidList(db, ananya.id, ["ex@example.com"], NOW);
    const before = await whatHeSees(db, ex.id, [question.id], LATER);

    expect(await clearAvoidList(db, ananya.id, LATER)).toEqual({ ok: true });

    expect(await whatHeSees(db, ex.id, [question.id], LATER)).toEqual(before);
    // One address from before the question is enough to guard it.
    await addToAvoidList(db, ananya.id, ["ex@example.com"], addDays(POSTED, -1));
    expect(await clearAvoidList(db, ananya.id, LATER)).toMatchObject({ ok: false, error: "question_open" });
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
  it("leaves her view of his profile, and his Seen-by line, as they were when either changes a choice; a block ends her view", async () => {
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
    // His line does not name her, so it stays as it was. If it went, a block between him and someone he knows by
    // name would tell him whether this question was hers (see the two worlds in visibility.test.ts).
    expect(await whoCanSeeMe(db, rohit.id, LATER)).toEqual(seen);
  });
});

describe("the record of a change of choices", () => {
  it("keeps the choices it replaced, with the college and the employer only as keyed hashes of their keys", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db, { college: RV, employer: "Infosys Limited", hideFromEmployer: true });

    await setPrivacyChoices(db, rohit.id, { ...NOTHING_TICKED, hideFromHomeState: true, employer: "TCS" }, NOW);

    const [row] = await db.select().from(events).where(eq(events.type, "privacy_choices_set"));
    expect(row.meta).toEqual({
      hideFromCollege: false,
      hideFromEmployer: false,
      hideFromHomeState: true,
      before: {
        collegeKey: collegeKeyOf(RV),
        employerKey: employerKeyOf("Infosys"),
        hideFromCollege: false,
        hideFromEmployer: true,
        hideFromHomeState: false,
      },
    });
    expect(JSON.stringify(row.meta)).not.toMatch(/infosys|tcs|tata|RV College|Engineering/i);
    expect(employerKeyOf("Infosys")).toBe(employerKeyOf("INFOSYS LTD."));
    expect(employerKeyOf("")).toBeNull();
    expect(collegeKeyOf("R.V. College of Engineering")).toBe(collegeKeyOf(RV));
    // Made the same way, but never equal: a college is not compared with an employer.
    expect(collegeKeyOf(RV)).not.toBe(employerKeyOf(RV));
    expect(collegeKeyOf(null)).toBeNull();
  });
});

describe("withdrawing the college consent is a change of choices like any other", () => {
  it.each([
    ["she is from his college and keeps apart from it", { college: RV, hideFromCollege: true }, {}],
    ["she is from his college and he keeps apart from it", { college: RV }, { hideFromCollege: true }],
    ["she is from his college and neither keeps apart from it", { college: RV }, {}],
    ["she is from another college", { college: "BMS College of Engineering", hideFromCollege: true }, { hideFromCollege: true }],
  ] as const)("he withdraws while %s: every question he is shown or refused stays as it was", async (_, her, his) => {
    // Each case is one world; whoever the asker is, his withdrawal must change nothing he can see.
    const db = await createTestDb();
    const priya = await makeAsker(db, her);
    const meera = await makeAsker(db);
    const rohit = await makeAnswerer(db, { college: RV, ...his });
    const ids = [
      (await makeQuestion(db, priya.id, { openedAt: POSTED })).id,
      (await makeQuestion(db, meera.id, { openedAt: POSTED })).id,
    ];
    const before = await whatHeSees(db, rohit.id, ids, NOW);

    expect(await withdrawConsent(db, rohit.id, "import:college", NOW)).toEqual({ paused: false });

    expect(await whatHeSees(db, rohit.id, ids, NOW)).toEqual(before);
    await expectChecksAgree(db, rohit.id, ids, LATER);
  });

  it("she withdraws: her open question stays kept from the classmates it was kept from, in every check and in an introduction", async () => {
    const db = await createTestDb();
    const priya = await makeAsker(db, { college: RV, hideFromCollege: true });
    const rohit = await makeAnswerer(db, { college: RV });
    const karthik = await makeAnswerer(db, { college: RV });
    const question = await makeQuestion(db, priya.id, { openedAt: POSTED });
    // Written directly: he could never have answered through the product.
    const fromKarthik = await makeAnswer(db, question.id, karthik.id, { createdAt: addHours(POSTED, 1) });
    expect(await shownTo(db, rohit.id, NOW)).toEqual([]);

    expect(await withdrawConsent(db, priya.id, "import:college", NOW)).toEqual({ paused: false });

    expect(await shownTo(db, rohit.id, LATER)).toEqual([]);
    expect(await whyCannotAnswer(db, rohit.id, question.id, LATER)).toBe("not_eligible");
    expect(await keptApartOnQuestion(db, question.id, priya.id, karthik.id)).toBe(true);
    expect(await introduce(db, priya.id, fromKarthik.id, "", LATER)).toEqual({
      ok: false,
      error: "blocked",
      message: CANNOT_MEET_MESSAGE,
    });

    // A question she posts afterwards is judged without the college she withdrew.
    const self = await findMember(db, priya.id);
    if (self === null) throw new Error("Priya is missing.");
    const reached = (await eligibleAnswerers(db, self, ANYONE, LATER)).map((member) => member.userId);
    expect(reached.sort()).toEqual([rohit.id, karthik.id].sort());
  });

  it("judges a question posted after he withdraws without the college he withdrew", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db, { college: RV, hideFromCollege: true });
    await withdrawConsent(db, rohit.id, "import:college", NOW);

    const classmate = await makeAsker(db, { college: RV, hideFromCollege: true });
    const next = await makeQuestion(db, classmate.id, { openedAt: LATER });
    expect(await shownTo(db, rohit.id, AFTER_LATER_DRAW)).toEqual([next.id]);
  });

  it("records what it replaced in the same record as any change of choices, with the college only as a keyed hash", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db, {
      college: RV,
      showCollege: true,
      hideFromCollege: true,
      employer: "Infosys",
      hideFromHomeState: true,
    });

    await withdrawConsent(db, rohit.id, "import:college", NOW);

    const recorded = await db.select().from(events).where(eq(events.type, "privacy_choices_set"));
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ userId: rohit.id, at: NOW });
    expect(recorded[0].meta).toEqual({
      hideFromCollege: false,
      hideFromEmployer: false,
      hideFromHomeState: true,
      collegeWithdrawn: true,
      before: {
        collegeKey: collegeKeyOf(RV),
        employerKey: employerKeyOf("Infosys"),
        hideFromCollege: true,
        hideFromEmployer: false,
        hideFromHomeState: true,
      },
    });
    expect(JSON.stringify(recorded[0].meta)).not.toMatch(/RV College|Engineering|Infosys/i);
  });

  it("reads a record written before records kept the college: its ticks count, and the college comes from the next record that kept one", async () => {
    const db = await createTestDb();
    const priya = await makeAsker(db, { college: RV });
    const rohit = await makeAnswerer(db, { college: RV, hideFromCollege: true });
    const question = await makeQuestion(db, priya.id, { openedAt: POSTED });
    // An untick saved before the college was kept in records: its record says nothing about the college.
    await db.update(members).set({ hideFromCollege: false }).where(eq(members.userId, rohit.id));
    await db.insert(events).values({
      type: "privacy_choices_set",
      userId: rohit.id,
      at: addHours(POSTED, 1),
      meta: {
        ...NOTHING_TICKED,
        before: { employerKey: null, hideFromCollege: true, hideFromEmployer: false, hideFromHomeState: false },
      },
    });
    expect(await shownTo(db, rohit.id, NOW)).toEqual([]);

    await withdrawConsent(db, rohit.id, "import:college", NOW);

    expect(await shownTo(db, rohit.id, NOW)).toEqual([]);
    expect(await whyCannotAnswer(db, rohit.id, question.id, NOW)).toBe("not_eligible");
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

describe("an open question is judged by her profile as it was when she posted it, and by his age then", () => {
  const EDIT = {
    aboutWeekend: "Long walks.",
    aboutSurprise: "I can fix a bicycle.",
    aboutLookingFor: "Someone kind.",
    roleTitle: "Engineer",
    showCollege: false,
  };

  /**
   * Everything he can find out about these questions by looking, in a form
   * two worlds can be compared in: each question he is shown, by its place in
   * `questionIds`, with its stub, and what each answer attempt would meet.
   */
  async function whatHeIsTold(db: Db, answererId: string, questionIds: string[], at: Date) {
    const shown = (await openQuestionsFor(db, answererId, at))
      .map((item) => ({ question: questionIds.indexOf(item.questionId), stub: item.stub }))
      .sort((a, b) => a.question - b.question);
    const refusals = await Promise.all(questionIds.map((questionId) => whyCannotAnswer(db, answererId, questionId, at)));
    return { shown, refusals };
  }

  it("her editing her languages changes nothing he is told, whether the open question is hers or a stranger's", async () => {
    const worlds = [];
    for (const hersIsTheQuestion of [true, false]) {
      const db = await createTestDb();
      const priya = await makeAsker(db, { languages: ["English", "Hindi"] });
      const stranger = await makeAsker(db, { languages: ["English", "Hindi"] });
      const rohit = await makeAnswerer(db, { languages: ["English", "Kannada"] });
      const [showsHerLanguages, other] = hersIsTheQuestion ? [priya, stranger] : [stranger, priya];
      const ids = [
        (await makeQuestion(db, showsHerLanguages.id, { openedAt: POSTED, showLanguagesInStub: true })).id,
        (await makeQuestion(db, other.id, { openedAt: addHours(POSTED, -48) })).id,
      ];
      const before = await whatHeIsTold(db, rohit.id, ids, NOW);
      expect(before.shown.map((item) => item.question)).toEqual([0, 1]);

      expect((await updateProfile(db, priya.id, { ...EDIT, languages: ["English", "Hindi", "Kannada"] }, NOW)).ok).toBe(
        true,
      );

      const after = await whatHeIsTold(db, rohit.id, ids, LATER);
      expect(after).toEqual(before);
      worlds.push(after);
    }
    expect(worlds[0]).toEqual(worlds[1]);
  });

  it("a language she drops or adds neither takes her open question from a man it reached nor brings it to one her filter kept it from", async () => {
    const db = await createTestDb();
    const priya = await makeAsker(db, { languages: ["English", "Kannada"] });
    const rohit = await makeAnswerer(db, { languages: ["Kannada"] });
    const imran = await makeAnswerer(db, { languages: ["Tamil"] });
    const question = await makeQuestion(db, priya.id, { openedAt: POSTED, requireSharedLanguage: true });
    const both = async (at: Date) => ({
      rohit: await whatHeIsTold(db, rohit.id, [question.id], at),
      imran: await whatHeIsTold(db, imran.id, [question.id], at),
    });
    const before = await both(NOW);
    expect(before.rohit.refusals).toEqual([null]);
    expect(before.imran.refusals).toEqual(["not_eligible"]);

    // She drops the language she shares with Rohit and adds Imran's.
    expect((await updateProfile(db, priya.id, { ...EDIT, languages: ["English", "Tamil"] }, NOW)).ok).toBe(true);

    expect(await both(LATER)).toEqual(before);
    // A question she posts afterwards is judged with what she has now.
    const next = await makeQuestion(db, priya.id, { openedAt: LATER, requireSharedLanguage: true });
    expect(await whyCannotAnswer(db, rohit.id, next.id, AFTER_LATER_DRAW)).toBe("not_eligible");
    expect(await whyCannotAnswer(db, imran.id, next.id, AFTER_LATER_DRAW)).toBeNull();
    await expectChecksAgree(db, rohit.id, [question.id, next.id], AFTER_LATER_DRAW);
    await expectChecksAgree(db, imran.id, [question.id, next.id], AFTER_LATER_DRAW);
  });

  it("a question at the edge of her age range neither appears nor disappears for him at the new year", async () => {
    const db = await createTestDb();
    const posted = new Date("2026-12-30T12:00:00Z");
    const beforeNewYear = new Date("2026-12-31T23:00:00Z");
    const afterNewYear = new Date("2027-01-01T01:00:00Z");
    const priya = await makeAsker(db);
    // Ages come from the year of birth: Rohit is 26 in 2026 and 27 from New
    // Year's Day; Imran is 23, then 24.
    const rohit = await makeAnswerer(db, { birthYear: 2000 });
    const imran = await makeAnswerer(db, { birthYear: 2003 });
    const upTo26 = await makeQuestion(db, priya.id, { openedAt: posted, minAge: 20, maxAge: 26 });
    const from24 = await makeQuestion(db, priya.id, { openedAt: posted, minAge: 24, maxAge: 31 });
    const ids = [upTo26.id, from24.id];

    const rohitBefore = await whatHeIsTold(db, rohit.id, ids, beforeNewYear);
    const imranBefore = await whatHeIsTold(db, imran.id, ids, beforeNewYear);
    expect(rohitBefore.refusals).toEqual([null, null]);
    expect(imranBefore.refusals).toEqual([null, "not_eligible"]);

    expect(await whatHeIsTold(db, rohit.id, ids, afterNewYear)).toEqual(rohitBefore);
    expect(await whatHeIsTold(db, imran.id, ids, afterNewYear)).toEqual(imranBefore);

    // A question posted in the new year is judged with the age he has then.
    const next = await makeQuestion(db, priya.id, { openedAt: afterNewYear, minAge: 24, maxAge: 26 });
    const afterItsDraw = addHours(afterNewYear, FAIR_DRAW_HOURS + 1);
    expect(await whyCannotAnswer(db, rohit.id, next.id, afterItsDraw)).toBe("not_eligible");
    expect(await whyCannotAnswer(db, imran.id, next.id, afterItsDraw)).toBeNull();
    await expectChecksAgree(db, rohit.id, [...ids, next.id], afterItsDraw);
    await expectChecksAgree(db, imran.id, [...ids, next.id], afterItsDraw);
  });
});

// ------------------------------------------- every write to what the rule reads

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * What the judge reads, table by table: a member's choices and the facts her
 * filters look at, the avoid list, and the addresses a person is known by.
 * Deleting a whole account (users) or profile (members) counts as a write.
 */
const READ_BY_THE_RULE: Record<string, readonly string[] | "every column"> = {
  members: ["college", "employer", "homeState", "hideFromCollege", "hideFromEmployer", "hideFromHomeState", "languages", "intent"],
  avoidList: "every column",
  users: ["email"],
  elitmusDirectory: ["email", "claimedBy"],
};

/** The product's own source files: not its tests, and not the demo, which apart.ts names as outside the list. */
function productFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return full === path.join(ROOT, "src", "demo") ? [] : productFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** The text between the bracket that opens at `open` and the one that closes it, skipping brackets inside strings. */
function bracketed(text: string, open: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let at = open; at < text.length; at += 1) {
    const char = text[at];
    if (quote !== null) {
      if (char === "\\") at += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, at);
    }
  }
  throw new Error("A bracket is never closed.");
}

/**
 * Every statement in the product's code that writes what the judge reads, as
 * "file: insert members (fields)". It reads the source rather than running
 * it, so a write added anywhere later shows up here until it is recorded and
 * listed.
 */
function writesToWhatTheRuleReads(): string[] {
  const found: string[] = [];
  for (const file of productFiles(path.join(ROOT, "src"))) {
    const text = readFileSync(file, "utf8");
    const where = path.relative(ROOT, file).split(path.sep).join("/");
    for (const match of text.matchAll(/\.(insert|update|delete)\((members|avoidList|users|elitmusDirectory)\)/g)) {
      const [, verb, table] = match;
      const read = READ_BY_THE_RULE[table];
      if (verb === "delete" || read === "every column") {
        found.push(`${where}: ${verb} ${table}`);
        continue;
      }
      const after = text.slice(match.index + match[0].length);
      const call = /^\s*\.(set|values)\(/.exec(after);
      if (call === null) throw new Error(`${where}: cannot find what "${match[0]}" writes.`);
      const written = bracketed(after, call[0].length - 1);
      const fields = read.filter((field) => new RegExp(`(?:^|[{,(])\\s*${field}\\s*(?=[:,})]|$)`).test(written));
      if (fields.length > 0) found.push(`${where}: ${verb} ${table} (${[...fields].sort().join(", ")})`);
    }
  }
  return found.sort();
}

/** The records the judge reads for one member, oldest first, with what each says it replaced. */
async function recordsOf(db: Db, userId: string) {
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.userId, userId),
        inArray(events.type, ["privacy_choices_set", "profile_updated", "avoid_list_cleared"]),
      ),
    )
    .orderBy(asc(events.id));
  return rows.map((row) => ({ type: row.type, at: row.at, before: (row.meta as { before?: unknown } | null)?.before }));
}

describe("every place that writes what the rule reads", () => {
  it("is one of the places apart.ts lists, each of which is tested below", () => {
    expect(writesToWhatTheRuleReads()).toEqual(
      [
        // createAccount: the sign-in address, written once and never changed.
        "src/server/auth/accounts.ts: insert users (email)",
        // deleteMyAccount: the account goes, with its list and its questions.
        "src/server/account.ts: delete users",
        // addToAvoidList and clearAvoidList.
        "src/server/avoid.ts: insert avoidList",
        "src/server/avoid.ts: delete avoidList",
        // withdrawConsent.
        "src/server/consents.ts: update members (college, hideFromCollege)",
        // startMembership, updateProfile and setPrivacyChoices.
        "src/server/members.ts: insert members (employer, homeState, intent, languages)",
        "src/server/members.ts: update members (intent, languages)",
        "src/server/members.ts: update members (employer, hideFromCollege, hideFromEmployer, hideFromHomeState)",
        // importFromElitmus.
        "src/server/verification.ts: update elitmusDirectory (claimedBy)",
        "src/server/verification.ts: update members (college)",
      ].sort(),
    );
  });

  it("setPrivacyChoices records the ticks, the employer and the college it replaced", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db, { college: RV, employer: "Infosys", hideFromEmployer: true });

    await setPrivacyChoices(db, rohit.id, { ...NOTHING_TICKED, hideFromHomeState: true, employer: "" }, NOW);

    expect(await recordsOf(db, rohit.id)).toEqual([
      {
        type: "privacy_choices_set",
        at: NOW,
        before: { collegeKey: collegeKeyOf(RV), employerKey: employerKeyOf("Infosys"), ...NOTHING_TICKED, hideFromEmployer: true },
      },
    ]);
  });

  it("withdrawConsent records the college and the tick it removed", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db, { college: RV, hideFromCollege: true });

    await withdrawConsent(db, rohit.id, "import:college", NOW);

    expect(await recordsOf(db, rohit.id)).toEqual([
      {
        type: "privacy_choices_set",
        at: NOW,
        before: { collegeKey: collegeKeyOf(RV), employerKey: null, ...NOTHING_TICKED, hideFromCollege: true },
      },
    ]);
  });

  it("updateProfile records the languages and intent it replaced", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db, { languages: ["Tamil", "English"], intent: "marriage_soon" });
    const edit = {
      aboutWeekend: "Long walks.",
      aboutSurprise: "I can fix a bicycle.",
      aboutLookingFor: "Someone kind.",
      roleTitle: "Engineer",
      showCollege: false,
    };

    expect((await updateProfile(db, rohit.id, { ...edit, languages: ["English"], intent: "open" }, NOW)).ok).toBe(true);

    expect(await recordsOf(db, rohit.id)).toEqual([
      { type: "profile_updated", at: NOW, before: { languages: ["Tamil", "English"], intent: "marriage_soon" } },
    ]);
  });

  it("startMembership writes the home state, employer, languages and intent when joining starts, and never again", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db, { homeState: "Kerala", employer: "Infosys" });
    await recordConsent(db, rohit.id, "process:gender_and_seeking", true, NOW);
    const before = await findMember(db, rohit.id);

    const again = await startMembership(
      db,
      rohit.id,
      {
        gender: "man",
        seeking: "women",
        birthYear: 2000,
        city: "bengaluru",
        homeState: "Goa",
        languages: ["Hindi"],
        intent: "open",
        employer: "TCS",
      },
      NOW,
    );

    expect(again).toMatchObject({ ok: false, error: "already_started" });
    expect(await findMember(db, rohit.id)).toEqual(before);
  });

  it("importFromElitmus brings the college and the eLitmus address across only while joining", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const before = await findMember(db, rohit.id);

    const imported = await importFromElitmus(
      db,
      rohit.id,
      { candidateId: "1234567", email: rohit.email, code: "000000", items: ["import:college"] },
      NOW,
    );

    expect(imported).toMatchObject({ ok: false, error: "no_membership" });
    expect(await findMember(db, rohit.id)).toEqual(before);
  });

  it("addToAvoidList dates each address with the moment it was added", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);

    await addToAvoidList(db, ananya.id, ["ex@example.com"], NOW);

    const [row] = await db.select().from(avoidList);
    expect(row.createdAt).toEqual(NOW);
  });

  it("clearAvoidList records the moment he cleared his list, and refuses hers while her question is open", async () => {
    const db = await createTestDb();
    const rohit = await makeAnswerer(db);
    const ananya = await makeAsker(db);
    await addToAvoidList(db, rohit.id, ["ex@example.com"], addDays(NOW, -1));
    await addToAvoidList(db, ananya.id, ["ex@example.com"], addDays(POSTED, -1));
    await makeQuestion(db, ananya.id, { openedAt: POSTED });

    expect(await clearAvoidList(db, rohit.id, NOW)).toEqual({ ok: true });
    expect(await clearAvoidList(db, ananya.id, NOW)).toMatchObject({ ok: false, error: "question_open" });

    expect(await recordsOf(db, rohit.id)).toEqual([{ type: "avoid_list_cleared", at: NOW, before: undefined }]);
    expect(await recordsOf(db, ananya.id)).toEqual([]);
  });

  it("deleteMyAccount takes the avoid list, and every question of the account, with the account", async () => {
    const db = await createTestDb();
    const ananya = await makeAsker(db);
    await addToAvoidList(db, ananya.id, ["ex@example.com"], addDays(POSTED, -1));
    await makeQuestion(db, ananya.id, { openedAt: POSTED });

    expect((await deleteMyAccount(db, ananya.id, NOW)).ok).toBe(true);

    expect(await db.select().from(avoidList)).toEqual([]);
    expect(await db.select().from(questions)).toEqual([]);
  });
});
