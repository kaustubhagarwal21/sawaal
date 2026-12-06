import { looksLikeId } from "./ids";

/**
 * Who a block or a report is aimed at.
 *
 * member  a person whose id the viewer may already hold: someone who answered
 *         her question, or someone she introduced herself to.
 * answer  the person who asked the question this answer was written to. The
 *         writer of an answer must never hold that person's id before she has
 *         introduced herself, so the form names his own answer instead and the
 *         server works out who asked it.
 */
export type BlockReportTarget = { kind: "member"; memberId: string } | { kind: "answer"; answerId: string };

/** What a form carries, in two hidden fields, so that its action knows the target. */
export function targetFields(target: BlockReportTarget): { kind: BlockReportTarget["kind"]; id: string } {
  return target.kind === "member" ? { kind: "member", id: target.memberId } : { kind: "answer", id: target.answerId };
}

/**
 * The introduction a report from a conversation is about, read back from its
 * hidden field. Null when there is none or it is not shaped like an id; the
 * server checks that it really is between the two people before keeping it.
 */
export function introductionFromForm(formData: FormData): string | null {
  const id = formData.get("introductionId");
  return looksLikeId(id) ? id : null;
}

/** Reads the target back from a submitted form. Null when the fields are missing or have been altered. */
export function targetFromForm(formData: FormData): BlockReportTarget | null {
  const kind = formData.get("targetKind");
  const id = formData.get("targetId");
  if (!looksLikeId(id)) return null;
  if (kind === "member") return { kind, memberId: id };
  if (kind === "answer") return { kind, answerId: id };
  return null;
}
