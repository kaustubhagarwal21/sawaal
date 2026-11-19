import { describe, expect, it } from "vitest";

import { HOME_STATES, INTENTS, LANGUAGES } from "@/config/options";
import { findContactDetails } from "@/lib/text-checks";

import {
  ABOUT_LOOKING_FOR,
  ABOUT_SURPRISE,
  ABOUT_WEEKEND,
  BRANCHES,
  COLLEGES,
  EMPLOYERS,
  MEN_NAMES,
  ROLES_ANY,
  ROLES_EARLY,
  ROLES_SENIOR,
  STATE_PROFILES,
  WOMEN_NAMES,
} from "./city-data";
import { generateCity, type GeneratedMember } from "./generate-city";
import { createRandom } from "./random";

/** The city the demo is seeded with: about four answerers to every asker. */
const DEMO = { city: "bengaluru", askers: 60, answerers: 258, waiting: 18, seed: 2026, year: 2026 };

const city = generateCity(DEMO);
const askers = city.filter((member) => member.role === "asker");
const answerers = city.filter((member) => member.role === "answerer");

/** Subjects the demo's invented text must stay away from. */
const FORBIDDEN_WORDS =
  /\b(caste|religion|religious|salary|salaries|ctc|lpa|beer|wine|whisky|drunk|drinks?|pub|sex|sexy)\b/i;

/** Every piece of free text on a member. The email is left out: it is an address by design. */
function textsOf(member: GeneratedMember): string[] {
  return [
    member.firstName,
    member.roleTitle,
    member.employer,
    member.college,
    member.degree,
    member.aboutWeekend,
    member.aboutSurprise,
    member.aboutLookingFor,
  ];
}

function share(members: GeneratedMember[], test: (member: GeneratedMember) => boolean): number {
  return members.filter(test).length / members.length;
}

