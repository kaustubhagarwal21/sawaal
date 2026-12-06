"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { issueDemoCandidate } from "@/demo/candidate";
import { done, problem, type FormState } from "@/lib/form-state";
import { addToAvoidList } from "@/server/avoid";
import { recordConsent } from "@/server/consents";
import { signedInContext, type SignedInContext } from "@/server/context";
import { completeJoining, declareSingle, setPrivacyChoices, startMembership, updateProfile } from "@/server/members";
import { demoCodeFor, importFromElitmus, lookUpCandidate, verifyAsInvited } from "@/server/verification";

import type { DemoRecordState, LookUpState } from "./action-states";

/**
 * The form actions of the joining steps.
 *
 * Each one finds out again who is acting (a form can be posted by anyone, so
 * nothing the page checked is trusted), reads its form, and calls the
 * server's rules, which check everything once more. After a step is done the
 * page is refreshed and works out the next step for itself (see steps.ts).
 */

/** Who is joining. Visitors who are signed out are sent to sign in; the founder's account never joins. */
async function joiningContext(): Promise<SignedInContext> {
  const context = await signedInContext();
  if (context.user.role === "founder") redirect("/founder");
  return context;
}

/** A text field from the form, or "" when it was not sent. */
function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Whether a tick box was ticked. The boxes on these forms send "yes". */
function ticked(formData: FormData, name: string): boolean {
  return formData.get(name) === "yes";
}

// ------------------------------------------------------------- About you

export async function aboutYouAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, now } = await joiningContext();

  // Gender and who someone is looking for are sensitive, so agreeing to their
  // use is a tick of its own, and it goes into the ledger before either is stored.
  if (!ticked(formData, "consent")) {
    return problem(
      "Please tick the box that lets us use your gender and who you are looking for. Without it neither can be stored.",
    );
  }
  await recordConsent(db, user.id, "process:gender_and_seeking", true, now);

  const started = await startMembership(
    db,
    user.id,
    {
      gender: field(formData, "gender"),
      seeking: field(formData, "seeking"),
      birthYear: Number(field(formData, "birthYear")),
      city: field(formData, "city"),
      homeState: field(formData, "homeState"),
      languages: formData.getAll("languages").map(String),
      intent: field(formData, "intent"),
    },
    now,
  );
  if (!started.ok) return problem(started.message);

  refresh();
  return done("Saved.");
}

// ---------------------------------------------------------- Who you are

/** DEMO ONLY: makes a stand-in eLitmus record for this account, or gives back the unused one made earlier. */
export async function demoRecordAction(): Promise<DemoRecordState> {
  const { db, user, now } = await joiningContext();
  const issued = await issueDemoCandidate(db, user.id, now);
  if (!issued.ok) return { ok: false, message: issued.message };
  return { ok: true, candidateId: issued.candidateId, email: issued.email };
}

/**
 * Finds the eLitmus record for a candidate id and its registered email, and
 * hands back what it holds with the one-time code. Nothing is written here:
 * the record is copied only by importAction, after the member has ticked
 * what to bring across.
 */
export async function lookUpAction(_previous: LookUpState, formData: FormData): Promise<LookUpState> {
  const { db, member } = await joiningContext();
  // A record is shown only to someone at this step; nobody else has a use for one.
  if (!member || member.status !== "onboarding") {
    return { ok: false, message: "Verification is a step of joining. Please start joining first." };
  }
  if (member.verification !== "none") return { ok: false, message: "Your account is already verified." };

  const email = field(formData, "email").trim();
  const found = await lookUpCandidate(db, field(formData, "candidateId"), email);
  if (!found.ok) return { ok: false, message: found.message };

  return { ok: true, candidateId: found.candidateId, email, ...found.fields, code: demoCodeFor(found.candidateId) };
}

export async function importAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, now } = await joiningContext();
  const imported = await importFromElitmus(
    db,
    user.id,
    {
      candidateId: field(formData, "candidateId"),
      email: field(formData, "email"),
      code: field(formData, "code"),
      items: formData.getAll("items").map(String),
    },
    now,
  );
  if (!imported.ok) return problem(imported.message);

  refresh();
  return done(`Verified. Hello, ${imported.imported.firstName}.`);
}

/** SIMULATED: stands in for an identity and selfie check for people invited from outside the eLitmus base. */
export async function invitedAction(): Promise<FormState> {
  const { db, user, now } = await joiningContext();
  const checked = await verifyAsInvited(db, user.id, now);
  if (!checked.ok) return problem(checked.message);

  refresh();
  return done("Checked.");
}

// ---------------------------------------------------------- The profile

export async function profileAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, now } = await joiningContext();
  const lines = {
    aboutWeekend: field(formData, "aboutWeekend"),
    aboutSurprise: field(formData, "aboutSurprise"),
    aboutLookingFor: field(formData, "aboutLookingFor"),
  };
  // The server would save a half-written profile while joining, but this
  // step leads on to finishing, which needs all three lines.
  if (Object.values(lines).some((line) => line.trim() === "")) {
    return problem("Each of the three lines needs something in it.");
  }

  const saved = await updateProfile(
    db,
    user.id,
    { ...lines, roleTitle: field(formData, "roleTitle"), showCollege: ticked(formData, "showCollege") },
    now,
  );
  if (!saved.ok) return problem(saved.message);

  refresh();
  return done("Saved.");
}

// ------------------------------------------------- Who should never see you

export async function privacyAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, now } = await joiningContext();

  const addresses = field(formData, "avoid")
    .split(/[\s,;]+/)
    .filter(Boolean);
  const notAnAddress = addresses.find((address) => !z.email().safeParse(address).success);
  if (notAnAddress) {
    return problem(`This is not an email address: ${notAnAddress}. Please put one address on each line.`);
  }

  // The list is saved first. Adding an address that is already on it does
  // nothing, so if the choices below are refused and the form is sent again,
  // nothing is lost and nothing is doubled.
  if (addresses.length > 0) await addToAvoidList(db, user.id, addresses, now);

  const chosen = await setPrivacyChoices(
    db,
    user.id,
    {
      hideFromCollege: ticked(formData, "hideFromCollege"),
      hideFromEmployer: ticked(formData, "hideFromEmployer"),
      hideFromHomeState: ticked(formData, "hideFromHomeState"),
      employer: field(formData, "employer"),
    },
    now,
  );
  if (!chosen.ok) return problem(chosen.message);

  refresh();
  return done("Saved.");
}

// ------------------------------------------------------- The declaration

export async function declarationAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, now } = await joiningContext();
  if (!ticked(formData, "single")) {
    return problem("Please tick the declaration. Nobody can join without signing it.");
  }

  const declared = await declareSingle(db, user.id, now);
  if (!declared.ok) return problem(declared.message);
  // The member was asked, so the answer is kept either way: the ledger shows a no as well as a yes.
  await recordConsent(db, user.id, "email:product_news", ticked(formData, "productNews"), now);

  const joined = await completeJoining(db, user.id, now);
  if (!joined.ok) return problem(joined.message);

  // Home explains anything still in the way, such as a city that has not
  // opened yet or a wait for a place to answer.
  redirect("/home");
}
