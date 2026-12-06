"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { done, problem, type FormState } from "@/lib/form-state";
import { replyToFollowup, submitAnswer } from "@/server/answers";
import { memberContext } from "@/server/context";

/**
 * The two things an answerer sends: an answer, and a reply to the one
 * follow-up question he may be asked.
 *
 * Each action finds out again who is acting, because an action is a public
 * address that anyone can post to. The ids bound by the page are only
 * suggestions: the server functions check that the question may be answered
 * by him, or that the answer is his.
 */

function textField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** "Send my answer". On success he goes back to his home screen, where the answer now shows as waiting to be read. */
export async function sendAnswerAction(questionId: string, _previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const result = await submitAnswer(
    db,
    member.userId,
    questionId,
    { text: textField(formData, "answer"), pasted: formData.get("pasted") === "yes" },
    now,
  );
  if (!result.ok) return problem(result.message);
  redirect("/home");
}

/** "Send my reply" to a follow-up. Replying costs nothing from his weekly allowance. */
export async function replyToFollowupAction(answerId: string, _previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const result = await replyToFollowup(db, member.userId, answerId, textField(formData, "reply"), now);
  if (!result.ok) return problem(result.message);
  refresh();
  return done("Your reply was sent.");
}
