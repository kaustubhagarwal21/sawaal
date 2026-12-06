"use server";

import { refresh } from "next/cache";

import { problem, type FormState } from "@/lib/form-state";
import { founderContext } from "@/server/context";
import { isId } from "@/server/eligibility";
import { resolveReport } from "@/server/safety";

/**
 * The founder's decision on one report: dismiss, warn or suspend, whichever
 * button was pressed.
 *
 * The page names the report; the button names the decision. The server
 * checks again that the reader is the founder, that the decision is one of
 * the three, and that the report has not been decided already. On success
 * the queue is drawn again, and the report has moved to the decided list.
 */
export async function decideReportAction(
  reportId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { db, user, now } = await founderContext();
  // Looked up as given, and a value not shaped like an id would fail in the database.
  if (!isId(reportId)) return problem("We could not find that report.");

  const action = formData.get("action");
  const decided = await resolveReport(db, user.id, reportId, typeof action === "string" ? action : "", now);
  if (!decided.ok) return problem(decided.message);
  refresh();
  return null;
}
