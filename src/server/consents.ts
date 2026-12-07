import "server-only";

import { and, desc, eq } from "drizzle-orm";

import type { Verification } from "@/config/options";
import type { Db } from "@/db";
import { consents, members } from "@/db/schema";

import { PRIVACY_CHOICES_SET, choicesReplacedBy } from "./apart";
import { recordEvent } from "./notices";

/**
 * The consent ledger.
 *
 * Every yes or no a member gives is one row, and rows are only ever added.
 * The row added last for an item is the member's current choice; the rows
 * before it are the proof of what they agreed to and when. Nothing in this
 * file updates or deletes a row.
 */

/** Which wording of the notice members are shown. Stored on every row, so an old yes can be tied to what was actually read. */
export const NOTICE_VERSION = "2026-11";

type ConsentItem = {
  id: string;
  /** The sentence beside the tick box. */
  label: string;
  /** What ticking it means, in plain words, shown under the label. */
  explanation: string;
  /** A required item must be granted for a profile to be live. */
  required: boolean;
};

/**
 * Everything a member is asked to agree to, one item per decision, so that
 * agreeing to one thing never smuggles in another.
 */
export const CONSENT_ITEMS = [
  {
    id: "process:gender_and_seeking",
    label: "Use my gender and who I am looking for",
    explanation:
      "Your gender and who you are looking for are sensitive personal data, so we ask before collecting them. They are used only to decide whose questions you are shown and who may answer yours.",
    required: true,
  },
  {
    id: "import:name",
    label: "Import my name from my eLitmus record",
    explanation:
      "Only your first name is ever shown, and only to people you answer or introduce yourself to. Needed for the eLitmus-verified tick.",
    required: true,
  },
  {
    id: "import:degree",
    label: "Import my degree from my eLitmus record",
    explanation: "Shown on your profile. Needed for the eLitmus-verified tick.",
    required: true,
  },
  {
    id: "import:grad_year",
    label: "Import my graduation year from my eLitmus record",
    explanation: "Shown on your profile. Needed for the eLitmus-verified tick.",
    required: true,
  },
  {
    id: "import:college",
    label: "Import my college from my eLitmus record",
    explanation:
      "Optional. It appears on your profile only if you choose to show it, and it lets you ask never to meet people from your own college.",
    required: false,
  },
  {
    id: "declare:single",
    label: "I declare that I am not married or engaged",
    explanation:
      "We cannot check this, so it is your own signed statement. Anyone who turns out to be attached can be reported and removed.",
    required: true,
  },
  {
    id: "email:product_news",
    label: "Send me occasional news about the product",
    explanation:
      "Optional, and off unless you tick it. Notices about your own questions, answers and introductions do not depend on this.",
    required: false,
  },
] as const satisfies readonly ConsentItem[];

export type ConsentItemId = (typeof CONSENT_ITEMS)[number]["id"];

/** For routes: is this string from a form one of the items in the catalogue? */
export function isConsentItem(value: string): value is ConsentItemId {
  return CONSENT_ITEMS.some((item) => item.id === value);
}

/**
 * The required items that apply to one member.
 *
 * The import items are required for the eLitmus-verified tick, so they bind
 * only a member who was verified that way. Someone verified by invitation
 * never imported anything and cannot be asked to consent to an import.
 */
export function requiredItemsFor(verification: Verification): ConsentItemId[] {
  return CONSENT_ITEMS.filter(
    (item) => item.required && (verification === "elitmus" || !item.id.startsWith("import:")),
  ).map((item) => item.id);
}

/**
 * Adds one answer to the ledger. This is the only way a row is written, and
 * it never touches an earlier row. It does not pause anyone: to take back a
 * yes, use `withdrawConsent`.
 */
export async function recordConsent(
  db: Db,
  userId: string,
  item: ConsentItemId,
  granted: boolean,
  now: Date,
): Promise<void> {
  await db.insert(consents).values({ userId, item, granted, noticeVersion: NOTICE_VERSION, at: now });
}

export type CurrentConsent = {
  item: ConsentItemId;
  label: string;
  explanation: string;
  required: boolean;
  /** False when the member said no, withdrew, or was never asked. */
  granted: boolean;
  /** When they last answered; null if they never have. */
  at: Date | null;
};

/**
 * The member's current answer to every item in the catalogue, for their
 * account page.
 *
 * "Current" means the row added last. Rows are numbered in the order they
 * were added, and that order is used instead of the timestamp because the
 * demo's clock can be put back, while the numbering cannot.
 */
export async function currentConsents(db: Db, userId: string): Promise<CurrentConsent[]> {
  const latest = await db
    .selectDistinctOn([consents.item], { item: consents.item, granted: consents.granted, at: consents.at })
    .from(consents)
    .where(eq(consents.userId, userId))
    .orderBy(consents.item, desc(consents.id));
  const byItem = new Map(latest.map((row) => [row.item, row]));

  return CONSENT_ITEMS.map((item) => {
    const answer = byItem.get(item.id);
    return {
      item: item.id,
      label: item.label,
      explanation: item.explanation,
      required: item.required,
      granted: answer?.granted ?? false,
      at: answer?.at ?? null,
    };
  });
}

