"use server";

import { refresh } from "next/cache";

import { done, problem, type FormState } from "@/lib/form-state";
import { memberContext } from "@/server/context";
import { updateProfile } from "@/server/members";

import { profileInputFrom } from "./profile-view";

/**
 * Saving the profile form. Who is acting is found out again here (a form can
 * be posted by anyone), and the server's `updateProfile` checks every line:
 * its length, that it carries no contact details, and that none of the three
 * lines is left empty once the profile is in use.
 */
export async function saveProfileAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const saved = await updateProfile(db, member.userId, profileInputFrom(formData), now);
  if (!saved.ok) return problem(saved.message);

  refresh();
  return done("Saved. What others see, further down, has changed with it.");
}
