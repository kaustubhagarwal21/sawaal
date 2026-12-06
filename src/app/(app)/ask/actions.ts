"use server";

import { redirect } from "next/navigation";

import { problem, type FormState } from "@/lib/form-state";
import { memberContext } from "@/server/context";
import { countEligible } from "@/server/eligibility";
import { postQuestion } from "@/server/questions";

import { eligibleSentence, readFilters, readQuestionForm } from "./ask-form";

/**
 * Posts her question and takes her to it. Every check (may she ask now, her
 * words, her filters) is made by `postQuestion`; its sentence is shown as it
 * is when one fails.
 */
export async function postQuestionAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const read = readQuestionForm(formData);
  if (!read.ok) return problem(read.message);

  const posted = await postQuestion(db, member.userId, read.input, now);
  if (!posted.ok) return problem(posted.message);
  redirect(`/question/${posted.questionId}`);
}

/**
 * Roughly how many people fit the choices she is making, in words, or null
 * while the choices are incomplete. The exact count stays here: only the
 * coarse sentence is sent back to the browser.
 */
export async function eligibleCountAction(choices: unknown): Promise<string | null> {
  const { db, member, now } = await memberContext();
  const filters = readFilters(choices);
  if (filters === null) return null;
  return eligibleSentence(await countEligible(db, member.userId, filters, now));
}
