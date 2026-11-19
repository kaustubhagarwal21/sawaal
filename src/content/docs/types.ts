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

/** Every page was last worded in the same month, so the date lives in one place. */
export const DOCS_UPDATED = "November 2026";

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

/**
 * Figures the pages quote that are set by Indian law, not chosen by this
 * product. They are kept apart from src/config/rules.ts because the product
 * cannot change them. The decisions page gives the source for each.
 */
export const STATUTORY = {
  /** CERT-In directions of 28 April 2022: report listed cyber incidents within this many hours of noticing them. */
  incidentReportHours: 6,
  /** The same directions: keep system logs for this many rolling days, inside India. */
  logRetentionDays: 180,
  /** Intermediary Rules as amended in February 2026: act on a court or government takedown order within this many hours. */
  takedownOrderHours: 3,
  /** What the intimate-image deadline was before that amendment. Quoted only to say it is out of date. */
  formerTakedownHours: 24,
} as const;

/** "Rs 149". The same form the rest of the app uses for money. */
export function rupees(amount: number): string {
  return `Rs ${amount}`;
}

/** "1 waiver", "2 waivers": so a sentence stays grammatical if a rule's number changes. */
export function countOf(amount: number, singular: string, plural: string = `${singular}s`): string {
  return `${amount} ${amount === 1 ? singular : plural}`;
}
