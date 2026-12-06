"use server";

import { redirect } from "next/navigation";

import { looksLikeId } from "@/components/safety/ids";
import { problem, type FormState } from "@/lib/form-state";
import { memberContext } from "@/server/context";
import { closeIntroduction, withdraw } from "@/server/introductions";
import { blockByAnswer } from "@/server/safety";

/**
 * Ending someone's view of my profile, straight from the Seen-by list.
 *
 * Each action passes one request to the server, which checks that it is
 * mine to make. On success the list is drawn again with a sentence saying
 * what changed; the line itself has gone, which is the point.
 */

/**
 * "Stop showing my profile to this person", for someone whose question I
 * answered and who has not introduced herself. It names my own answer, and
 * the server blocks whoever asked the question, so her id never reaches me.
 */
export async function stopShowingAction(answerId: string): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(answerId)) return problem("We could not find that answer.");

  const result = await blockByAnswer(db, member.userId, answerId, now);
  if (!result.ok) return problem(result.message);
  redirect("/seen-by?done=stopped");
}

export async function withdrawHereAction(introductionId: string): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(introductionId)) return problem("That introduction is not one you made.");

  const result = await withdraw(db, member.userId, introductionId, "", now);
  if (!result.ok) return problem(result.message);
  redirect("/seen-by?done=withdrawn");
}

export async function closeHereAction(introductionId: string): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(introductionId)) return problem("That conversation is not yours.");

  const result = await closeIntroduction(db, member.userId, introductionId, "", now);
  if (!result.ok) return problem(result.message);
  redirect("/seen-by?done=closed");
}
