/**
 * The fixed choices used in forms, validation and the database.
 * Each list is declared once here and the types are derived from it.
 */

export const GENDERS = ["woman", "man", "nonbinary"] as const;
export type Gender = (typeof GENDERS)[number];

export const SEEKING = ["women", "men", "everyone"] as const;
export type Seeking = (typeof SEEKING)[number];

/** What a member is looking for. Shown on profiles and usable as a filter by the asker. */
export const INTENTS = ["long_term", "marriage_soon", "open"] as const;
export type Intent = (typeof INTENTS)[number];

export const INTENT_LABELS: Record<Intent, string> = {
  long_term: "A long-term relationship",
  marriage_soon: "Marriage in the next couple of years",
  open: "Seeing where it goes",
};

export const MEMBER_STATUSES = ["onboarding", "active", "paused", "suspended"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

/** How a member's identity was checked. Both checks are simulated in this prototype and labelled so. */
export const VERIFICATIONS = ["elitmus", "invited", "none"] as const;
export type Verification = (typeof VERIFICATIONS)[number];

/**
 * What the check on a profile is called wherever it is shown. The product
 * claims only that identity and degree were checked, and both checks are
 * stand-ins in this prototype, so the words say so.
 */
export const VERIFICATION_LABELS: Record<Verification, string> = {
  elitmus: "Identity and degree checked against an eLitmus record (simulated)",
  invited: "Identity checked by invitation (simulated)",
  none: "Not yet checked",
};

/** What the asker decides about an answer. The writer only ever learns that it was read. */
export const DECISIONS = ["introduce", "keep", "pass"] as const;
export type Decision = (typeof DECISIONS)[number];

/** One-tap notes the asker can leave on an answer. They reach the writer only in aggregate. */
export const ANSWER_TAGS = ["specific", "funny", "thoughtful", "generic", "too_long"] as const;
export type AnswerTag = (typeof ANSWER_TAGS)[number];

export const ANSWER_TAG_LABELS: Record<AnswerTag, string> = {
  specific: "Specific",
  funny: "Funny",
  thoughtful: "Thoughtful",
  generic: "Generic",
  too_long: "Too long",
};

/**
 * Life of an introduction.
 * offered   she has introduced herself; he can see a little of her and must respond
 * open      he said yes; the conversation is live and he can see her full profile
 * declined  he stepped back
 * lapsed    he did not respond in time
 * withdrawn she took it back
 * closed    either of them ended it later
 */
export const INTRODUCTION_STATUSES = ["offered", "open", "declined", "lapsed", "withdrawn", "closed"] as const;
export type IntroductionStatus = (typeof INTRODUCTION_STATUSES)[number];

/** Why an introduction cost nothing, or that it was paid for. */
export const FEE_BASES = ["first_free", "waiver", "paid"] as const;
export type FeeBasis = (typeof FEE_BASES)[number];

export const REPORT_CATEGORIES = [
  "fake_or_impersonation",
  "intimate_image",
  "harassment",
  "asked_for_money",
  "attached",
  "other",
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  fake_or_impersonation: "Fake profile or pretending to be someone else",
  intimate_image: "Shared or threatened to share an intimate image",
  harassment: "Harassment or threats",
  asked_for_money: "Asked for money",
  attached: "Already married or in a relationship",
  other: "Something else",
};

/**
 * Reports in these categories can hide the reported profile at once, before
 * any human has looked (`fileReport` in src/server/safety.ts decides when).
 * The law gives two hours for such complaints and a small team has nobody
 * awake at 3 am, so software meets the deadline.
 */
export const AUTO_HIDE_CATEGORIES: readonly ReportCategory[] = ["fake_or_impersonation", "intimate_image"];

export const REPORT_STATUSES = ["open", "acknowledged", "resolved"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_ACTIONS = ["dismissed", "warned", "suspended"] as const;
export type ReportAction = (typeof REPORT_ACTIONS)[number];

export const ORDER_STATUSES = ["paid", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Cities. Only an open city has live questions; elsewhere members wait and are told so. */
export const CITIES = [
  { id: "bengaluru", name: "Bengaluru", open: true },
  { id: "hyderabad", name: "Hyderabad", open: false },
  { id: "pune", name: "Pune", open: false },
  { id: "chennai", name: "Chennai", open: false },
  { id: "delhi_ncr", name: "Delhi NCR", open: false },
  { id: "mumbai", name: "Mumbai", open: false },
] as const;
export type CityId = (typeof CITIES)[number]["id"];

export function cityName(id: string): string {
  return CITIES.find((city) => city.id === id)?.name ?? id;
}

/** Languages a member can say they speak. Used for the optional "speaks one of my languages" filter. */
export const LANGUAGES = [
  "English",
  "Hindi",
  "Kannada",
  "Tamil",
  "Telugu",
  "Malayalam",
  "Marathi",
  "Bengali",
  "Gujarati",
  "Odia",
  "Punjabi",
  "Urdu",
  "Assamese",
  "Konkani",
] as const;

export const HOME_STATES = [
  "Andhra Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Tamil Nadu",
  "Telangana",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "North-East (other)",
  "Outside India",
] as const;
