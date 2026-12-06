import type { NextRequest } from "next/server";

import { looksLikeId } from "@/components/safety/ids";
import { getDb } from "@/db";
import { getCurrentUser } from "@/server/auth/current-user";
import { appNow } from "@/server/clock";
import { getPhotoFor } from "@/server/profiles";

/**
 * GET /api/photo/[memberId]
 *
 * A member's photo, under exactly the rule that guards the profile: the
 * server's `getPhotoFor` asks the same visibility question first. Anyone who
 * may not see the profile gets "not found", whether or not there is a photo,
 * so the route cannot be used to find out who has one.
 *
 *   401  nobody is signed in
 *   404  no photo, or no right to see it
 */

const NO_STORE = "private, no-store";

/**
 * Stored pictures are either SVG markup (the monograms used in the demo) or
 * an uploaded image kept as base64 text.
 */
const SVG = "image/svg+xml";

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/photo/[memberId]">) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401, headers: { "Cache-Control": NO_STORE } });

  const { memberId } = await ctx.params;
  if (!looksLikeId(memberId)) return new Response(null, { status: 404, headers: { "Cache-Control": NO_STORE } });

  const db = await getDb();
  const photo = await getPhotoFor(db, user.id, memberId, await appNow(db));
  if (!photo) return new Response(null, { status: 404, headers: { "Cache-Control": NO_STORE } });

  const body = photo.contentType === SVG ? photo.data : new Uint8Array(Buffer.from(photo.data, "base64"));
  return new Response(body, {
    headers: {
      "Content-Type": photo.contentType,
      // A photo is personal data shown to one viewer under a rule that can
      // change at any moment (a withdrawal, a block), so it is never cached.
      "Cache-Control": NO_STORE,
      // An SVG is a document that could carry script if someone opened it on
      // its own. These stop the browser guessing the type and running anything.
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
