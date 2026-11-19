import { describe, expect, it } from "vitest";

import { ageBand, ageFrom, isCertainlyAdult } from "./age";
import { defaultAgeRange, isEligible, smallWorldClash, whyNotEligible, type PersonFacts, type WhoMayAnswer } from "./eligibility";
import { orgKey, sameOrg } from "./orgs";
import { describeAsker, listInWords } from "./stub";

const now = new Date("2026-11-20T12:00:00Z");

describe("age", () => {
  it("is the difference in years, and the adult check assumes the latest possible birthday", () => {
    expect(ageFrom(2001, now)).toBe(25);
    expect(isCertainlyAdult(2007, now)).toBe(true); // 19 by year, at least 18 for certain
    expect(isCertainlyAdult(2008, now)).toBe(false); // may still be 17
  });

  it("shows a four-year band instead of an exact age", () => {
    expect(ageBand(19)).toBe("18-19");
    expect(ageBand(24)).toBe("24-27");
    expect(ageBand(27)).toBe("24-27");
    expect(ageBand(28)).toBe("28-31");
  });
});

describe("the stub an answerer sees", () => {
  it("gives a gender word, an age band and a city, and nothing that identifies her", () => {
    expect(describeAsker({ gender: "woman", age: 25, cityName: "Bengaluru" })).toBe("A woman, 24-27, in Bengaluru.");
  });

  it("mentions languages only when they are passed in", () => {
    expect(describeAsker({ gender: "woman", age: 25, cityName: "Bengaluru", languages: ["Hindi", "English"] })).toBe(
      "A woman, 24-27, in Bengaluru. Speaks Hindi and English.",
    );
    expect(listInWords(["Hindi", "Kannada", "English"])).toBe("Hindi, Kannada and English");
  });
});

describe("comparing organisations", () => {
  it("treats the common spellings of one employer as the same", () => {
    expect(sameOrg("TCS", "Tata Consultancy Services")).toBe(true);
    expect(sameOrg("Infosys Limited", "infosys")).toBe(true);
    expect(sameOrg("HCL Technologies", "HCLTech")).toBe(true);
    expect(sameOrg("Infosys India Pvt. Ltd.", "Infosys")).toBe(true);
    expect(sameOrg("Wipro", "Infosys")).toBe(false);
  });

  it("never matches when a name is missing", () => {
    expect(orgKey("")).toBeNull();
    expect(sameOrg(null, null)).toBe(false);
    expect(sameOrg("Wipro", null)).toBe(false);
  });
});

describe("who may answer whose question", () => {
  const ananya: PersonFacts = {
    id: "ananya",
    gender: "woman",
    seeking: "men",
    age: 25,
    city: "bengaluru",
    intent: "long_term",
    languages: ["Hindi", "English"],
    homeState: "Uttar Pradesh",
    college: "KIET Ghaziabad",
    employer: "Infosys",
    hideFromCollege: false,
    hideFromEmployer: false,
    hideFromHomeState: false,
  };
  const rohit: PersonFacts = {
    id: "rohit",
    gender: "man",
    seeking: "women",
    age: 26,
    city: "bengaluru",
    intent: "long_term",
    languages: ["Odia", "Hindi", "English"],
    homeState: "Odisha",
    college: "Silicon Institute of Technology",
    employer: "TCS",
    hideFromCollege: false,
    hideFromEmployer: false,
    hideFromHomeState: false,
  };
  const anyone: WhoMayAnswer = { ...defaultAgeRange(25), intents: [], requireSharedLanguage: false, requireSameHomeState: false };

  it("starts a question with a range from a year younger to six years older", () => {
    expect(defaultAgeRange(25)).toEqual({ minAge: 24, maxAge: 31 });
    expect(defaultAgeRange(18)).toEqual({ minAge: 18, maxAge: 24 });
  });

  it("lets a compatible person in the same city answer", () => {
    expect(isEligible(rohit, ananya, anyone)).toBe(true);
  });

  it("gives the first reason when someone may not answer", () => {
    expect(whyNotEligible({ ...rohit, seeking: "men" }, ananya, anyone)).toBe("not_compatible");
    expect(whyNotEligible({ ...rohit, city: "pune" }, ananya, anyone)).toBe("different_city");
    expect(whyNotEligible({ ...rohit, age: 34 }, ananya, anyone)).toBe("age");
    expect(whyNotEligible(rohit, ananya, { ...anyone, intents: ["marriage_soon"] })).toBe("intent");
    expect(whyNotEligible({ ...rohit, languages: ["Odia"] }, ananya, { ...anyone, requireSharedLanguage: true })).toBe("language");
    expect(whyNotEligible(rohit, ananya, { ...anyone, requireSameHomeState: true })).toBe("home_state");
    expect(whyNotEligible(ananya, ananya, anyone)).toBe("not_compatible");
  });

  it("keeps apart people who share a college, employer or home state when either has asked for that", () => {
    const colleague = { ...rohit, employer: "Infosys Ltd" };
    expect(smallWorldClash(colleague, ananya)).toBe(false);
    expect(smallWorldClash(colleague, { ...ananya, hideFromEmployer: true })).toBe(true);
    // The rule works in both directions: his choice hides him from her too.
    expect(smallWorldClash({ ...colleague, hideFromEmployer: true }, ananya)).toBe(true);
    expect(whyNotEligible(colleague, { ...ananya, hideFromEmployer: true }, anyone)).toBe("small_world");

    const fromHerState = { ...rohit, homeState: "Uttar Pradesh" };
    expect(smallWorldClash(fromHerState, { ...ananya, hideFromHomeState: true })).toBe(true);
    const fromHerCollege = { ...rohit, college: "KIET Ghaziabad" };
    expect(smallWorldClash(fromHerCollege, { ...ananya, hideFromCollege: true })).toBe(true);
  });
});
