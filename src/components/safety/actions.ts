"use server";

import { refresh } from "next/cache";

import { done, problem, type FormState } from "@/lib/form-state";
import { memberContext } from "@/server/context";
import { blockByAnswer, blockMember, reportByAnswer, reportMember } from "@/server/safety";

import { BLOCKED_SENTENCE, blockedSentence, reportFiledSentence } from "./sentences";
import { introductionFromForm, targetFromForm } from "./target";

/**
 * Block and report, from whichever screen the menu sits on.
 *
 * Both are public endpoints like every form action, so each one checks again
 * who is acting and lets the server decide whether they may do this to that
 * person. When the target is an answer, the server works out who asked the
 * question, so the asker's id never has to reach the writer's browser.
 */

const NO_TARGET = "We could not find that person.";

export async function blockAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const target = targetFromForm(formData);
  if (!target) return problem(NO_TARGET);

  // Through an answer the server blocks the person who asked only if he has
  // been told who she is; otherwise it takes his answer back, and says so.
  let sentence = BLOCKED_SENTENCE;
  if (target.kind === "member") {
    const blocked = await blockMember(db, member.userId, target.memberId, now);
    if (!blocked.ok) return problem(blocked.message);
  } else {
    const result = await blockByAnswer(db, member.userId, target.answerId, now);
    if (!result.ok) return problem(result.message);
    sentence = blockedSentence(result.outcome);
  }

  // A block ends introductions and closes profiles, and taking an answer back
  // closes what it opened, so the screen behind the menu must be drawn again
  // from what is now true.
  refresh();
  return done(sentence);
}

export async function reportAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  const target = targetFromForm(formData);
  if (!target) return problem(NO_TARGET);

  const category = String(formData.get("category") ?? "");
  const details = String(formData.get("details") ?? "");
  // A report from a conversation names its introduction, so that an upheld
  // report can return a fee. Through an answer, the server finds it itself.
  const result =
    target.kind === "member"
      ? await reportMember(
          db,
          member.userId,
          { subjectId: target.memberId, introductionId: introductionFromForm(formData), category, details },
          now,
        )
      : await reportByAnswer(db, member.userId, target.answerId, { category, details }, now);
  if (!result.ok) return problem(result.message);

  // No refresh here: a report that hides a profile at once would otherwise
  // pull the page out from under the sentence that explains what happened.
  return done(reportFiledSentence(result.hiddenNow));
}
