"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { DEMO_MODE } from "@/config/demo";
import { DEMO_STEP_HOURS } from "@/config/rules";
import { advanceClock } from "@/server/clock";
import { signedInContext } from "@/server/context";

import { ensureDemo } from "./engine";
import { restoreEvaluators } from "./evaluators";

/**
 * The two buttons in the demo bar. They exist only in demo mode, and they
 * act on the one shared demo city, so they are open to anyone signed in and
 * to nobody else.
 */

/**
 * Moves the app's clock on by one evening and lets the personas catch up
 * with it, so that a reviewer sees in a moment what an evening would bring:
 * answers arriving, answers read, a reply to an introduction.
 */
export async function letAnEveningPassAction(): Promise<void> {
  if (!DEMO_MODE) return;
  const { db } = await signedInContext();
  const now = await advanceClock(db, DEMO_STEP_HOURS);
  await ensureDemo(db, now);
  refresh();
}

/** Puts the five evaluator personas back as they started, at the app's present time, and goes to the front page. */
export async function resetDemoAction(): Promise<void> {
  if (!DEMO_MODE) return;
  const { db, now } = await signedInContext();
  await restoreEvaluators(db, now);
  redirect("/");
}
