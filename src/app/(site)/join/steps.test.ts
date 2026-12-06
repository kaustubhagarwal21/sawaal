import { describe, expect, it } from "vitest";

import { isCertainlyAdult } from "@/lib/age";

import { NOW } from "../../../../test/factories";
import { JOIN_STEPS, latestAdultBirthYear, whereInJoining, type JoinFacts } from "./steps";

const LINES = {
  aboutWeekend: "Saturday is laundry and a long call home.",
  aboutSurprise: "I can fix a ceiling fan regulator.",
  aboutLookingFor: "Someone kind who asks a second question.",
};

/** Someone who has done every step but the declaration. Each test changes what it is about. */
function facts(change: { account?: JoinFacts["account"]; member?: Partial<NonNullable<JoinFacts["member"]>> | null; privacyChoicesSent?: boolean } = {}): JoinFacts {
  const member =
    change.member === null
      ? null
      : { status: "onboarding" as const, verification: "elitmus" as const, ...LINES, ...change.member };
  return {
    account: change.account === undefined ? { role: "member" } : change.account,
    member,
    privacyChoicesSent: change.privacyChoicesSent ?? true,
  };
}

describe("where a person is in joining", () => {
  it("starts with making an account when nobody is signed in", () => {
    expect(whereInJoining(facts({ account: null, member: null, privacyChoicesSent: false }))).toBe("account");
  });

  it("sends the founder's account away, since it runs the product and never joins it", () => {
    expect(whereInJoining(facts({ account: { role: "founder" }, member: null, privacyChoicesSent: false }))).toBe("founder");
  });

  it("asks about you once there is an account but no member yet", () => {
    expect(whereInJoining(facts({ member: null, privacyChoicesSent: false }))).toBe("about");
  });

  it("asks who you are next, before anything else, while you are not verified", () => {
    // The later steps are all done here, and still the check comes first.
    expect(whereInJoining(facts({ member: { verification: "none" } }))).toBe("verify");
  });

  it.each(["elitmus", "invited"] as const)("counts the %s check as verified and moves on to the profile", (verification) => {
    expect(whereInJoining(facts({ member: { verification, aboutWeekend: "" } }))).toBe("profile");
  });

  it.each(["aboutWeekend", "aboutSurprise", "aboutLookingFor"] as const)(
    "stays on the profile while the %s line is empty or only spaces",
    (line) => {
      expect(whereInJoining(facts({ member: { [line]: "" } }))).toBe("profile");
      expect(whereInJoining(facts({ member: { [line]: "  \n " } }))).toBe("profile");
    },
  );

  it("asks for the privacy choices once the three lines are written", () => {
    expect(whereInJoining(facts({ privacyChoicesSent: false }))).toBe("privacy");
  });

  it("moves on to the declaration once the privacy choices have been sent, even with nothing ticked", () => {
    expect(whereInJoining(facts({ privacyChoicesSent: true }))).toBe("declaration");
  });

  it.each(["active", "paused", "suspended"] as const)(
    "counts a member who is %s as finished, whatever else is missing",
    (status) => {
      const missingEverything = facts({
        member: { status, verification: "none", aboutWeekend: "" },
        privacyChoicesSent: false,
      });
      expect(whereInJoining(missingEverything)).toBe("finished");
    },
  );
});

describe("the list of steps", () => {
  it("runs from the account to the declaration, with each step once", () => {
    const ids = JOIN_STEPS.map((step) => step.id);
    expect(ids).toEqual(["account", "about", "verify", "profile", "privacy", "declaration"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has a title for every step", () => {
    for (const step of JOIN_STEPS) expect(step.title.trim().length).toBeGreaterThan(0);
  });
});

describe("the latest year of birth the form accepts", () => {
  it("is the last year in which someone is certainly an adult today", () => {
    const year = latestAdultBirthYear(NOW);

    expect(isCertainlyAdult(year, NOW)).toBe(true);
    expect(isCertainlyAdult(year + 1, NOW)).toBe(false);
    // In November 2026, someone born in 2007 is eighteen whatever their birthday.
    expect(year).toBe(2007);
  });

  it("moves on with the calendar year", () => {
    expect(latestAdultBirthYear(new Date("2027-01-01T00:00:00Z"))).toBe(2008);
  });
});
