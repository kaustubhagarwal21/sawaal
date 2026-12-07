/**
 * The legal and help pages are data, not markup: each page is one `Doc`.
 *
 * Keeping them as plain objects means one page component can render all of
 * them, and a test can read every sentence and check that each number a
 * page states is the number the server enforces.
 */

export type DocSection = {
  heading: string;
  /** Shown in order, before the bullets. Never empty. */
  paragraphs: string[];
  /** An optional list, introduced by the last paragraph. */
  bullets?: string[];
};

export type Doc = {
  /** The last part of the page's address, for example "privacy" in /legal/privacy. */
  slug: string;
  title: string;
  /** Month and year the wording was last changed. */
  updated: string;
  /** Two or three plain sentences: what a member most needs from this page. */
  summary: string;
  sections: DocSection[];
};

/**
 * The six pages are dated together, by the month in which the latest of them
 * was changed, so the date lives in one place. It is never used as the date
 * of a finding: a sentence that says when something was found names its own
 * month, so that moving this date cannot change what a page claims.
 */
export const DOCS_UPDATED = "December 2026";

/**
 * Nobody operates this prototype, so the details a real service must publish
 * are placeholders. The square brackets are deliberate: they are what a
 * reader looks for to see that a blank has not been filled with something
 * made up.
 */
export const OPERATOR = {
  name: "[Operator's legal name]",
  address: "[Registered address]",
  grievanceOfficer: "[Name of the Grievance Officer]",
  grievanceEmail: "[Grievance Officer's email address]",
  grievancePhone: "[Grievance Officer's phone number]",
  governingLaw: "[Governing law and courts, to be set by the operating company on legal advice]",
} as const;

/** "Rs 149". The same form the rest of the app uses for money. */
export function rupees(amount: number): string {
  return `Rs ${amount}`;
}

/** "1 waiver", "2 waivers": so a sentence stays grammatical if a rule's number changes. */
export function countOf(amount: number, singular: string, plural: string = `${singular}s`): string {
  return `${amount} ${amount === 1 ? singular : plural}`;
}
