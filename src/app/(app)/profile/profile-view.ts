import type { Gender, Seeking, Verification } from "@/config/options";
import type { ProfileInput } from "@/server/members";
import type { FullProfile, IntroProfile } from "@/server/profiles";

import { textField, textFields, ticked } from "../account/form-fields";

/**
 * What the profile page shows, worked out from what the server returns.
 * Kept apart from the page so that it can be tested.
 */

// ----------------------------------------------------------------- previews

/**
 * The stages at which someone else meets this member's profile.
 *
 *   stub           what a person answering her question is told about her
 *   introduced     what he sees once she has introduced herself
 *   after_yes      what he sees once he has said yes
 *   beside_answer  what the person who asked sees above his answer
 *   opened         what she sees if she opens his profile
 */
export type PreviewKind = "stub" | "introduced" | "after_yes" | "beside_answer" | "opened";

/** The stages that apply, in the order they happen. Roles follow the city's numbers, so a member may have both. */
export function previewsFor(roles: { canAsk: boolean; canAnswer: boolean }): PreviewKind[] {
  const kinds: PreviewKind[] = [];
  if (roles.canAsk) kinds.push("stub", "introduced", "after_yes");
  if (roles.canAnswer) kinds.push("beside_answer");
  // Someone who asks has already seen the whole profile under "after a yes".
  if (!roles.canAsk) kinds.push("opened");
  return kinds;
}

const NEVER_SHOWN = "Your employer, email address and member code are never shown to anyone.";

/** The heading of each stage and the sentence under it. */
export function previewWords(kind: PreviewKind, hasPhoto: boolean): { title: string; sentence: string } {
  switch (kind) {
    case "stub":
      return {
        title: "What someone answering your question is told",
        sentence: "This sentence is all they know about you: no name, no photo, no college, no employer.",
      };
    case "introduced":
      return {
        title: "What they see once you introduce yourself",
        sentence: `Your first name, age, ${hasPhoto ? "picture, " : ""}city and your three lines, with the opening line you write. Not yet your work, your studies, your home state or your languages.`,
      };
    case "after_yes":
      return { title: "What they see after they say yes", sentence: `All of your profile. ${NEVER_SHOWN}` };
    case "beside_answer":
      return {
        title: "What the person who asked sees with your answer",
        sentence:
          "Your words come first. Above them are your first name and age, with the stamp if you are verified. An answer pasted in rather than typed is labelled so.",
      };
    case "opened":
      return {
        title: "What they see if they open your profile",
        sentence: `All of your profile, until the date your Seen by list gives. ${NEVER_SHOWN}`,
      };
  }
}

/**
 * The first stage of the reveal, cut from the whole profile. Only the fields
 * of the first stage are copied, so nothing held back until a yes can slip
 * into the preview of what comes before it.
 */
export function introOnly(profile: FullProfile): IntroProfile {
  return {
    userId: profile.userId,
    firstName: profile.firstName,
    age: profile.age,
    cityName: profile.cityName,
    aboutWeekend: profile.aboutWeekend,
    aboutSurprise: profile.aboutSurprise,
    aboutLookingFor: profile.aboutLookingFor,
    hasPhoto: profile.hasPhoto,
    verified: profile.verified,
    isDemo: profile.isDemo,
  };
}

/** The picture is a drawn monogram in this demo, and the page says so. */
export function photoWords(hasPhoto: boolean): string {
  return hasPhoto
    ? "Your picture is a monogram: a drawn first letter standing in for a photo. Adding your own photo is not part of this demo."
    : "You have no picture. In this demo pictures are drawn monograms rather than photos, and adding your own is not part of it.";
}

// -------------------------------------------------------------------- facts

export type Fact = { label: string; value: string };

/**
 * The facts that came from verification. They carry the stamp because the
 * member did not type them, which is also why they cannot be edited.
 */
export function checkedFacts(profile: {
  verification: Verification;
  firstName: string;
  degree: string | null;
  gradYear: number | null;
  college: string | null;
}): Fact[] {
  if (profile.verification === "none") return [];
  const facts: Fact[] = [{ label: "First name", value: profile.firstName }];
  // An invited member's identity was checked; nothing was brought across from a record.
  if (profile.verification !== "elitmus") return facts;
  if (profile.degree) facts.push({ label: "Degree", value: profile.degree });
  if (profile.gradYear !== null) facts.push({ label: "Graduation year", value: String(profile.gradYear) });
  if (profile.college) facts.push({ label: "College", value: profile.college });
  return facts;
}

/** Why the checked facts cannot be changed here. */
export function whyChecked(verification: Verification): string {
  switch (verification) {
    case "elitmus":
      return "These came from your eLitmus record when you verified, which is why they carry the stamp. A checked fact that could be rewritten afterwards would no longer be checked, so they cannot be changed here.";
    case "invited":
      return "Your identity was checked when you joined by invitation, which is why your name carries the stamp. A checked name that could be rewritten afterwards would no longer be checked, so it cannot be changed here.";
    case "none":
      return "Nothing about you has been checked yet.";
  }
}

/** What the check really was in this demo: neither is real, and the page says so. */
export function simulatedCheckWords(verification: Verification): string | null {
  switch (verification) {
    case "elitmus":
      return "The records are a stand-in: no real eLitmus record is read in this demo.";
    case "invited":
      return "In this demo nothing is checked: joining by invitation marks a member as checked.";
    case "none":
      return null;
  }
}

const GENDER_WORDS: Record<Gender, string> = { woman: "Woman", man: "Man", nonbinary: "Non-binary" };
const SEEKING_WORDS: Record<Seeking, string> = { women: "Women", men: "Men", everyone: "Everyone" };

/** What the member said about themselves when joining and cannot change here. */
export function joinedFacts(profile: {
  gender: Gender;
  seeking: Seeking;
  birthYear: number;
  cityName: string;
  homeState: string;
}): Fact[] {
  return [
    { label: "Your gender", value: GENDER_WORDS[profile.gender] },
    { label: "Who you would like to meet", value: SEEKING_WORDS[profile.seeking] },
    { label: "Year of birth", value: String(profile.birthYear) },
    { label: "City you live in", value: profile.cityName },
    { label: "Home state", value: profile.homeState },
  ];
}

// --------------------------------------------------------------------- form

/** The three lines every member writes, with the labels the joining steps use. */
export const ABOUT_LINES = [
  { field: "aboutWeekend", label: "How you spend a weekend" },
  { field: "aboutSurprise", label: "Something about you that surprises people" },
  { field: "aboutLookingFor", label: "What you are looking for" },
] as const;

/** The profile form as the server's `updateProfile` takes it. Everything is checked again there. */
export function profileInputFrom(formData: FormData): ProfileInput {
  return {
    aboutWeekend: textField(formData, "aboutWeekend"),
    aboutSurprise: textField(formData, "aboutSurprise"),
    aboutLookingFor: textField(formData, "aboutLookingFor"),
    roleTitle: textField(formData, "roleTitle"),
    showCollege: ticked(formData, "showCollege"),
    languages: textFields(formData, "languages"),
    intent: textField(formData, "intent"),
  };
}
