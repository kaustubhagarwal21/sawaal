import type { MemberStatus, Verification } from "@/config/options";
import { isCertainlyAdult } from "@/lib/age";
import { tidy } from "@/lib/text-checks";

/**
 * Joining is one page, /join, that shows whichever step the person looking at
 * it has reached. The step is worked out afresh on every visit from what the
 * database holds, and never remembered in the browser, so a reload, a second
 * device or a visit a week later all land on the right step.
 */

/** The steps in the order they are taken. The page numbers them from 1. */
export const JOIN_STEPS = [
  { id: "account", title: "Your account" },
  { id: "about", title: "About you" },
  { id: "verify", title: "Who you are" },
  { id: "profile", title: "Three lines about you" },
  { id: "privacy", title: "Who should never see you" },
  { id: "declaration", title: "One declaration" },
] as const;

export type JoinStep = (typeof JOIN_STEPS)[number]["id"];

/** What the database holds about the person looking at the page. */
export type JoinFacts = {
  /** Null when nobody is signed in. */
  account: { role: "member" | "founder" } | null;
  /** Null until "About you" has been sent. */
  member: {
    status: MemberStatus;
    verification: Verification;
    aboutWeekend: string;
    aboutSurprise: string;
    aboutLookingFor: string;
  } | null;
  /**
   * Whether the privacy step has been sent. Every box on it may be left
   * unticked, so the ticks alone cannot tell "sent with nothing ticked" from
   * "not sent yet"; the server notes each time the choices are sent.
   */
  privacyChoicesSent: boolean;
};

/**
 * Where a person stands: a step to show, "finished" for someone who has
 * already joined (the page sends them home), or "founder" for the founder's
 * account, which runs the product and never joins it.
 *
 * The checks run in the order of the steps, so a step is shown only once
 * every step before it is done.
 */
export function whereInJoining(facts: JoinFacts): JoinStep | "finished" | "founder" {
  if (facts.account === null) return "account";
  if (facts.account.role === "founder") return "founder";

  const { member } = facts;
  if (member === null) return "about";
  // Paused and suspended members have joined too; their own pages explain where they stand.
  if (member.status !== "onboarding") return "finished";
  if (member.verification === "none") return "verify";

  const lines = [member.aboutWeekend, member.aboutSurprise, member.aboutLookingFor];
  if (lines.some((line) => tidy(line) === "")) return "profile";

  if (!facts.privacyChoicesSent) return "privacy";
  return "declaration";
}

/**
 * The latest year of birth the joining form accepts today. Only the year is
 * kept, so the adult check assumes the latest possible birthday, and the
 * form's limit follows that same rule rather than repeating its arithmetic.
 */
export function latestAdultBirthYear(now: Date): number {
  let year = now.getUTCFullYear();
  while (!isCertainlyAdult(year, now)) year -= 1;
  return year;
}