/** Is the member's latest answer to this item a yes? Never having been asked counts as no. */
export async function hasConsent(db: Db, userId: string, item: ConsentItemId): Promise<boolean> {
  const latest = await db
    .select({ granted: consents.granted })
    .from(consents)
    .where(and(eq(consents.userId, userId), eq(consents.item, item)))
    .orderBy(desc(consents.id))
    .limit(1);
  return latest[0]?.granted ?? false;
}

/** The required items this member has not currently granted. Empty means their profile may be live. */
export async function missingRequiredConsents(
  db: Db,
  userId: string,
  verification: Verification,
): Promise<ConsentItemId[]> {
  const granted = new Set((await currentConsents(db, userId)).filter((row) => row.granted).map((row) => row.item));
  return requiredItemsFor(verification).filter((item) => !granted.has(item));
}

/**
 * Takes back a yes. The withdrawal is itself a new row; the earlier yes stays
 * in the ledger as history.
 *
 * A live profile depends on the required items, so withdrawing one of them
 * pauses the profile at once: a paused member is shown to nobody. The two
 * writes happen together or not at all, so there is never a moment when the
 * consent is gone and the profile is still live.
 *
 * The college is the one import that is optional, so withdrawing it pauses
 * nothing; instead the college is removed from the profile, with the two
 * choices that used it (see removeCollege): it is no longer shown, and no
 * question posted afterwards is judged with it. What stays is a keyed hash
 * of it in the dated records of these choices, read only to judge the
 * questions that were already open as they were posted, so that withdrawing
 * cannot be used to learn who asked one. (The required imports stay stored
 * while the profile is paused, unused and shown to nobody, until the consent
 * is given again or the account is deleted.)
 */
export async function withdrawConsent(
  db: Db,
  userId: string,
  item: ConsentItemId,
  now: Date,
): Promise<{ paused: boolean }> {
  return db.transaction(async (tx) => {
    await recordConsent(tx, userId, item, false, now);
    if (item === "import:college") await removeCollege(tx, userId, now);

    const rows = await tx
      .select({ status: members.status, verification: members.verification })
      .from(members)
      .where(eq(members.userId, userId))
      .limit(1);
    const member = rows[0];
    if (!member || member.status !== "active") return { paused: false };
    if (!requiredItemsFor(member.verification).includes(item)) return { paused: false };

    // Dated as any pause is (see pauseMembership), and only an active profile
    // is paused: a suspension is never turned into a pause.
    const paused = await tx
      .update(members)
      .set({ status: "paused", lastOutOfViewAt: now })
      .where(and(eq(members.userId, userId), eq(members.status, "active")))
      .returning({ userId: members.userId });
    return { paused: paused.length > 0 };
  });
}

/**
 * Removes the college, with its tick and the choice to show it.
 *
 * The college and the tick are what keep classmates apart, so their removal
 * is a change of choices like any other and is recorded the same way, with
 * what it replaced (src/server/apart.ts). Every question already open then
 * goes on being judged with the college and the tick in force when it reached
 * each of the two people: withdrawing can neither show him a question a
 * classmate kept from him, nor show her question to the classmates it was
 * kept from, and so it says nothing about who asked what. Questions posted
 * afterwards are judged without the college. The record holds the college
 * only as a keyed hash, as every record of these choices does
 * (choicesReplacedBy); the Account page and the privacy page tell the member
 * that this much stays.
 *
 * Call it inside the transaction that records the withdrawal. The row is held
 * while it is read, so a privacy save at the same moment cannot claim to have
 * replaced the same choices.
 */
async function removeCollege(tx: Db, userId: string, now: Date): Promise<void> {
  const [held] = await tx.select().from(members).where(eq(members.userId, userId)).for("update");
  if (!held) return;
  await tx
    .update(members)
    .set({ college: null, showCollege: false, hideFromCollege: false })
    .where(eq(members.userId, userId));

  // While joining, no question has reached the member yet, so there is no
  // judgement to protect; and the joining steps read this record as "the
  // privacy step was sent", which a withdrawal is not.
  if (held.status === "onboarding") return;
  await recordEvent(tx, {
    type: PRIVACY_CHOICES_SET,
    userId,
    meta: {
      hideFromCollege: false,
      hideFromEmployer: held.hideFromEmployer,
      hideFromHomeState: held.hideFromHomeState,
      collegeWithdrawn: true,
      before: choicesReplacedBy(held),
    },
    now,
  });
}

export type ConsentCount = { item: ConsentItemId; label: string; granted: number; refused: number };

/**
 * For the founder's consent log: how many members currently say yes and how
 * many say no to each item. Each member is counted once per item, by their
 * latest answer, so someone who agreed and later withdrew counts as a refusal
 * and not as both. Only totals are returned, never who answered what.
 */
export async function consentCounts(db: Db): Promise<ConsentCount[]> {
  const latest = await db
    .selectDistinctOn([consents.userId, consents.item], { item: consents.item, granted: consents.granted })
    .from(consents)
    .orderBy(consents.userId, consents.item, desc(consents.id));

  return CONSENT_ITEMS.map((item) => {
    const answers = latest.filter((row) => row.item === item.id);
    const granted = answers.filter((row) => row.granted).length;
    return { item: item.id, label: item.label, granted, refused: answers.length - granted };
  });
}
