import { describe, expect, it } from "vitest";

import {
  ABOUT_LINES,
  checkedFacts,
  introOnly,
  joinedFacts,
  photoWords,
  previewWords,
  previewsFor,
  profileInputFrom,
  simulatedCheckWords,
  whyChecked,
  type PreviewKind,
} from "@/app/(app)/profile/profile-view";
import type { FullProfile } from "@/server/profiles";

const MEMBER_ID = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";

const FULL: FullProfile = {
  userId: MEMBER_ID,
  firstName: "Ananya",
  age: 25,
  cityName: "Bengaluru",
  aboutWeekend: "Long walks in Cubbon Park and too much filter coffee.",
  aboutSurprise: "I can still recite the periodic table.",
  aboutLookingFor: "Someone who reads the whole menu before ordering.",
  hasPhoto: true,
  verified: true,
  isDemo: true,
  roleTitle: "Backend engineer",
  degree: "B.Tech",
  gradYear: 2023,
  college: "RV College of Engineering",
  homeState: "Karnataka",
  languages: ["English", "Kannada"],
  intentLabel: "A long-term relationship",
  verificationLabel: "Identity and degree checked against an eLitmus record (simulated)",
};

function expectHouseStyle(text: string) {
  expect(text).not.toMatch(/[—!]/);
  expect(text).not.toMatch(/\b(simply|just)\b/i);
  expect(text).not.toMatch(/\b(she|he|her|him|his|hers)\b/i);
  expect(text).not.toMatch(/\b(kept|passed)\b/i);
}

describe("which previews a member is shown", () => {
  it("shows someone who asks the three stages of the reveal, in order", () => {
    expect(previewsFor({ canAsk: true, canAnswer: false })).toEqual(["stub", "introduced", "after_yes"]);
  });

  it("shows someone who answers what the person who asked sees, then the opened profile", () => {
    expect(previewsFor({ canAsk: false, canAnswer: true })).toEqual(["beside_answer", "opened"]);
  });

  it("shows someone who does both every stage once, without the whole profile twice", () => {
    expect(previewsFor({ canAsk: true, canAnswer: true })).toEqual(["stub", "introduced", "after_yes", "beside_answer"]);
  });

  it("still shows the whole profile to someone with no role yet", () => {
    expect(previewsFor({ canAsk: false, canAnswer: false })).toEqual(["opened"]);
  });
});

describe("the words over each preview", () => {
  const kinds: PreviewKind[] = ["stub", "introduced", "after_yes", "beside_answer", "opened"];

  it("mention a picture at the first stage only when there is one", () => {
    expect(previewWords("introduced", true).sentence).toContain("age, picture, city");
    expect(previewWords("introduced", false).sentence).not.toContain("picture");
  });

  it("say that the employer, email and member code are never shown", () => {
    expect(previewWords("after_yes", true).sentence).toContain("never shown to anyone");
    expect(previewWords("opened", true).sentence).toContain("never shown to anyone");
  });

  it("are written in the house style", () => {
    for (const kind of kinds) {
      for (const hasPhoto of [true, false]) {
        const words = previewWords(kind, hasPhoto);
        expectHouseStyle(words.title);
        expectHouseStyle(words.sentence);
      }
    }
    expectHouseStyle(photoWords(true));
    expectHouseStyle(photoWords(false));
  });
});

describe("the first stage of the reveal", () => {
  it("carries only what is shown before a yes", () => {
    const intro = introOnly(FULL);
    expect(Object.keys(intro).sort()).toEqual(
      [
        "aboutLookingFor",
        "aboutSurprise",
        "aboutWeekend",
        "age",
        "cityName",
        "firstName",
        "hasPhoto",
        "isDemo",
        "userId",
        "verified",
      ].sort(),
    );
  });

  it("leaves out work, studies, home state, languages and what the member is looking for", () => {
    const everything = JSON.stringify(introOnly(FULL));
    for (const held of ["Backend engineer", "B.Tech", "2023", "RV College", "Karnataka", "Kannada", "long-term"]) {
      expect(everything).not.toContain(held);
    }
  });
});

describe("the facts that were checked", () => {
  const member = { firstName: "Ananya", degree: "B.Tech", gradYear: 2023, college: "RV College of Engineering" };

  it("are the name, degree, year and college for a member verified with eLitmus", () => {
    expect(checkedFacts({ ...member, verification: "elitmus" })).toEqual([
      { label: "First name", value: "Ananya" },
      { label: "Degree", value: "B.Tech" },
      { label: "Graduation year", value: "2023" },
      { label: "College", value: "RV College of Engineering" },
    ]);
  });

  it("leave out a college that was not brought across", () => {
    const facts = checkedFacts({ ...member, college: null, verification: "elitmus" });
    expect(facts.map((fact) => fact.label)).toEqual(["First name", "Degree", "Graduation year"]);
  });

  it("are the name alone for a member checked by invitation, and nothing for an unchecked one", () => {
    expect(checkedFacts({ ...member, verification: "invited" })).toEqual([{ label: "First name", value: "Ananya" }]);
    expect(checkedFacts({ ...member, verification: "none" })).toEqual([]);
  });

  it("say why they cannot be changed, and that the check is simulated", () => {
    expect(whyChecked("elitmus")).toContain("cannot be changed here");
    expect(whyChecked("invited")).toContain("cannot be changed here");
    expect(simulatedCheckWords("elitmus")).toContain("no real eLitmus record is read");
    expect(simulatedCheckWords("invited")).toContain("nothing is checked");
    expect(simulatedCheckWords("none")).toBeNull();
    for (const verification of ["elitmus", "invited", "none"] as const) expectHouseStyle(whyChecked(verification));
  });
});

describe("what the member said when joining", () => {
  it("is written in words, not codes", () => {
    const facts = joinedFacts({
      gender: "nonbinary",
      seeking: "everyone",
      birthYear: 2001,
      cityName: "Bengaluru",
      homeState: "Karnataka",
    });
    expect(facts.map((fact) => fact.value)).toEqual(["Non-binary", "Everyone", "2001", "Bengaluru", "Karnataka"]);
  });
});

describe("reading the profile form", () => {
  it("reads the three lines, the role, the languages, the intent and the college tick", () => {
    const form = new FormData();
    form.set("aboutWeekend", "Walks.");
    form.set("aboutSurprise", "Juggling.");
    form.set("aboutLookingFor", "Kindness.");
    form.set("roleTitle", "Designer");
    form.append("languages", "English");
    form.append("languages", "Hindi");
    form.set("intent", "open");
    form.set("showCollege", "yes");

    expect(profileInputFrom(form)).toEqual({
      aboutWeekend: "Walks.",
      aboutSurprise: "Juggling.",
      aboutLookingFor: "Kindness.",
      roleTitle: "Designer",
      showCollege: true,
      languages: ["English", "Hindi"],
      intent: "open",
    });
  });

  it("reads a missing field as empty and an unticked box as no, leaving the server to refuse", () => {
    const input = profileInputFrom(new FormData());
    expect(input).toEqual({
      aboutWeekend: "",
      aboutSurprise: "",
      aboutLookingFor: "",
      roleTitle: "",
      showCollege: false,
      languages: [],
      intent: "",
    });
  });

  it("names the three lines the way the joining steps do", () => {
    expect(ABOUT_LINES.map((line) => line.field)).toEqual(["aboutWeekend", "aboutSurprise", "aboutLookingFor"]);
  });
});
