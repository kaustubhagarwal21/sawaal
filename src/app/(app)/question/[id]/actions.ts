"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { FOLLOWUP_PRESETS } from "@/content/question-cards";
import { problem, type FormState } from "@/lib/form-state";
import { askFollowup, decideAnswer, passTheRest, tagAnswer } from "@/server/answers";
import { memberContext } from "@/server/context";
import { isId } from "@/server/eligibility";
import { introduce } from "@/server/introductions";
import { closeQuestion } from "@/server/questions";

import { followupTextFrom, toggledTags } from "../question-view";

/**
 * What she does on the screen where she reads the answers to her question.
 *
 * Each action finds out again who is acting, calls one server function, and
 * either moves her on or redraws the page. The server functions check that
 * the answer or question is hers; a failure comes back as their sentence,
 * shown as it is. On success nothing is said: the mark in the margin is the
 * reply.
 */

function textOf(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Keep or pass. */
export async function decideAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  // The value comes from a form, so `decideAnswer` checks it is "keep" or "pass" before using it.
  const decision = textOf(formData, "decision") as "keep" | "pass";
  const decided = await decideAnswer(db, member.userId, textOf(formData, "answerId"), { decision }, now);
  if (!decided.ok) return problem(decided.message);
  refresh();
  return null;
}

/** One tap on a tag turns it on or off; the other tags stay as they were. */
export async function tagAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const current = formData.getAll("current").filter((value): value is string => typeof value === "string");
  const tags = toggledTags(current, textOf(formData, "tag"));
  const tagged = await tagAnswer(db, member.userId, textOf(formData, "answerId"), tags, now);
  if (!tagged.ok) return problem(tagged.message);
  refresh();
  return null;
}

/** Her one follow-up on a kept answer: a ready-made one or her own words. */
export async function followupAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const chosen = followupTextFrom(textOf(formData, "followup"), textOf(formData, "followupText"), FOLLOWUP_PRESETS);
  if (!chosen.ok) return problem(chosen.message);
  const asked = await askFollowup(db, member.userId, textOf(formData, "answerId"), chosen.text, now);
  if (!asked.ok) return problem(asked.message);
  refresh();
  return null;
}

/** She introduces herself to the writer of one answer, and goes to the introduction. */
export async function introduceAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const answerId = textOf(formData, "answerId");
  // `introduce` looks the answer up as given, and a value that is not shaped like an id would fail in the database.
  if (!isId(answerId)) return problem("That answer was not written to a question of yours.");
  const made = await introduce(db, member.userId, answerId, textOf(formData, "openingLine"), now);
  if (!made.ok) return problem(made.message);
  redirect(`/chat/${made.introductionId}`);
}

/** Every answer she has not decided on is passed, so nothing stands between her and her next question. */
export async function passTheRestAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const passed = await passTheRest(db, member.userId, textOf(formData, "questionId"), now);
  if (!passed.ok) return problem(passed.message);
  refresh();
  return null;
}

/** No new answers; the ones already here stay for her to decide on. */
export async function closeQuestionAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const closed = await closeQuestion(db, member.userId, textOf(formData, "questionId"), now);
  if (!closed.ok) return problem(closed.message);
  refresh();
  return null;
}
