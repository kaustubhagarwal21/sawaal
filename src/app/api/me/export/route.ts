import { getDb } from "@/db";
import { exportMyData } from "@/server/account";
import { getCurrentUser } from "@/server/auth/current-user";
import { appNow } from "@/server/clock";

import { exportFile, refusal } from "./export-response";

/**
 * GET /api/me/export
 *
 * Everything held about the signed-in member, as one JSON file to download.
 * What goes in and what is left out (other people's words, what an asker
 * decided about an answer) is decided by the server's `exportMyData`; this
 * route only checks who is asking and hands the file over. It answers with
 * status codes, never redirects, because a download is not a page.
 *
 *   401  nobody is signed in
 *   404  the account no longer exists
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return refusal(401, "signed_out", "Sign in to download your data.");

  const db = await getDb();
  const now = await appNow(db);
  const data = await exportMyData(db, user.id, now);
  if (!data) return refusal(404, "not_found", "We could not find that account.");

  return exportFile(data, now);
}
