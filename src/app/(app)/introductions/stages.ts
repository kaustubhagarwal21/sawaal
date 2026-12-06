import type { IntroductionStatus } from "@/config/options";
import { MAX_INTRODUCTIONS_PER_QUESTION, RESPONSE_WINDOW_HOURS } from "@/config/rules";

import { counted, momentLabel } from "./when";

/**
 * The words and groupings of the introductions list and the conversation
 * page, kept apart from the pages so that each rule can be tested.
 */

/** Where an introduction sits on the list. */
export type Stage = "waiting" | "open" | "ended";

export type Side = "asker" | "answerer";

/**
 * waiting  introduced, and still inside the time he has to respond
 * open     he said yes and they are talking
 * ended    everything else
 *
 * An introduction still marked as waiting after its time ran out is shown as
 * ended. The server ends it the next time it settles lapses; until then the
 * screen must not offer a yes that the server would refuse.
 */
export function stageOf(status: IntroductionStatus, respondBy: Date, now: Date): Stage {
  if (status === "open") return "open";
  if (status === "offered") return now <= respondBy ? "waiting" : "ended";
  return "ended";
}

export function groupByStage<T>(items: readonly T[], stage: (item: T) => Stage): Record<Stage, T[]> {
  const groups: Record<Stage, T[]> = { waiting: [], open: [], ended: [] };
  for (const item of items) groups[stage(item)].push(item);
  return groups;
}

/** A first name, or a neutral stand-in in the rare case that there is none to show. */
export function nameFor(firstName: string): string {
  const name = firstName.trim();
  return name === "" ? "the other person" : name;
}

function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The same, to begin a sentence or to stand on a line of its own. */
export function nameToStart(firstName: string): string {
  return capitalised(nameFor(firstName));
}

/**
 * How an introduction ended, in the same words the server's notices use.
 *
 * A closed conversation is described the same way whoever closed it, and
 * however: a block also closes a conversation, and the person blocked must
 * not be able to tell a block from an ordinary goodbye.
 */
export function endedSentence(status: IntroductionStatus, side: Side, otherFirstName: string): string {
  const name = nameToStart(otherFirstName);
  switch (status) {
    case "offered": // still marked as waiting, but the time to respond has run out
    case "lapsed":
      return side === "asker"
        ? `${name} did not respond within ${RESPONSE_WINDOW_HOURS} hours, so the introduction ended.`
        : `You did not respond within ${RESPONSE_WINDOW_HOURS} hours, so the introduction ended.`;
    case "declined":
      return side === "asker" ? `${name} did not take up the introduction.` : "You stepped back.";
    case "withdrawn":
      return side === "asker"
        ? "You withdrew the introduction."
        : `${name} withdrew the introduction, as anyone here may at any time.`;
    case "closed":
      return "The conversation has ended.";
    case "open":
      return "The conversation is open.";
  }
}

/** "12 messages, the last on Tue 8 Dec, 2:30 pm." */
export function conversationSummary(messageCount: number, lastMessageAt: Date | null): string {
  if (messageCount === 0 || lastMessageAt === null) return "No messages yet.";
  return `${counted(messageCount, "message")}, the last on ${momentLabel(lastMessageAt)}.`;
}

/** What each of the two has said about meeting. Null when neither has said anything. */
export function metSentence(metByMe: boolean, metByOther: boolean, otherFirstName: string): string | null {
  if (metByMe && metByOther) return "You both said you met.";
  if (metByMe) return "You said you met.";
  if (metByOther) return `${nameToStart(otherFirstName)} said you met.`;
  return null;
}

/**
 * What an empty list says, by what this member can do. An introduction
 * always starts from an answer, so the sentence says which side of that the
 * member is on.
 */
export function noIntroductionsYet(roles: { canAsk: boolean; canAnswer: boolean }): string[] {
  const lines: string[] = [];
  if (roles.canAsk) {
    lines.push(
      `When you read the answers to your question, you can introduce yourself to the people who wrote the ones you like, up to ${MAX_INTRODUCTIONS_PER_QUESTION} for each question. Those introductions appear here.`,
    );
  }
  if (roles.canAnswer) {
    lines.push(
      `When the person who asked a question likes your answer, they can introduce themselves to you. It appears here, and you then have ${RESPONSE_WINDOW_HOURS} hours to say yes or step back.`,
    );
  }
  if (lines.length === 0) {
    lines.push("Every introduction starts from a question and an answer to it. Once you can ask or answer, they appear here.");
  }
  return lines;
}
