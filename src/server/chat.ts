import "server-only";

import { and, asc, eq, gt } from "drizzle-orm";

import type { IntroductionStatus } from "@/config/options";
import { MESSAGE_MAX_CHARS } from "@/config/rules";
import type { Db } from "@/db";
import { introductions, messages } from "@/db/schema";
import { isId } from "@/lib/ids";
import { findContactDetails, tidy } from "@/lib/text-checks";

import { findMember } from "./facts";
import { isLiveAt, statusAt } from "./lapses";
import { fail, type Result } from "./result";
import { profileAccess } from "./visibility";

/**
 * The conversation inside an introduction: text only, between exactly two
 * people, and live only while the introduction is open.
 */

export type ChatMessage = {
  id: number;
  /** True when the reader wrote it. The interface never needs the sender's id. */
  mine: boolean;
  body: string;
  createdAt: Date;
};

export type Conversation = {
  status: IntroductionStatus;
  canSend: boolean;
  messages: ChatMessage[];
};

async function findIntroduction(db: Db, introductionId: string) {
  // An id from the address bar that is not even shaped like one belongs to nobody.
  if (!isId(introductionId)) return null;
  const rows = await db
    .select({
      askerId: introductions.askerId,
      answererId: introductions.answererId,
      status: introductions.status,
      createdAt: introductions.createdAt,
    })
    .from(introductions)
    .where(eq(introductions.id, introductionId))
    .limit(1);
  return rows[0] ?? null;
}

export type ListMessagesError = "not_yours" | "ended";

/**
 * The messages of one introduction, oldest first. Pass `afterId` to get only
 * what has arrived since the last one already on screen (the page asks again
 * every few seconds while it is visible).
 */
export async function listMessages(
  db: Db,
  userId: string,
  introductionId: string,
  options: { afterId?: number },
  now: Date,
): Promise<Result<Conversation, ListMessagesError>> {
  const introduction = await findIntroduction(db, introductionId);
  if (!introduction || (introduction.askerId !== userId && introduction.answererId !== userId)) {
    return fail("not_yours", "That conversation is not yours.");
  }
  const otherId = introduction.askerId === userId ? introduction.answererId : introduction.askerId;
  const access = await profileAccess(db, userId, otherId, now);
  const ended = fail("ended", "This introduction has ended, so its conversation is no longer available.");

  // A suspended member sees nobody, and that includes what other people
  // wrote to them. (The pages already send a suspended member to the account
  // page; this covers the polling address too.)
  if ((await findMember(db, userId))?.status === "suspended") return ended;

  // She can always read her own history. He can read the conversation only
  // while the introduction is alive and he may still see her: once it ends,
  // her words leave his screen together with her profile.
  if (introduction.answererId === userId) {
    // An offer whose time ran out is over, whether or not that has been written down.
    if (!isLiveAt(introduction, now) || access === "none") return ended;
  }

  const rows = await db
    .select({ id: messages.id, senderId: messages.senderId, body: messages.body, createdAt: messages.createdAt })
    .from(messages)
    .where(
      and(
        eq(messages.introductionId, introductionId),
        options.afterId === undefined ? undefined : gt(messages.id, options.afterId),
      ),
    )
    .orderBy(asc(messages.id));

  return {
    ok: true,
    status: statusAt(introduction, now),
    // The same test `sendMessage` applies, so the box is shown only when a message would be accepted.
    canSend: introduction.status === "open" && access !== "none",
    messages: rows.map((row) => ({
      id: row.id,
      mine: row.senderId === userId,
      body: row.body,
      createdAt: row.createdAt,
    })),
  };
}

export type SendMessageError = "not_yours" | "not_open" | "bad_text" | "contact_warning";

/**
 * Sends one message.
 *
 * A message that seems to contain a phone number, payment id, email address
 * or link is not blocked: adults are entitled to swap numbers. But the
 * sender is stopped once and told why, and must choose to send it anyway.
 */
export async function sendMessage(
  db: Db,
  userId: string,
  introductionId: string,
  input: { body: string; sendAnyway?: boolean },
  now: Date,
): Promise<Result<{ message: ChatMessage }, SendMessageError>> {
  const introduction = await findIntroduction(db, introductionId);
  if (!introduction || (introduction.askerId !== userId && introduction.answererId !== userId)) {
    return fail("not_yours", "That conversation is not yours.");
  }
  const notOpen = fail("not_open", "Messages can be sent only while the conversation is open.");
  if (introduction.status !== "open") return notOpen;
  // A block, or either account being taken down, stops messages at once even
  // if the introduction itself has not been ended yet.
  const otherId = introduction.askerId === userId ? introduction.answererId : introduction.askerId;
  if ((await profileAccess(db, userId, otherId, now)) === "none") return notOpen;

  const body = tidy(input.body);
  if (body.length < 1) return fail("bad_text", "A message cannot be empty.");
  if (body.length > MESSAGE_MAX_CHARS) {
    return fail("bad_text", `A message can be at most ${MESSAGE_MAX_CHARS} characters.`);
  }

  if (findContactDetails(body).length > 0 && input.sendAnyway !== true) {
    return fail(
      "contact_warning",
      "This looks like it contains a phone number, payment id, email address or link. Moving off the app early is the commonest pattern in scams. Do you want to send it anyway?",
    );
  }

  const [saved] = await db
    .insert(messages)
    .values({ introductionId, senderId: userId, body, createdAt: now })
    .returning({ id: messages.id, body: messages.body, createdAt: messages.createdAt });
  return { ok: true, message: { id: saved.id, mine: true, body: saved.body, createdAt: saved.createdAt } };
}
