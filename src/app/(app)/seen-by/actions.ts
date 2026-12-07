"use server";

import { redirect } from "next/navigation";

import { looksLikeId } from "@/components/safety/ids";
import { problem, type FormState } from "@/lib/form-state";
import { memberContext } from "@/server/context";
import { closeIntroduction, withdraw } from "@/server/introductions";
import { takeBackAnswer } from "@/server/safety";

/**
 * Ending someone's view of my profile, straight from the Seen-by list.
 *
 * Each action passes one request to the server, which checks that it is
 * mine to make. On success the list is drawn again with a sentence saying
 * what changed; the line itself has gone, which is the point.
 */

/**
 * "Stop showing my profile to this person", for someone whose question I
 * answered and who has not introduced herself. It names my own answer, so her
 * id never reaches me, and the server takes that answer back: I do not know
 * who she is, so I act on my answer, not on her (`takeBackAnswer`).
 *
 * It never blocks anyone: the page says so before I press it. Should she have
 * introduced herself through that answer since the page was drawn, the server
 * changes nothing and says so, and the sentence appears beside the button. My
 * introductions then name her, and blocking her is a choice made there.
 */
export async function stopShowingAction(answerId: string): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(answerId)) return problem("We could not find that answer.");

  const result = await takeBackAnswer(db, member.userId, answerId, now);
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
