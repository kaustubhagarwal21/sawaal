import { APP_NAME } from "@/config/brand";
import type { IntroductionStatus } from "@/config/options";
import { SAFETY_CARD_AFTER_MESSAGES } from "@/config/rules";

import { dayLabel } from "../introductions/when";

/**
 * Messages as the conversation page holds them in the browser.
 *
 * The page draws the conversation once on the server, then asks the polling
 * route every few seconds for anything newer and adds it. Messages carry no
 * sender id, only whether the reader wrote them, and their time as text so
 * that they travel to the browser unchanged.
 */

export type MessageLine = { id: number; mine: boolean; body: string; at: string };

/** What the polling route answers with. */
export type PollReply = { messages: MessageLine[]; status: IntroductionStatus; canSend: boolean };

/** One message from the server, ready to send to the browser. */
export function toLine(message: { id: number; mine: boolean; body: string; createdAt: Date }): MessageLine {
  return { id: message.id, mine: message.mine, body: message.body, at: message.createdAt.toISOString() };
}

/**
 * Adds what has just arrived to what is on screen. A message can arrive
 * twice (once when it is sent from this page, again in the next poll), so
 * each is kept once, and they stay in the order the server stored them.
 */
export function mergeMessages(current: readonly MessageLine[], incoming: readonly MessageLine[]): MessageLine[] {
  if (incoming.length === 0) return [...current];
  const byId = new Map<number, MessageLine>();
  for (const message of current) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** The newest message's id, or 0 when there are none: the point the next poll asks "anything after this?". */
export function lastIdOf(messages: readonly MessageLine[]): number {
  return messages.reduce((highest, message) => Math.max(highest, message.id), 0);
}

/** Messages under the day they were sent, in order, for a conversation that runs over several days. */
export function byDay(messages: readonly MessageLine[]): { day: string; messages: MessageLine[] }[] {
  const days: { day: string; messages: MessageLine[] }[] = [];
  for (const message of messages) {
    const day = dayLabel(new Date(message.at));
    const last = days[days.length - 1];
    if (last && last.day === day) last.messages.push(message);
    else days.push({ day, messages: [message] });
  }
  return days;
}

/** The "meeting safely" card appears once the two have written this much to each other. */
export function showsSafetyCard(messageCount: number): boolean {
  return messageCount >= SAFETY_CARD_AFTER_MESSAGES;
}

/** A text to copy and send to a friend before a first meeting, with blanks to fill in. */
export function sharePlanText(otherFirstName: string): string {
  return (
    `I am meeting ${otherFirstName}, someone I met on ${APP_NAME}, at [place] on [day] at [time]. ` +
    "I will message you by [time] to say I am fine. If you do not hear from me, please call me."
  );
}
