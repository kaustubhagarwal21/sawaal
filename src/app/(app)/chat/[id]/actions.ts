"use server";

import { refresh } from "next/cache";

import { looksLikeId } from "@/components/safety/ids";
import { done, problem, type FormState } from "@/lib/form-state";
import { sendMessage } from "@/server/chat";
import { memberContext } from "@/server/context";
import { closeIntroduction, markMet, respondYes, stepBack, withdraw } from "@/server/introductions";

import { toLine, type MessageLine } from "../messages";

/**
 * What either person can do on the page of one introduction.
 *
 * Each action is a public endpoint: it reads who is signed in again, passes
 * the request to one server function, and that function decides whether
 * this person may do this to this introduction. The introduction's id is
 * bound on the page, but it comes back from the browser, so its shape is
 * checked before it reaches the database.
 */

const NOT_YOURS = "That introduction is not yours.";

/**
 * He says yes. The payment is a test: no provider is connected, so the
 * server records a test order and the page says plainly that no money moved.
 *
 * The form carries the price the page showed him. If the server's price is
 * different by now, nothing happens: the page is drawn again with the real
 * price, under the server's sentence saying so.
 */
export async function respondYesAction(introductionId: string, _previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(introductionId)) return problem(NOT_YOURS);

  const useWaiver = formData.get("useWaiver") === "yes";
  const agreedBasis = String(formData.get("feeBasis") ?? "");
  const result = await respondYes(
    db,
    member.userId,
    introductionId,
    { useWaiver, simulatePayment: "success", agreedBasis },
    now,
  );
  if (!result.ok) {
    if (result.error === "price_changed") refresh();
    return problem(result.message);
  }

  refresh();
  return done("You said yes. The conversation is open.");
}

export async function stepBackAction(introductionId: string): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(introductionId)) return problem(NOT_YOURS);

  const result = await stepBack(db, member.userId, introductionId, now);
  if (!result.ok) return problem(result.message);

  refresh();
  return done("You stepped back.");
}

export async function withdrawAction(introductionId: string, _previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(introductionId)) return problem(NOT_YOURS);

  const result = await withdraw(db, member.userId, introductionId, String(formData.get("reason") ?? ""), now);
  if (!result.ok) return problem(result.message);

  refresh();
  return done("You withdrew the introduction.");
}

export async function closeAction(introductionId: string, _previous: FormState, formData: FormData): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(introductionId)) return problem(NOT_YOURS);

  const result = await closeIntroduction(db, member.userId, introductionId, String(formData.get("reason") ?? ""), now);
  if (!result.ok) return problem(result.message);

  refresh();
  return done("The conversation is closed.");
}

export async function markMetAction(introductionId: string): Promise<FormState> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(introductionId)) return problem(NOT_YOURS);

  const result = await markMet(db, member.userId, introductionId, now);
  if (!result.ok) return problem(result.message);

  refresh();
  return done("Noted. Thank you for telling us.");
}

/** What the message box hears back after pressing Send. */
export type SendResult =
  | { kind: "sent"; message: MessageLine }
  /** The server wants a second yes first: it shows its sentence and offers "Send anyway". */
  | { kind: "confirm"; text: string }
  | { kind: "problem"; text: string };

/**
 * Sends one message. Called from the conversation's own script rather than
 * as a plain form, so that the message appears at once without redrawing the
 * page. Its arguments come straight from the browser, so each is checked.
 */
export async function sendMessageAction(introductionId: unknown, body: unknown, sendAnyway: unknown): Promise<SendResult> {
  const { db, member, now } = await memberContext();
  if (!looksLikeId(introductionId)) return { kind: "problem", text: NOT_YOURS };
  if (typeof body !== "string") return { kind: "problem", text: "A message cannot be empty." };

  const result = await sendMessage(db, member.userId, introductionId, { body, sendAnyway: sendAnyway === true }, now);
  if (!result.ok) {
    return result.error === "contact_warning"
      ? { kind: "confirm", text: result.message }
      : { kind: "problem", text: result.message };
  }
  return { kind: "sent", message: toLine(result.message) };
}
