"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { done, problem, type FormState } from "@/lib/form-state";
import { deleteMyAccount } from "@/server/account";
import { endSession } from "@/server/auth/current-user";
import { addToAvoidList, clearAvoidList } from "@/server/avoid";
import { isConsentItem, recordConsent, withdrawConsent } from "@/server/consents";
import { declareSingle, pauseMembership, resumeMembership, setPrivacyChoices } from "@/server/members";

import {
  addressCount,
  afterClearing,
  afterGiving,
  afterWithdrawing,
  canGiveConsent,
  consentApplies,
  parseAddresses,
  privacySaved,
} from "./account-view";
import { accountContext } from "./context";
import { AFTER_DELETION, DELETE_PHRASE, confirmsDeletion } from "./delete-phrase";
import { textField, ticked } from "./form-fields";

/**
 * The form actions of the account page.
 *
 * Each one finds out again who is acting (a form can be posted by anyone, so
 * nothing the page checked is trusted), reads its form, and passes the
 * request to the server, whose rules check it once more. The page is then
 * drawn again, and the form shows a sentence saying what happened.
 */

export async function privacyAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, now } = await accountContext();
  const hideFromCollege = ticked(formData, "hideFromCollege");
  const saved = await setPrivacyChoices(
    db,
    user.id,
    {
      hideFromCollege,
      hideFromEmployer: ticked(formData, "hideFromEmployer"),
      hideFromHomeState: ticked(formData, "hideFromHomeState"),
      employer: textField(formData, "employer"),
    },
    now,
  );
  if (!saved.ok) return problem(saved.message);

  refresh();
  return done(privacySaved(hideFromCollege, saved.collegeKnown));
}

export async function addToAvoidListAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, now } = await accountContext();
  const typed = parseAddresses(textField(formData, "addresses"));
  if (!typed.ok) return problem(typed.message);

  const size = await addToAvoidList(db, user.id, typed.addresses, now);
  refresh();
  return done(`Added. Your list now holds ${addressCount(size)}.`);
}

export async function clearAvoidListAction(): Promise<FormState> {
  const { db, user, member, now } = await accountContext();
  const cleared = await clearAvoidList(db, user.id, now);
  // Refused while the list still guards her open question: the server's sentence says why and when.
  if (!cleared.ok) return problem(cleared.message);
  refresh();
  return done(afterClearing(member?.canAnswer ?? false));
}

/** Withdrawing a consent, or giving it again. The button pressed says which. */
export async function consentAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, member, now } = await accountContext();
  const item = textField(formData, "item");
  if (!member || !isConsentItem(item) || !consentApplies(item, member.verification)) {
    return problem("We could not find that consent.");
  }

  const choice = textField(formData, "choice");
  if (choice === "withdraw") {
    const { paused } = await withdrawConsent(db, user.id, item, now);
    refresh();
    return done(afterWithdrawing(paused));
  }
  if (choice !== "give") return problem("Choose to withdraw it or to give it.");

  if (!canGiveConsent(item, { verification: member.verification, collegeKnown: member.college !== null })) {
    // In the consent line's words: true whether no college ever came across or one was withdrawn.
    return problem("No college is held for you. A college can be brought across only while verifying.");
  }
  if (item === "declare:single") {
    // The declaration is dated on the profile as well as in the ledger, so it
    // goes through the one function that writes both together.
    const declared = await declareSingle(db, user.id, now);
    if (!declared.ok) return problem(declared.message);
  } else {
    await recordConsent(db, user.id, item, true, now);
  }
  refresh();
  return done(afterGiving(member.status === "paused"));
}

/** Pausing a live profile, or resuming a paused one. The button pressed says which. */
export async function membershipAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, now } = await accountContext();
  const choice = textField(formData, "choice");

  if (choice === "pause") {
    const paused = await pauseMembership(db, user.id, now);
    if (!paused.ok) return problem(paused.message);
    refresh();
    return done("Paused. Nobody can see your profile until you resume it.");
  }
  if (choice === "resume") {
    const resumed = await resumeMembership(db, user.id, now);
    if (!resumed.ok) return problem(resumed.message);
    refresh();
    return done("Resumed. Your profile is live again.");
  }
  return problem("Choose to pause or to resume.");
}

export async function deleteAccountAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, user, now } = await accountContext();
  if (!confirmsDeletion(textField(formData, "confirmation"))) {
    return problem(`To delete your account, type “${DELETE_PHRASE}” in the box.`);
  }

  const deleted = await deleteMyAccount(db, user.id, now);
  // A refusal is the server's own sentence, shown as it is (the shared demo
  // personas, for one, cannot be deleted).
  if (!deleted.ok) return problem(deleted.message);

  // The account and its sessions have gone; the cookie that pointed at one goes too.
  await endSession();
  redirect(AFTER_DELETION);
}
