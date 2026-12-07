import { TAKEN_BACK_SENTENCE } from "@/components/safety/sentences";

import { nameToStart } from "../introductions/stages";
import { dayLabel } from "../introductions/when";

/**
 * The words of the Seen-by list.
 *
 * Seen by is the mirror of the visibility rule: everyone who can open my
 * profile right now, why, and until when. Its first duty is to the person
 * who asked a question I answered and has not introduced herself: she can
 * read my profile, and I must learn nothing about who she is. So her line
 * names her question, never her, and carries no id of hers at all.
 */

/** One entry as the server's `whoCanSeeMe` returns it (the shape agreed on 6 Dec). */
export type SeenByInput = {
  key: string;
  viewerName: string | null;
  reason: "i_answered" | "i_introduced_myself";
  access: "intro" | "full";
  since: Date;
  until: Date | null;
  questionText: string;
  answerId: string;
  introductionId: string | null;
  lastOpenedAt: Date | null;
};

export type SeenByAction =
  /** End an unnamed asker's view through my own answer: the server takes that answer back. */
  | { kind: "stop_showing"; answerId: string }
  | { kind: "withdraw"; introductionId: string }
  | { kind: "close"; introductionId: string }
  | { kind: "go"; introductionId: string };

export type SeenByLine = {
  key: string;
  /** A first name once the two have been introduced; null for an asker who has not introduced herself. */
  name: string | null;
  who: string;
  sees: string;
  since: string;
  /** Null on a line that does not name the person: it says nothing about opening at all. */
  opened: string | null;
  /** Whether they have opened the profile, for the tick in the margin. */
  hasOpened: boolean;
  actions: SeenByAction[];
};

function quoted(text: string): string {
  return `“${text}”`;
}

/**
 * Closes a sentence with a full stop, unless it already ends on a quoted
 * question that carries its own (a full stop, a question mark or an
 * exclamation mark inside the closing quote): never “...Sunday.”.
 */
function sentence(text: string): string {
  return /[.?!]”?$/.test(text) ? text : `${text}.`;
}

export function seenByLine(entry: SeenByInput): SeenByLine {
  const question = quoted(entry.questionText);

  // Someone whose question I answered and who has not introduced herself.
  // Nothing about opening: a person opens a profile, not a question, so one
  // shared time on two of her lines would tie both questions to one person.
  if (entry.viewerName === null) {
    return {
      key: entry.key,
      name: null,
      who: `The person who asked ${question} can see your profile ${entry.until ? `until ${dayLabel(entry.until)}` : "for now"}.`,
      sees: "They see your whole profile, because you answered their question. You see nothing of theirs.",
      since: `Since you answered on ${dayLabel(entry.since)}.`,
      opened: null,
      hasOpened: false,
      actions: [{ kind: "stop_showing", answerId: entry.answerId }],
    };
  }

  // The day, never the minute. A record of an open says who opened whose
  // profile and when, not which question it was for, so the moment she opens
  // it while reading the answers to another of her questions would line up
  // with that question's "read" notice and tie the unnamed question to her.
  const hasOpened = entry.lastOpenedAt !== null;
  const openedOn = entry.lastOpenedAt ? dayLabel(entry.lastOpenedAt) : "";
  const name = nameToStart(entry.viewerName);
  const opened = hasOpened ? `${name} opened it on ${openedOn}.` : `${name} has not opened it.`;
  const go: SeenByAction[] = entry.introductionId ? [{ kind: "go", introductionId: entry.introductionId }] : [];

  // Someone whose question I answered, who then introduced themselves to me.
  if (entry.reason === "i_answered") {
    return {
      key: entry.key,
      name,
      who: `${name}, who asked ${question}, introduced themselves to you.`,
      sees: "They can see your whole profile while the introduction lasts.",
      since: `Since you answered on ${dayLabel(entry.since)}.`,
      opened,
      hasOpened,
      actions: go,
    };
  }

  // Someone I introduced myself to. A withdrawal is open to me at any time,
  // while waiting and while talking alike (the server's rule); once we are
  // talking, closing the conversation is offered too.
  const end: SeenByAction[] = entry.introductionId
    ? [
        { kind: "withdraw", introductionId: entry.introductionId },
        ...(entry.access === "full" ? [{ kind: "close" as const, introductionId: entry.introductionId }] : []),
      ]
    : [];
  return {
    key: entry.key,
    name,
    who: sentence(`You introduced yourself to ${name}, who answered ${question}`),
    sees:
      entry.access === "intro"
        ? `${name} sees a little of your profile until they say yes: your first name, age, photo, city and your three lines. After a yes, all of it.`
        : `${name} said yes and can see your whole profile.`,
    since: `Since ${dayLabel(entry.since)}.`,
    opened,
    hasOpened,
    actions: [...end, ...go],
  };
}

/**
 * What "Seen by 0 people" means, by what this member can do. It is the
 * product's first promise, so it says plainly how anyone comes to be here.
 */
export function whySeenByNobody(roles: { canAsk: boolean; canAnswer: boolean }): string[] {
  const ways: string[] = [];
  if (roles.canAnswer) ways.push("when you answer someone's question, the person who asked can read your profile while they decide");
  if (roles.canAsk) ways.push("when you introduce yourself to someone who answered your question, they can see a little of it, and the rest if they say yes");
  const lines = ["Nobody is listed here, and nobody can search for you or browse to you."];
  if (ways.length > 0) lines.push(`Your profile opens only through something you do: ${ways.join("; and ")}.`);
  lines.push("Whoever can see it appears here, with the reason, and you can end it.");
  return lines;
}

/**
 * The sentence shown after an action on this page has taken someone off the
 * list. "Stopped" took his answer back, and its sentence speaks of that answer
 * only: the person who asked may still see his profile through something else
 * between them, which he may not know of. Nothing on this page blocks anyone
 * (see `stopShowingAction`), so there is no sentence that says it did.
 */
export function afterChange(done: string | undefined): string | null {
  switch (done) {
    case "withdrawn":
      return "You withdrew the introduction. They can no longer see your profile.";
    case "closed":
      return "The conversation is closed. They can no longer see your profile.";
    case "stopped":
      return TAKEN_BACK_SENTENCE;
    default:
      return null;
  }
}
