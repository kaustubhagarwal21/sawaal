import type { NextRequest } from "next/server";

import { toLine, type PollReply } from "@/app/(app)/chat/messages";
import { looksLikeId } from "@/components/safety/ids";
import { getDb } from "@/db";
import { ensureDemo } from "@/demo/engine";
import { getCurrentUser } from "@/server/auth/current-user";
import { listMessages } from "@/server/chat";
import { appNow } from "@/server/clock";

/**
 * GET /api/chat/[id]/messages?after=<last message id>
 *
 * What an open conversation page asks every few seconds: the messages newer
 * than the last one it has, and whether the conversation is still open.
 * Only the two people in the introduction get an answer. The replies are
 * status codes, never redirects, because the caller is a script.
 *
 *   401  nobody is signed in
 *   400  "after" is not a message id
 *   404  no such introduction, or not this member's
 *   410  this member can no longer read it (it ended and was taken from his view)
 */

/** Nothing here may be kept by a browser or anything between it and the server. */
const PRIVATE = { "Cache-Control": "private, no-store" };

function refusal(status: number, error: string, message?: string): Response {
  return Response.json(message ? { error, message } : { error }, { status, headers: PRIVATE });
}

export async function GET(request: NextRequest, ctx: RouteContext<"/api/chat/[id]/messages">) {
  const user = await getCurrentUser();
  if (!user) return refusal(401, "signed_out");

  const { id } = await ctx.params;
  if (!looksLikeId(id)) return refusal(404, "not_found");

  const after = request.nextUrl.searchParams.get("after");
  let afterId: number | undefined;
  if (after !== null) {
    if (!/^\d{1,15}$/.test(after)) return refusal(400, "bad_after");
    afterId = Number(after);
  }

  const db = await getDb();
  const now = await appNow(db);
  // In the demo, a persona's reply that has fallen due is written before the new messages are read.
  await ensureDemo(db, now);
  const result = await listMessages(db, user.id, id, { afterId }, now);
  if (!result.ok) {
    return result.error === "not_yours" ? refusal(404, "not_found") : refusal(410, result.error, result.message);
  }

  const reply: PollReply = { messages: result.messages.map(toLine), status: result.status, canSend: result.canSend };
  return Response.json(reply, { headers: PRIVATE });
}
