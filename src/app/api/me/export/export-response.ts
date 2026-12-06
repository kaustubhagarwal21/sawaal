import { isoDay } from "@/app/(app)/account/dates";
import { APP_NAME } from "@/config/brand";

/**
 * The replies of the "download my data" route, kept apart from the route so
 * that they can be tested without a signed-in browser.
 *
 * Everything here is one person's data, so no reply may be kept by the
 * browser's cache or by anything between the browser and the server.
 */

const PRIVATE = "private, no-store";

/** A refusal the page's script or the browser can read: a short code and a sentence. */
export function refusal(status: number, error: string, message: string): Response {
  return Response.json({ error, message }, { status, headers: { "Cache-Control": PRIVATE } });
}

/** "sawaal-my-data-2026-12-06.json": the day in India, so the newest download sorts last. */
export function exportFileName(now: Date): string {
  return `${APP_NAME.toLowerCase()}-my-data-${isoDay(now)}.json`;
}

/**
 * The member's data as a file to save rather than a page to show. It is
 * indented, so that a person can read it as well as a program.
 */
export function exportFile(data: object, now: Date): Response {
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName(now)}"`,
      "Cache-Control": PRIVATE,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