describe("the seeded random number generator", () => {
  it("gives the same sequence for the same seed and a different one for another seed", () => {
    const first = createRandom(7);
    const second = createRandom(7);
    const other = createRandom(8);
    const sequence = Array.from({ length: 20 }, () => first.next());
    expect(Array.from({ length: 20 }, () => second.next())).toEqual(sequence);
    expect(Array.from({ length: 20 }, () => other.next())).not.toEqual(sequence);
  });

  it("stays at or above 0 and below 1", () => {
    const random = createRandom(1);
    for (let index = 0; index < 2000; index += 1) {
      const value = random.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("picks whole numbers across the full range, both ends included", () => {
    const random = createRandom(3);
    const seen = new Set(Array.from({ length: 500 }, () => random.int(2, 5)));
    expect([...seen].sort()).toEqual([2, 3, 4, 5]);
  });

  it("picks every item of a list sooner or later, and refuses an empty list", () => {
    const random = createRandom(4);
    const seen = new Set(Array.from({ length: 200 }, () => random.pick(["a", "b", "c"])));
    expect(seen.size).toBe(3);
    expect(() => random.pick([])).toThrow();
  });

  it("follows the weights when picking by weight", () => {
    const random = createRandom(5);
    const picks = Array.from({ length: 4000 }, () =>
      random.pickWeighted([
        ["common", 3],
        ["rare", 1],
        ["never", 0],
      ] as const),
    );
    const common = picks.filter((pick) => pick === "common").length / picks.length;
    expect(common).toBeGreaterThan(0.7);
    expect(common).toBeLessThan(0.8);
    expect(picks).not.toContain("never");
    expect(() => random.pickWeighted([])).toThrow();
  });

  it("answers a chance at about the stated rate", () => {
    const random = createRandom(6);
    const yes = Array.from({ length: 4000 }, () => random.chance(0.25)).filter(Boolean).length / 4000;
    expect(yes).toBeGreaterThan(0.21);
    expect(yes).toBeLessThan(0.29);
    expect(random.chance(0)).toBe(false);
    expect(random.chance(1)).toBe(true);
  });

  it("shuffles into a new order without losing anything or touching the original", () => {
    const original = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const shuffled = createRandom(9).shuffle(original);
    expect(original).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(shuffled).not.toEqual(original);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(original);
    expect(createRandom(9).shuffle(original)).toEqual(shuffled);
  });
});

describe("the lists the city is drawn from", () => {
  it("has about eighty first names for each side, none repeated", () => {
    for (const names of [WOMEN_NAMES, MEN_NAMES]) {
      expect(names.length).toBeGreaterThanOrEqual(75);
      expect(new Set(names.map((entry) => entry.name)).size).toBe(names.length);
    }
  });

  it("covers at least fourteen home states, with weights that add up to one hundred", () => {
    expect(STATE_PROFILES.length).toBeGreaterThanOrEqual(14);
    expect(new Set(STATE_PROFILES.map((profile) => profile.state)).size).toBe(STATE_PROFILES.length);
    expect(STATE_PROFILES.reduce((sum, profile) => sum + profile.weight, 0)).toBe(100);
    for (const profile of STATE_PROFILES) {
      expect(HOME_STATES).toContain(profile.state);
    }
  });

  it("puts about one member in three in Karnataka", () => {
    const karnataka = STATE_PROFILES.find((profile) => profile.state === "Karnataka");
    expect(karnataka?.weight).toBeGreaterThanOrEqual(30);
    expect(karnataka?.weight).toBeLessThanOrEqual(37);
  });

  it("gives every state English, known languages only, and sensible shares", () => {
    for (const profile of STATE_PROFILES) {
      expect(profile.core).toContain("English");
      for (const language of profile.core) expect(LANGUAGES).toContain(language);
      for (const [language, chance] of profile.sometimes) {
        expect(LANGUAGES).toContain(language);
        expect(profile.core).not.toContain(language);
        expect(chance).toBeGreaterThan(0);
        expect(chance).toBeLessThan(1);
      }
    }
  });

  it("has several names of each gender and at least two colleges for every state", () => {
    for (const profile of STATE_PROFILES) {
      for (const names of [WOMEN_NAMES, MEN_NAMES]) {
        expect(names.filter((entry) => entry.states.includes(profile.state)).length).toBeGreaterThanOrEqual(5);
      }
      expect(COLLEGES.filter((college) => college.state === profile.state).length).toBeGreaterThanOrEqual(2);
    }
  });

  it("tags names and colleges only with states the demo uses", () => {
    const used = new Set<string>(STATE_PROFILES.map((profile) => profile.state));
    for (const entry of [...WOMEN_NAMES, ...MEN_NAMES]) {
      expect(entry.states.length).toBeGreaterThan(0);
      for (const state of entry.states) expect(used.has(state)).toBe(true);
    }
    for (const college of COLLEGES) expect(used.has(college.state)).toBe(true);
  });

  it("has about sixty colleges, thirty employers and thirty role titles, none repeated", () => {
    const roles = [...ROLES_EARLY, ...ROLES_ANY, ...ROLES_SENIOR];
    expect(COLLEGES.length).toBeGreaterThanOrEqual(55);
    expect(EMPLOYERS.length).toBeGreaterThanOrEqual(28);
    expect(roles.length).toBeGreaterThanOrEqual(28);
    expect(new Set(COLLEGES.map((college) => college.name)).size).toBe(COLLEGES.length);
    expect(new Set(EMPLOYERS).size).toBe(EMPLOYERS.length);
    expect(new Set(roles).size).toBe(roles.length);
  });

  it("has branches of engineering to go with each college's B.Tech or B.E.", () => {
    expect(BRANCHES.length).toBeGreaterThanOrEqual(6);
    expect(new Set(BRANCHES.map(([branch]) => branch)).size).toBe(BRANCHES.length);
    for (const [branch, weight] of BRANCHES) {
      expect(branch).toMatch(/^[A-Z].* Engineering$|^Information Technology$/);
      expect(weight).toBeGreaterThan(0);
    }
    for (const college of COLLEGES) expect(["B.E.", "B.Tech"]).toContain(college.award);
  });

  it("lists more ordinary colleges than ones that draw students from the whole country", () => {
    const national = COLLEGES.filter((college) => college.national).length;
    expect(national).toBeGreaterThanOrEqual(8);
    expect(national).toBeLessThan(COLLEGES.length / 3);
  });

  it("writes the weekend and surprise lines in the first person", () => {
    // The looking-for lines describe someone else, so they are not held to this.
    for (const line of [...ABOUT_WEEKEND, ...ABOUT_SURPRISE]) {
      expect(/\b(I|me|my|mine)\b/i.test(line), line).toBe(true);
    }
  });

  it("keeps each about-line short and free of contact details and barred subjects", () => {
    for (const pool of [ABOUT_WEEKEND, ABOUT_SURPRISE, ABOUT_LOOKING_FOR]) {
      expect(pool.length).toBeGreaterThanOrEqual(30);
      expect(new Set(pool).size).toBe(pool.length);
      for (const line of pool) {
        expect(line.length, line).toBeGreaterThanOrEqual(40);
        expect(line.length, line).toBeLessThanOrEqual(150);
        expect(findContactDetails(line), line).toEqual([]);
        expect(FORBIDDEN_WORDS.test(line), line).toBe(false);
        // The house style has no em dashes and no exclamation marks.
        expect(/[\u2014!]/.test(line), line).toBe(false);
      }
    }
  });
});

describe("the generated city", () => {
  it("has the askers, answerers and waiting answerers that were asked for", () => {
    expect(city).toHaveLength(318);
    expect(askers).toHaveLength(60);
    expect(answerers).toHaveLength(258);
    expect(answerers.filter((member) => member.admitted)).toHaveLength(240);
    expect(answerers.filter((member) => !member.admitted)).toHaveLength(18);
    expect(askers.every((member) => member.admitted)).toBe(true);
  });

  it("makes askers women seeking men and answerers men seeking women, all in the city asked for", () => {
    expect(askers.every((member) => member.gender === "woman" && member.seeking === "men")).toBe(true);
    expect(answerers.every((member) => member.gender === "man" && member.seeking === "women")).toBe(true);
    expect(city.every((member) => member.city === "bengaluru")).toBe(true);
  });

  it("gives exactly the same city for the same options", () => {
    expect(generateCity(DEMO)).toEqual(city);
  });

  it("gives a different city for a different seed", () => {
    const other = generateCity({ ...DEMO, seed: 2027 });
    expect(other).toHaveLength(city.length);
    expect(other).not.toEqual(city);
    const sameName = other.filter((member, index) => member.firstName === city[index].firstName).length;
    expect(sameName).toBeLessThan(city.length / 4);
  });

  it("handles a city with nobody, and one where every answerer is waiting", () => {
    expect(generateCity({ ...DEMO, askers: 0, answerers: 0, waiting: 0 })).toEqual([]);
    const allWaiting = generateCity({ ...DEMO, askers: 2, answerers: 3, waiting: 5 });
    expect(allWaiting.filter((member) => member.role === "answerer" && !member.admitted)).toHaveLength(3);
  });
});

describe("keys, emails and candidate ids", () => {
  it("are unique, and follow the stated shapes", () => {
    expect(new Set(city.map((member) => member.key)).size).toBe(city.length);
    expect(new Set(city.map((member) => member.email)).size).toBe(city.length);
    expect(new Set(city.map((member) => member.candidateId)).size).toBe(city.length);

    expect(askers[0].key).toBe("f-001");
    expect(answerers[0].key).toBe("m-001");
    for (const member of city) {
      expect(member.key).toMatch(member.role === "asker" ? /^f-\d{3}$/ : /^m-\d{3}$/);
      expect(member.email).toBe(`${member.key}@demo.sawaal.example`);
      expect(member.candidateId).toMatch(/^[1-9]\d{6}$/);
    }
  });

  it("never reuse a reserved key or candidate id", () => {
    // Reserve the very keys and ids an unreserved run would have given out, so a clash is certain unless avoided.
    const reserved = {
      keys: ["f-001", "f-002", "m-001", "m-010", "m-258"],
      candidateIds: city.slice(0, 40).map((member) => member.candidateId),
    };
    const careful = generateCity({ ...DEMO, reserved });

    expect(careful).toHaveLength(city.length);
    for (const member of careful) {
      expect(reserved.keys).not.toContain(member.key);
      expect(reserved.candidateIds).not.toContain(member.candidateId);
    }
    expect(new Set(careful.map((member) => member.key)).size).toBe(careful.length);
    expect(new Set(careful.map((member) => member.candidateId)).size).toBe(careful.length);
    expect(careful[0].key).toBe("f-003");
  });
});

describe("ages and graduation years", () => {
  it("makes askers 21 to 28, from the batches of 2020 to 2026", () => {
    for (const member of askers) {
      const age = DEMO.year - member.birthYear;
      expect(age).toBeGreaterThanOrEqual(21);
      expect(age).toBeLessThanOrEqual(28);
      expect(member.gradYear).toBeGreaterThanOrEqual(2020);
      expect(member.gradYear).toBeLessThanOrEqual(2026);
    }
  });

  it("makes answerers 24 to 32, from the batches of 2016 to 2023", () => {
    for (const member of answerers) {
      const age = DEMO.year - member.birthYear;
      expect(age).toBeGreaterThanOrEqual(24);
      expect(age).toBeLessThanOrEqual(32);
      expect(member.gradYear).toBeGreaterThanOrEqual(2016);
      expect(member.gradYear).toBeLessThanOrEqual(2023);
    }
  });

  it("has everyone graduating at 21, 22 or 23", () => {
    for (const member of city) {
      const ageAtGraduation = member.gradYear - member.birthYear;
      expect(ageAtGraduation).toBeGreaterThanOrEqual(21);
      expect(ageAtGraduation).toBeLessThanOrEqual(23);
    }
  });

  it("uses the whole range of ages and batches on both sides", () => {
    expect(new Set(askers.map((member) => DEMO.year - member.birthYear)).size).toBe(8);
    expect(new Set(askers.map((member) => member.gradYear)).size).toBe(7);
    expect(new Set(answerers.map((member) => DEMO.year - member.birthYear)).size).toBe(9);
    expect(new Set(answerers.map((member) => member.gradYear)).size).toBe(8);
  });

  it("moves with the year it is given", () => {
    const later = generateCity({ ...DEMO, year: 2030 });
    for (const member of later.filter((one) => one.role === "asker")) {
      expect(2030 - member.birthYear).toBeGreaterThanOrEqual(21);
      expect(2030 - member.birthYear).toBeLessThanOrEqual(28);
    }
  });

  it("gives early titles only to recent graduates and senior titles only to experienced ones", () => {
    for (const member of city) {
      const yearsWorking = DEMO.year - member.gradYear;
      if (ROLES_EARLY.includes(member.roleTitle)) expect(yearsWorking).toBeLessThanOrEqual(2);
      if (ROLES_SENIOR.includes(member.roleTitle)) expect(yearsWorking).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("when members joined", () => {
  it("has everyone with a place joining 3 to 60 days ago", () => {
    for (const member of city.filter((one) => one.admitted)) {
      expect(member.joinedDaysAgo).toBeGreaterThanOrEqual(3);
      expect(member.joinedDaysAgo).toBeLessThanOrEqual(60);
    }
  });

  it("has those still waiting joining after everyone else", () => {
    const earliestWaiting = Math.max(...city.filter((one) => !one.admitted).map((one) => one.joinedDaysAgo));
    const latestAdmitted = Math.min(...city.filter((one) => one.admitted).map((one) => one.joinedDaysAgo));
    expect(earliestWaiting).toBeLessThan(latestAdmitted);
    expect(Math.min(...city.map((one) => one.joinedDaysAgo))).toBeGreaterThanOrEqual(0);
  });
});

describe("where members come from", () => {
  it("has about two in three from outside Karnataka", () => {
    const outside = share(city, (member) => member.homeState !== "Karnataka");
    expect(outside).toBeGreaterThan(0.57);
    expect(outside).toBeLessThan(0.76);
  });

  it("draws from many states", () => {
    expect(new Set(city.map((member) => member.homeState)).size).toBeGreaterThanOrEqual(12);
  });

  it("gives each member a name that is common in their home state", () => {
    for (const member of city) {
      const names = member.gender === "woman" ? WOMEN_NAMES : MEN_NAMES;
      const entry = names.find((one) => one.name === member.firstName);
      expect(entry, member.firstName).toBeDefined();
      expect(entry?.states, `${member.firstName} from ${member.homeState}`).toContain(member.homeState);
    }
  });

  it("gives each member valid languages that include English and their state's own", () => {
    for (const member of city) {
      expect(member.languages).toContain("English");
      expect(new Set(member.languages).size).toBe(member.languages.length);
      for (const language of member.languages) expect(LANGUAGES).toContain(language);

      const profile = STATE_PROFILES.find((one) => one.state === member.homeState);
      expect(profile).toBeDefined();
      const possible = [...(profile?.core ?? []), ...(profile?.sometimes ?? []).map(([language]) => language)];
      const names = member.gender === "woman" ? WOMEN_NAMES : MEN_NAMES;
      const fromName = names.find((one) => one.name === member.firstName)?.alsoSpeaks;
      for (const language of profile?.core ?? []) expect(member.languages).toContain(language);
      for (const language of member.languages) {
        expect(language === fromName || possible.includes(language as (typeof possible)[number])).toBe(true);
      }
    }
  });

  it("has most members speaking Hindi, but not all", () => {
    const hindi = share(city, (member) => member.languages.includes("Hindi"));
    expect(hindi).toBeGreaterThan(0.6);
    expect(hindi).toBeLessThan(0.95);
  });

  it("has most members studying in their home state, at a college on the list", () => {
    const stayed = share(city, (member) => {
      const college = COLLEGES.find((one) => one.name === member.college);
      expect(college, member.college).toBeDefined();
      return college?.state === member.homeState;
    });
    expect(stayed).toBeGreaterThan(0.7);
    expect(stayed).toBeLessThan(0.92);
  });

  it("sends those who left home only to colleges that take students from everywhere", () => {
    for (const member of city) {
      const college = COLLEGES.find((one) => one.name === member.college);
      if (college?.state !== member.homeState) {
        expect(college?.national, `${member.homeState} to ${member.college}`).toBe(true);
      }
    }
  });

  it("gives each member the degree their college awards, with a branch", () => {
    const branches = BRANCHES.map(([branch]) => branch);
    for (const member of city) {
      const college = COLLEGES.find((one) => one.name === member.college);
      expect(member.degree.startsWith(`${college?.award} in `), member.degree).toBe(true);
      expect(branches).toContain(member.degree.replace(/^(B\.E\.|B\.Tech) in /, ""));
    }
  });

  it("keeps the five sign-in personas' names out of the lists", () => {
    const listed = new Set([...WOMEN_NAMES, ...MEN_NAMES].map((entry) => entry.name));
    for (const name of ["Ananya", "Meera", "Rohit", "Imran", "Vikram"]) expect(listed.has(name)).toBe(false);
  });

  it("avoids reserved first names when asked to", () => {
    const firstNames = ["Karthik", "Sourav", "Faizan", "Sneha", "Pranjal"];
    expect(city.some((member) => firstNames.includes(member.firstName))).toBe(true);

    const careful = generateCity({ ...DEMO, reserved: { keys: [], candidateIds: [], firstNames } });
    expect(careful).toHaveLength(city.length);
    expect(careful.some((member) => firstNames.includes(member.firstName))).toBe(false);
  });

  it("still names everyone when every name from a state is reserved", () => {
    const firstNames = MEN_NAMES.filter((entry) => entry.states.includes("Assam")).map((entry) => entry.name);
    const crowded = generateCity({ ...DEMO, reserved: { keys: [], candidateIds: [], firstNames } });
    const fromAssam = crowded.filter((member) => member.gender === "man" && member.homeState === "Assam");
    expect(fromAssam.length).toBeGreaterThan(0);
    expect(fromAssam.every((member) => firstNames.includes(member.firstName))).toBe(true);
  });

  it("spreads first names evenly, so no single name is everywhere", () => {
    const counts = new Map<string, number>();
    for (const member of city) counts.set(member.firstName, (counts.get(member.firstName) ?? 0) + 1);
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(8);
    expect(new Set(askers.map((member) => member.firstName)).size).toBeGreaterThan(40);
  });
});

describe("what members say about themselves", () => {
  it("mixes intents at about 55, 25 and 20 in a hundred", () => {
    for (const member of city) expect(INTENTS).toContain(member.intent);
    expect(share(city, (member) => member.intent === "long_term")).toBeGreaterThan(0.45);
    expect(share(city, (member) => member.intent === "long_term")).toBeLessThan(0.65);
    expect(share(city, (member) => member.intent === "marriage_soon")).toBeGreaterThan(0.17);
    expect(share(city, (member) => member.intent === "marriage_soon")).toBeLessThan(0.33);
    expect(share(city, (member) => member.intent === "open")).toBeGreaterThan(0.12);
    expect(share(city, (member) => member.intent === "open")).toBeLessThan(0.28);
  });

  it("shows the college for about six members in ten", () => {
    const showing = share(city, (member) => member.showCollege);
    expect(showing).toBeGreaterThan(0.5);
    expect(showing).toBeLessThan(0.7);
  });

  it("fills in every field with text from the lists", () => {
    const roles = [...ROLES_EARLY, ...ROLES_ANY, ...ROLES_SENIOR];
    for (const member of city) {
      expect(roles).toContain(member.roleTitle);
      expect(EMPLOYERS).toContain(member.employer);
      expect(ABOUT_WEEKEND).toContain(member.aboutWeekend);
      expect(ABOUT_SURPRISE).toContain(member.aboutSurprise);
      expect(ABOUT_LOOKING_FOR).toContain(member.aboutLookingFor);
    }
  });

  it("uses most of the lines, so profiles do not all read alike", () => {
    expect(new Set(city.map((member) => member.aboutWeekend)).size).toBeGreaterThanOrEqual(30);
    expect(new Set(city.map((member) => member.aboutSurprise)).size).toBeGreaterThanOrEqual(30);
    expect(new Set(city.map((member) => member.aboutLookingFor)).size).toBeGreaterThanOrEqual(30);
  });

  it("contains no contact details and nothing about caste, religion or salary", () => {
    for (const member of city) {
      for (const text of textsOf(member)) {
        expect(findContactDetails(text), text).toEqual([]);
        expect(FORBIDDEN_WORDS.test(text), text).toBe(false);
      }
      // Demo addresses use a domain that can never receive mail.
      expect(member.email.endsWith(".example")).toBe(true);
    }
  });
});
