import { ANSWER_MAX_CHARS, ANSWER_MIN_CHARS, QUESTION_MAX_CHARS, QUESTION_MIN_CHARS } from "@/config/rules";

/** Trims and collapses runs of spaces, so lengths are counted the way a reader would count them. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export type ContactKind = "phone" | "upi" | "email" | "link";

const PATTERNS: Record<ContactKind, RegExp> = {
  // Indian mobile numbers, with or without +91, spaces or dashes.
  phone: /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/,
  // UPI ids look like name@bank.
  upi: /\b[a-z0-9._-]{2,}@(?:ok[a-z]+|ybl|upi|paytm|ibl|axl|apl|ptyes|ptsbi|fbl|jupiteraxis)\b/i,
  email: /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i,
  link: /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|in|me|co|net|org|app|ly|gg|io)\b/i,
};

/**
 * Finds contact details in a piece of text.
 *
 * Questions and answers may not contain any: they are read by people who
 * have not been introduced. In a conversation they are allowed, but the
 * sender is warned first, because moving off the app early is the commonest
 * pattern in scams.
 */
export function findContactDetails(text: string): ContactKind[] {
  const found: ContactKind[] = [];
  let rest = text;
  // Checked in this order, removing each match as we go, because the shapes
  // overlap: a payment id looks like the start of an email address, and an
  // email address contains what looks like a link.
  for (const kind of ["phone", "upi", "email", "link"] as const) {
    if (PATTERNS[kind].test(rest)) {
      found.push(kind);
      rest = rest.replace(new RegExp(PATTERNS[kind].source, PATTERNS[kind].flags + "g"), " ");
    }
  }
  return found;
}

export type TextCheck = { ok: true; text: string } | { ok: false; error: string };

function checkLength(raw: string, min: number, max: number, what: string): TextCheck {
  const text = tidy(raw);
  if (text.length < min) return { ok: false, error: `${what} needs at least ${min} characters.` };
  if (text.length > max) return { ok: false, error: `${what} can be at most ${max} characters.` };
  if (findContactDetails(text).length > 0) {
    return { ok: false, error: `${what} cannot include a phone number, email, payment id or link.` };
  }
  return { ok: true, text };
}

export function checkQuestionText(raw: string): TextCheck {
  return checkLength(raw, QUESTION_MIN_CHARS, QUESTION_MAX_CHARS, "A question");
}

export function checkAnswerText(raw: string): TextCheck {
  return checkLength(raw, ANSWER_MIN_CHARS, ANSWER_MAX_CHARS, "An answer");
}
