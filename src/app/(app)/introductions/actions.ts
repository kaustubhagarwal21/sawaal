"use server";

import { refresh } from "next/cache";

import { looksLikeId } from "@/components/safety/ids";
import { done, problem, type FormState } from "@/lib/form-state";
import { memberContext } from "@/server/context";
import { withdraw } from "@/server/introductions";

/**
 * Withdrawing an introduction straight from the list. The server checks that
 * the introduction is hers and still going; this only passes the request on.
 * Bound to the introduction's id on the page; the form itself carries nothing.
 */
export async function withdrawFromListAction(introductionId: string): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(introductionId)) return problem("That introduction is not one you made.");

  const result = await withdraw(db, member.userId, introductionId, "", now);
  if (!result.ok) return problem(result.message);

  refresh();
  return done("You withdrew the introduction. They can no longer see your profile.");
}
