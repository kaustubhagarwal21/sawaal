import { ANSWER_MAX_CHARS, ANSWER_MIN_CHARS, QUESTION_MAX_CHARS, QUESTION_MIN_CHARS } from "@/config/rules";

/** Trims and collapses runs of spaces, so lengths are counted the way a reader would count them. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export type ContactKind = "phone" | "upi" | "email" | "link" | "handle";

/**
 * Digits that may be written apart: "98765 43210", "987.654.3210",
 * "9 8 7 6 5 4 3 2 1 0", "(+91) 98765-43210". Up to three spaces or marks
 * may stand between two digits.
 */
const DIGITS_WRITTEN_APART = /\+?\d(?:[\s.\-/()]{0,3}\d)+/g;

/** An Indian mobile number, once the marks between its digits are gone: ten digits from 6 to 9 first, perhaps after 0 or 91. */
const MOBILE = /^(?:0|91)?[6-9]\d{9}$/;

/**
 * Apps people pass a handle for: "insta rohit_k97", "telegram: rohit",
 * "snapchat id rohit.k". Only names that are not also everyday words.
 */
const APPS = "insta|instagram|ig|telegram|snapchat|whatsapp|twitter|facebook|discord";

const PATTERNS: Record<ContactKind, RegExp> = {
  phone: DIGITS_WRITTEN_APART,
  // An email address, also when spelt out to get past a check: "rohit at gmail dot com".
  email:
    /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b|(?:\bat\b|\(at\)|\[at\])\s*(?:gmail|yahoo|outlook|hotmail|icloud|proton(?:mail)?|rediffmail)\s*(?:\.|\bdot\b|\(dot\)|\[dot\])\s*(?:com|in|co|me)\b/gi,
  // A payment id is name@bank. Any word@word with no domain after it is
  // treated as one: banks keep adding new endings, and an email address has
  // been removed by this point.
  upi: /\b[a-z0-9._-]{2,}@[a-z][a-z0-9]+\b(?!\.[a-z])/gi,
  link: /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|in|me|co|net|org|app|ly|gg|io|ee|xyz|info|biz|dev|site|link|tv)\b/gi,
  // A handle: "@rohit.k", or the name of an app followed (perhaps after a
  // colon, "id" or "handle") by a name that mixes letters with digits, or
  // with an underscore or a dot inside it, which an ordinary word never does.
  handle: new RegExp(
    `(?:^|[\\s(])@[a-z][\\w.]{2,}|\\b(?:${APPS})\\b\\s*(?:[:\\-]|\\bid\\b|\\bhandle\\b)?\\s*@?[a-z]+(?:\\d|[_.]\\w)[\\w.]*`,
    "gi",
  ),
};

/**
 * True if a run of digits written apart holds a mobile number: the whole
 * run, or its first or last ten digits, so that a stray digit written next
 * to a number does not hide it. A long run is something else (a list of
 * years, say).
 */
function isMobile(written: string): boolean {
  const digits = written.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13) return false;
  const withoutPrefix = digits.replace(/^(?:0|91)/, "");
  return [digits, digits.slice(0, 10), digits.slice(-10), withoutPrefix.slice(0, 10)].some((candidate) =>
    MOBILE.test(candidate),
  );
}

/**
 * Finds contact details in a piece of text.
 *
 * Questions and answers may not contain any: they are read by people who
 * have not been introduced. In a conversation they are allowed, but the
 * sender is warned first, because moving off the app early is the commonest
 * pattern in scams.
 *
 * People write numbers and addresses in many ways to get past a check like
 * this one, so it looks past spacing and punctuation between digits and at
 * common spellings. It will still miss some; it is a guard, not a promise.
 */
export function findContactDetails(text: string): ContactKind[] {
  const found: ContactKind[] = [];
  let rest = text;
  // Checked in this order, removing each match as we go, because the shapes
  // overlap: an email address contains what looks like a payment id and a
  // link, and a handle can look like either.
  const mobiles = (rest.match(PATTERNS.phone) ?? []).filter(isMobile);
  if (mobiles.length > 0) {
    found.push("phone");
    for (const mobile of mobiles) rest = rest.replace(mobile, " ");
  }
  for (const kind of ["email", "upi", "link", "handle"] as const) {
    const pattern = PATTERNS[kind];
    pattern.lastIndex = 0;
    if (pattern.test(rest)) {
      found.push(kind);
      rest = rest.replace(pattern, " ");
    }
    pattern.lastIndex = 0;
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
