import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { introductionRuleParts, introductionRuleSentence } from "@/app/(app)/question/question-view";
import { AUTO_HIDE_CATEGORIES, REPORT_CATEGORY_LABELS } from "@/config/options";
import {
  AGE_BAND_YEARS,
  ALLOWANCE_MAX,
  ALLOWANCE_MIN,
  ANSWER_MAX_CHARS,
  ANSWER_MIN_CHARS,
  ANSWERS_PER_QUESTION,
  DEMO_STEP_HOURS,
  FAIR_DRAW_HOURS,
  FAIR_DRAW_LOOKBACK_DAYS,
  FOLLOWUP_REPLY_HOURS,
  FORMER_TAKEDOWN_HOURS,
  GRIEVANCE_DAYS,
  INCIDENT_REPORT_HOURS,
  INTRODUCTION_FEE_INR,
  KEEP_DAYS,
  LOG_RETENTION_DAYS,
  MAX_INTRODUCTIONS_PER_QUESTION,
  MIN_AGE,
  NO_RESPONSE_LOCKOUT_DAYS,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  RESPONSE_WINDOW_HOURS,
  ROLE_RATIO_THRESHOLD,
  SAFETY_CARD_AFTER_MESSAGES,
  TAG_SUPPRESSION_MIN,
  TAKEDOWN_HOURS,
  TAKEDOWN_ORDER_HOURS,
  UNREAD_RETURN_DAYS,
  WAIVERS_PER_YEAR,
  WEEK_DAYS,
} from "@/config/rules";

import { lakh, revenueFor } from "./books";
import { DECISIONS, PH_TEST_FEE_INR } from "./decisions";
import { COMMUNITY_RULES_DOC } from "./docs/community-rules";
import { ELITMUS_DATA_DOC } from "./docs/elitmus-data";
import { GRIEVANCE_DOC } from "./docs/grievance";
import { PRIVACY_DOC } from "./docs/privacy";
import { SAFETY_DOC } from "./docs/safety";
import { TERMS_DOC } from "./docs/terms";
import { DOCS_UPDATED, OPERATOR, type Doc } from "./docs/types";

const DOCS: Doc[] = [PRIVACY_DOC, TERMS_DOC, COMMUNITY_RULES_DOC, GRIEVANCE_DOC, SAFETY_DOC, ELITMUS_DATA_DOC];

/** Every paragraph and bullet of a page: the pieces a reader meets one at a time. */
function passagesOf(doc: Doc): string[] {
  return [doc.summary, ...doc.sections.flatMap((section) => [...section.paragraphs, ...(section.bullets ?? [])])];
}

/** Everything a page says, headings included, as one string. */
function textOf(doc: Doc): string {
  return [doc.title, ...doc.sections.map((section) => section.heading), ...passagesOf(doc)].join("\n");
}

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.?!])\s+/).filter((sentence) => sentence.length > 0);
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).length;
}

// =====================================================================
// The six documents
// =====================================================================

describe("every document", () => {
  it("has a slug that no other document uses", () => {
    const slugs = DOCS.map((doc) => doc.slug);
    expect(new Set(slugs).size).toBe(DOCS.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z][a-z-]*$/);
  });

  it("has a title, the shared date, and a summary of two or three sentences", () => {
    for (const doc of DOCS) {
      expect(doc.title.trim(), doc.slug).not.toBe("");
      expect(doc.updated, doc.slug).toBe(DOCS_UPDATED);
      const sentences = sentencesOf(doc.summary).length;
      expect(sentences, `${doc.slug} summary`).toBeGreaterThanOrEqual(2);
      expect(sentences, `${doc.slug} summary`).toBeLessThanOrEqual(3);
    }
  });

  it("has at least four sections, each with a heading and something to read", () => {
    for (const doc of DOCS) {
      expect(doc.sections.length, doc.slug).toBeGreaterThanOrEqual(4);
      for (const section of doc.sections) {
        expect(section.heading.trim(), doc.slug).not.toBe("");
        expect(section.paragraphs.length, `${doc.slug}: ${section.heading}`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("has no empty paragraph and no empty bullet", () => {
    for (const doc of DOCS) {
      for (const passage of passagesOf(doc)) {
        expect(passage.trim(), doc.slug).not.toBe("");
        expect(passage, doc.slug).toBe(passage.trim());
      }
      for (const section of doc.sections) {
        if (section.bullets !== undefined) expect(section.bullets.length, section.heading).toBeGreaterThan(0);
      }
    }
  });

  it("gives its section headings once each", () => {
    for (const doc of DOCS) {
      const headings = doc.sections.map((section) => section.heading);
      expect(new Set(headings).size, doc.slug).toBe(headings.length);
    }
  });

  it("says that this is a prototype", () => {
    for (const doc of DOCS) expect(textOf(doc), doc.slug).toMatch(/prototype/i);
  });

  it("never raises its voice", () => {
    for (const doc of DOCS) expect(textOf(doc), doc.slug).not.toContain("!");
  });
});

describe("what is simulated and who the operator is", () => {
  it("writes every operator detail as a placeholder in square brackets", () => {
    for (const value of Object.values(OPERATOR)) expect(value).toMatch(/^\[.+\]$/);
  });

  it("names the placeholder operator on the pages that would name a real one", () => {
    for (const doc of [PRIVACY_DOC, TERMS_DOC, GRIEVANCE_DOC, ELITMUS_DATA_DOC]) {
      expect(textOf(doc), doc.slug).toContain(OPERATOR.name);
    }
    expect(textOf(GRIEVANCE_DOC)).toContain(OPERATOR.grievanceOfficer);
    expect(textOf(TERMS_DOC)).toContain(OPERATOR.governingLaw);
  });

  it("says on the privacy and terms pages that verification, identity, payments and email are simulated", () => {
    const simulated = ["verification", "identity check", "payments", "email"];
    for (const doc of [PRIVACY_DOC, TERMS_DOC]) {
      const labelled = passagesOf(doc).some(
        (passage) => /simulated/.test(passage) && simulated.every((word) => passage.includes(word)),
      );
      expect(labelled, doc.slug).toBe(true);
    }
  });
});

// =====================================================================
// Numbers: what a page states must be what the server enforces
// =====================================================================

/**
 * Each row: on this page, the sentence about this subject must state this
 * value. The values are built from src/config/rules.ts, so a page that
 * hard-coded an old number, or stopped stating a rule, fails here.
 */
const RULES_STATED: { doc: Doc; about: RegExp; says: string }[] = [
  { doc: TERMS_DOC, about: /You must be/, says: `${MIN_AGE} or older` },
  { doc: TERMS_DOC, about: /people answer it/, says: `Up to ${ANSWERS_PER_QUESTION} people` },
  { doc: TERMS_DOC, about: /An answer is/, says: `${ANSWER_MIN_CHARS} to ${ANSWER_MAX_CHARS} characters` },
  { doc: TERMS_DOC, about: /stops taking answers/, says: `${QUESTION_OPEN_DAYS} days` },
  { doc: TERMS_DOC, about: /kept answer/, says: `${KEEP_DAYS} days` },
  { doc: TERMS_DOC, about: /introduce themselves to at most/, says: `at most ${MAX_INTRODUCTIONS_PER_QUESTION} people` },
  { doc: TERMS_DOC, about: /outnumbers/, says: `${ROLE_RATIO_THRESHOLD} to 1` },
  { doc: TERMS_DOC, about: /weekly allowance/, says: `between ${ALLOWANCE_MIN} and ${ALLOWANCE_MAX} answers` },
  { doc: TERMS_DOC, about: /There is one charge/, says: `Rs ${INTRODUCTION_FEE_INR}` },
  { doc: TERMS_DOC, about: /no questions asked/, says: `${WAIVERS_PER_YEAR} waiver` },
  { doc: TERMS_DOC, about: /sends no message/, says: `${REFUND_IF_SILENT_DAYS} days` },
  { doc: TERMS_DOC, about: /asker withdraws within/, says: `${REFUND_IF_WITHDRAWN_HOURS} hours` },
  { doc: TERMS_DOC, about: /without having written to you since your yes/, says: "however long after it" },
  { doc: TERMS_DOC, about: /say yes or step back/, says: `${RESPONSE_WINDOW_HOURS} hours` },
  { doc: TERMS_DOC, about: /lapse without a word/, says: `${NO_RESPONSE_LOCKOUT_DAYS} days` },
  { doc: TERMS_DOC, about: /sends a follow-up/, says: `${FOLLOWUP_REPLY_HOURS} hours` },
  { doc: TERMS_DOC, about: /has not decided on your answer/, says: `${UNREAD_RETURN_DAYS} days` },

  { doc: PRIVACY_DOC, about: /whether they keep it or pass/, says: `${KEEP_DAYS} days` },
  { doc: PRIVACY_DOC, about: /The age is a band/, says: `${AGE_BAND_YEARS} years wide` },
  { doc: PRIVACY_DOC, about: /only as totals/, says: `${TAG_SUPPRESSION_MIN} different readers` },
  { doc: PRIVACY_DOC, about: /check that you are/, says: `${MIN_AGE} or older` },
  { doc: PRIVACY_DOC, about: /system logs to be kept/, says: `${LOG_RETENTION_DAYS} days` },
  { doc: PRIVACY_DOC, about: /data breach/, says: `${INCIDENT_REPORT_HOURS} hours` },

  { doc: GRIEVANCE_DOC, about: /is acted on within/, says: `${TAKEDOWN_HOURS} hours` },
  { doc: GRIEVANCE_DOC, about: /every complaint is closed/, says: `${GRIEVANCE_DAYS} days` },
  { doc: GRIEVANCE_DOC, about: /^Within .* action on a complaint/, says: `Within ${TAKEDOWN_HOURS} hours` },
  { doc: GRIEVANCE_DOC, about: /every other complaint/, says: `Within ${GRIEVANCE_DAYS} days` },
  { doc: GRIEVANCE_DOC, about: /takedown order/, says: `Within ${TAKEDOWN_ORDER_HOURS} hours` },
  { doc: GRIEVANCE_DOC, about: /out of date|still see/, says: `${FORMER_TAKEDOWN_HOURS} hours` },

  { doc: SAFETY_DOC, about: /"meeting safely" card/, says: `${SAFETY_CARD_AFTER_MESSAGES} messages` },
  { doc: SAFETY_DOC, about: /is acted on within/, says: `${TAKEDOWN_HOURS} hours` },
  { doc: SAFETY_DOC, about: /Every complaint is closed/, says: `${GRIEVANCE_DAYS} days` },
  { doc: SAFETY_DOC, about: /it lapses/, says: `${RESPONSE_WINDOW_HOURS} hours` },
  { doc: SAFETY_DOC, about: /it lapses/, says: `${NO_RESPONSE_LOCKOUT_DAYS} days` },
  { doc: SAFETY_DOC, about: /takedown order/, says: `${TAKEDOWN_ORDER_HOURS} hours` },

  { doc: COMMUNITY_RULES_DOC, about: /An answer is/, says: `${ANSWER_MIN_CHARS} to ${ANSWER_MAX_CHARS} characters` },
  { doc: COMMUNITY_RULES_DOC, about: /respond within/, says: `${RESPONSE_WINDOW_HOURS} hours` },
  { doc: COMMUNITY_RULES_DOC, about: /Letting it lapse/, says: `${NO_RESPONSE_LOCKOUT_DAYS} days` },
  { doc: COMMUNITY_RULES_DOC, about: /only as totals/, says: `${TAG_SUPPRESSION_MIN} different readers` },
];

/** Hours a page may state: the product's own rules, then the ones set by law. */
const HOURS_ALLOWED = [
  FAIR_DRAW_HOURS,
  FOLLOWUP_REPLY_HOURS,
  RESPONSE_WINDOW_HOURS,
  REFUND_IF_WITHDRAWN_HOURS,
  DEMO_STEP_HOURS,
  TAKEDOWN_HOURS,
  INCIDENT_REPORT_HOURS,
  TAKEDOWN_ORDER_HOURS,
  FORMER_TAKEDOWN_HOURS,
];

const DAYS_ALLOWED = [
  QUESTION_OPEN_DAYS,
  FAIR_DRAW_LOOKBACK_DAYS,
  UNREAD_RETURN_DAYS,
  KEEP_DAYS,
  WEEK_DAYS,
  NO_RESPONSE_LOCKOUT_DAYS,
  REFUND_IF_SILENT_DAYS,
  GRIEVANCE_DAYS,
  LOG_RETENTION_DAYS,
];

/**
 * Sums of money a page may state: the fee, and the one reported figure the
 * safety page quotes (what the victim in the Delhi cafe-bill case of June
 * 2024 was made to pay, from The Tribune's report citing Delhi Police).
 */
const RUPEES_ALLOWED = [String(INTRODUCTION_FEE_INR), "1.2 lakh"];

/** Every "N hours", "N-day" or "Rs N" in a text that is not on the lists above. */
function strayNumbers(text: string): string[] {
  const stray: string[] = [];
  for (const match of text.matchAll(/\b(\d+(?:\.\d+)?)[ -](hour|day)s?\b/g)) {
    const allowed = match[2] === "hour" ? HOURS_ALLOWED : DAYS_ALLOWED;
    if (!allowed.includes(Number(match[1]))) stray.push(match[0]);
  }
  // A sum may have commas inside it ("1,21,917") but a comma after it belongs to the sentence.
  for (const match of text.matchAll(/\bRs (\d+(?:,\d+)*(?:\.\d+)?(?: lakh| crore)?)/g)) {
    if (!RUPEES_ALLOWED.includes(match[1])) stray.push(match[0]);
  }
  return stray;
}

describe("numbers in the documents", () => {
  it("state each rule with the number the server enforces", () => {
    for (const { doc, about, says } of RULES_STATED) {
      const sentences = passagesOf(doc)
        .flatMap(sentencesOf)
        .filter((sentence) => about.test(sentence));
      expect(sentences.length, `${doc.slug} has no sentence about ${about}`).toBeGreaterThan(0);
      expect(
        sentences.some((sentence) => sentence.includes(says)),
        `${doc.slug}: the sentence about ${about} should say "${says}" but reads: ${sentences.join(" | ")}`,
      ).toBe(true);
    }
  });

  it("the check for stray numbers notices an old price or a made-up deadline", () => {
    const stale = `It costs Rs ${INTRODUCTION_FEE_INR + 50}, lapses after 999 hours and is refunded within a 999-day window.`;
    expect(strayNumbers(stale)).toEqual(["999 hours", "999-day", `Rs ${INTRODUCTION_FEE_INR + 50}`]);
    expect(strayNumbers(`Rs ${INTRODUCTION_FEE_INR} within ${RESPONSE_WINDOW_HOURS} hours`)).toEqual([]);
  });

  it("contain no number of hours, days or rupees that is not a rule or a figure set by law", () => {
    for (const doc of DOCS) expect(strayNumbers(textOf(doc)), doc.slug).toEqual([]);
  });

  it("never spell a number of hours or days in words, where the check above could not see it", () => {
    const inWords =
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|twenty|twenty-four|twenty-eight|thirty|forty-eight|seventy-two)[ -](hour|day)s?\b/i;
    for (const doc of DOCS) {
      for (const passage of passagesOf(doc)) expect(passage, doc.slug).not.toMatch(inWords);
    }
  });
});

// =====================================================================
// The decisions page
// =====================================================================

/** Topics the page has to cover, by the id of the decision that covers each. */
const REQUIRED_DECISIONS = [
  "nobody-listed",
  "she-asks",
  "eight-no-timer",
  "roles-by-ratio",
  "equal-allowance",
  "staged-reveal",
  "seen-by-honest",
  "price-at-his-yes",
  "nothing-else-for-sale",
  "follow-up-and-paste",
  "city-gate",
  "who-is-invited",
  "one-email",
  "employers-out",
  "no-dates",
  "not-new",
  "simulated",
  "honest-money",
];

describe("the decisions", () => {
  it("number between 14 and 19, each with its own id", () => {
    expect(DECISIONS.length).toBeGreaterThanOrEqual(14);
    expect(DECISIONS.length).toBeLessThanOrEqual(19);
    const ids = DECISIONS.map((decision) => decision.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z-]*$/);
  });

  it("cover every topic the page has to cover", () => {
    const ids = DECISIONS.map((decision) => decision.id);
    for (const required of REQUIRED_DECISIONS) expect(ids).toContain(required);
  });

  it("each say what was decided, why, what was turned down and what is assumed", () => {
    for (const decision of DECISIONS) {
      for (const field of [decision.title, decision.decision, decision.why, decision.assumption]) {
        expect(field.trim(), decision.id).not.toBe("");
      }
      expect(decision.rejected.length, decision.id).toBeGreaterThan(0);
      for (const rejected of decision.rejected) {
        expect(rejected.option.trim(), decision.id).not.toBe("");
        expect(rejected.reason.trim(), decision.id).not.toBe("");
      }
      if (decision.killLine !== undefined) expect(decision.killLine.trim(), decision.id).not.toBe("");
    }
  });

  it("are written in the first person", () => {
    for (const decision of DECISIONS) {
      const voice = [decision.decision, decision.why, decision.assumption].join(" ");
      expect(voice, decision.id).toMatch(/\b(I|my|me)\b/);
    }
  });

  it("can each be read in about a minute, leaving the evidence list for those who want it", () => {
    for (const decision of DECISIONS) {
      const reading = [
        decision.decision,
        decision.why,
        decision.assumption,
        decision.killLine ?? "",
        ...decision.rejected.flatMap((rejected) => [rejected.option, rejected.reason]),
      ].join(" ");
      expect(wordCount(reading), decision.id).toBeLessThanOrEqual(250);
    }
  });

  it("give every piece of evidence a claim, a source and a confidence", () => {
    for (const decision of DECISIONS) {
      for (const evidence of decision.evidence) {
        expect(evidence.claim.trim(), decision.id).not.toBe("");
        expect(evidence.source.trim(), decision.id).not.toBe("");
        expect(["high", "medium", "low"], decision.id).toContain(evidence.confidence);
      }
    }
  });

  it("link only to secure addresses", () => {
    for (const decision of DECISIONS) {
      for (const evidence of decision.evidence) {
        if (evidence.url === undefined) continue;
        expect(evidence.url.startsWith("https://"), `${decision.id}: ${evidence.url}`).toBe(true);
        expect(evidence.url, decision.id).not.toMatch(/\s/);
      }
    }
  });

  it("admit it in the assumption when there is no evidence to cite", () => {
    const uncited = DECISIONS.filter((decision) => decision.evidence.length === 0);
    for (const decision of uncited) {
      expect(decision.assumption, decision.id).toMatch(/no evidence|nothing to cite/i);
    }
  });

  it("quote the current fee, not an earlier one, wherever they state the price", () => {
    const price = DECISIONS.find((decision) => decision.id === "price-at-his-yes");
    expect(price?.title).toContain(`Rs ${INTRODUCTION_FEE_INR}`);
    expect(price?.decision).toContain(`The one charge is Rs ${INTRODUCTION_FEE_INR}`);
  });
});

/** What a decision says in its own words: everything but the evidence, which quotes other people. */
function ownWordsOf(id: string): string {
  const decision = DECISIONS.find((one) => one.id === id);
  if (!decision) throw new Error(`The decisions page has no entry called "${id}".`);
  return [
    decision.title,
    decision.decision,
    decision.why,
    decision.assumption,
    decision.killLine ?? "",
    ...decision.rejected.flatMap((rejected) => [rejected.option, rejected.reason]),
  ].join(" ");
}

/**
 * The decisions page cannot import the founder's Books (they import it), so
 * it states a first year's money in words. These checks work the sums out
 * again and fail if the words drift from the arithmetic.
 */
describe("a first year's money, as the founder's Books work it out", () => {
  const firstYear = revenueFor("firstYear");
  /** The same sum in pH Test fees, to the nearest ten, as the page says it ("about 150 pH Tests"). */
  const inTestFees = Math.round(firstYear / PH_TEST_FEE_INR / 10) * 10;

  it("is stated on the decisions page as the Books compute it, and called a ceiling, not a forecast", () => {
    const money = ownWordsOf("honest-money");
    expect(money).toContain(`about ${lakh(firstYear)}`);
    expect(money).toContain(`about ${inTestFees} pH Tests`);
    expect(money).toContain("a ceiling and not a forecast");
    expect(ownWordsOf("employers-out")).toContain(`about ${inTestFees} pH Tests`);
  });

  it("is the only number of pH Tests the decisions page gives", () => {
    const stated = DECISIONS.flatMap((decision) =>
      [...ownWordsOf(decision.id).matchAll(/(\d[\d,]*) pH Tests?\b/g)].map((match) => match[1]),
    );
    expect(stated.length).toBeGreaterThanOrEqual(2);
    for (const count of stated) expect(count).toBe(String(inTestFees));
  });
});

/** The project's folder, two levels above this file. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * The words of a screen as its source file has them, with the markup's line
 * breaks and spacing marks taken out, so that a sentence split over several
 * lines can be looked for in one piece.
 */
function screenWords(fromRoot: string): string {
  return readFileSync(path.join(ROOT, fromRoot), "utf8").replace(/\{" "\}/g, " ").replace(/\s+/g, " ");
}

/** Checks a screen's words for a sentence, and on failure names the sentence rather than printing the whole file. */
function expectSaid(words: string, sentence: string, said = true): void {
  expect(words.includes(sentence), `${said ? "should say" : "should no longer say"}: ${sentence}`).toBe(said);
}

describe("refunds, wherever a page states them", () => {
  it("are told to the founder as a decision on a report returns them", () => {
    const moderation = screenWords("src/app/(founder)/founder/moderation/page.tsx");
    expectSaid(moderation, "A warning upholds the report as a suspension does.");
    expectSaid(
      moderation,
      "When an upheld report is about an introduction, the fee paid for it is returned only if the member reported is the one who introduced themselves.",
    );
    expectSaid(
      moderation,
      "A suspension also returns the fee of every conversation it ends with someone who paid to talk to the member.",
    );
    // resolveReport asks refundWhenAnswererEnds for every introduction a suspension ends in which the member
    // suspended is the one who paid, so a refund the asker's silence had already earned is not lost.
    expectSaid(
      moderation,
      "If the member suspended is the one who paid, the fee still goes back once {REFUND_IF_SILENT_DAYS} days have passed since the yes with nothing written by the asker.",
    );
    expectSaid(moderation, "the fee for the introduction reported is returned", false);
  });

  it("say in the terms that a report of his still waiting when he deletes his account can no longer return the fee", () => {
    // Once he has deleted his account, neither the report nor the kept order names the introduction any more
    // (deleteMyAccount in src/server/account.ts), so a later review has no fee to return.
    const refunds = TERMS_DOC.sections.find((section) => section.heading === "Refunds");
    expect(refunds?.paragraphs).toContain(
      "If you delete your account while a report you made about the asker is still waiting for review, that report can no longer return the fee.",
    );
  });

  it("are pointed to in the terms, with one example, in the line he reads before answering", () => {
    const answering = screenWords("src/app/(app)/answer/[questionId]/page.tsx");
    expectSaid(answering, "refunded in the cases listed in <Link href=\"/legal/terms\" className=\"link\"> the terms </Link>");
    expectSaid(answering, ", for example if they send nothing within {REFUND_IF_SILENT_DAYS} days of your yes.");
    expectSaid(answering, "refunded if they do not write to you within", false);
  });

  it("are pointed to in the terms, with one example, in the line she reads before introducing herself", () => {
    const introducing = introductionRuleSentence(0, MAX_INTRODUCTIONS_PER_QUESTION);
    expect(introducing).toContain(
      `and gets it back in the cases listed in the terms, for example if you send nothing within ${REFUND_IF_SILENT_DAYS} days of their yes.`,
    );
  });

  it("leave the page the words that name the terms in her line, so that it can link to them as his line does", () => {
    // Nothing else on her signed-in screens leads to the terms, so a line that sends her there has to be a way there.
    const parts = introductionRuleParts(0, MAX_INTRODUCTIONS_PER_QUESTION);
    expect(parts.terms).toBe("the terms");
    expect(parts.before.endsWith("in the cases listed in ")).toBe(true);
    expect(`${parts.before}${parts.terms}${parts.after}`).toBe(introductionRuleSentence(0, MAX_INTRODUCTIONS_PER_QUESTION));
    // Once the limit is reached the line is about the limit alone and names no terms.
    const atLimit = introductionRuleParts(MAX_INTRODUCTIONS_PER_QUESTION, MAX_INTRODUCTIONS_PER_QUESTION);
    expect(atLimit.terms).toBeNull();
    expect(`${atLimit.before}${atLimit.after}`).toBe(
      introductionRuleSentence(MAX_INTRODUCTIONS_PER_QUESTION, MAX_INTRODUCTIONS_PER_QUESTION),
    );
  });

  it("are a link to the terms in her line on the question page, in the link style his line uses", () => {
    const question = screenWords("src/app/(app)/question/[id]/page.tsx");
    expectSaid(question, "introductionRuleParts(question.introductionsUsed, question.introductionsAllowed)");
    expect(question).toMatch(/<Link href="\/legal\/terms" className="link"> \{(\w+)\.terms\} <\/Link>/);
    // The whole line as one piece of text would leave the terms unlinked.
    expectSaid(question, "introductionRuleSentence(", false);
  });

  it("list on the decisions page every case the terms list", () => {
    const price = DECISIONS.find((decision) => decision.id === "price-at-his-yes")?.decision ?? "";
    // Both clocks run from his yes, so each case that counts time says so.
    const cases = [
      `writes nothing for ${REFUND_IF_SILENT_DAYS} days after his yes`,
      "ends it without writing",
      `within ${REFUND_IF_WITHDRAWN_HOURS} hours of it`,
      "deletes her account or is removed",
      "his report about her is upheld or unreviewed when she deletes her account",
    ];
    for (const words of cases) expect(price).toContain(words);
    // One case for each bullet of the terms' list, so a case added there has to be added here too.
    const terms = TERMS_DOC.sections.find((section) => section.heading === "Refunds");
    expect(terms?.bullets).toHaveLength(cases.length);
  });

  it("say on the terms that a report still waiting when the asker deletes their account returns the fee", () => {
    // Upholding it would return the fee, but the introduction goes with her account and the review could no
    // longer find the fee, so deleting the account returns it then (deleteMyAccount in src/server/account.ts).
    const bullets = TERMS_DOC.sections.find((section) => section.heading === "Refunds")?.bullets ?? [];
    expect(bullets).toContain(
      "A report you made about the asker in that introduction is upheld, or is still waiting for review when they delete their account.",
    );
  });

  it("say on the terms that after his own early ending only a report of his can return the fee", () => {
    // From the day of silence on, the silence case returns it whoever ends the introduction, so only an ending before then is narrowed.
    const refunds = TERMS_DOC.sections.find((section) => section.heading === "Refunds");
    const ownEnding = (refunds?.paragraphs ?? [])
      .flatMap(sentencesOf)
      .filter((sentence) => sentence.includes("end the introduction yourself"));
    expect(ownEnding).toHaveLength(1);
    expect(ownEnding[0]).toContain(`before ${REFUND_IF_SILENT_DAYS} days have passed since your yes`);
    expect(ownEnding[0]).toContain("only a report you made about the asker in it can still return the fee");
  });

  it("never promise a fee back for an upheld report without saying it must be the payer's report", () => {
    const decisionSentences = DECISIONS.flatMap((decision) => sentencesOf(ownWordsOf(decision.id)));
    const docSentences = DOCS.flatMap((doc) => passagesOf(doc).flatMap(sentencesOf));
    const aboutUpheldReports = [...decisionSentences, ...docSentences].filter(
      (sentence) => /\bupheld\b/.test(sentence) && /\b(refund\w*|fee)\b/.test(sentence),
    );
    expect(aboutUpheldReports.length).toBeGreaterThanOrEqual(4);
    for (const sentence of aboutUpheldReports) expect(sentence).toMatch(/\b(your report|his report|you made|paid)\b/);
  });
});

describe("blocking, wherever a page states where it is", () => {
  const blocking = () => SAFETY_DOC.sections.find((section) => section.heading === "Blocking, reporting and withdrawing");

  it("never promises a block beside an answer to someone whose question you answered and who has not been named to you", () => {
    const text = (blocking()?.paragraphs ?? []).join("\n");
    // The writer of an answer acts on his own answer there, not on the person (blockByAnswer, src/server/safety.ts).
    expect(text).not.toMatch(/Block: on every profile, answer and conversation/);
    expect(text).toMatch(/not introduced themselves to you[^.]*cannot block them/);
    expect(text).toMatch(/introduction that ended before you replied[^.]*report/);
  });

  it("says what Seen by offers instead, in the words its button uses", () => {
    const text = (blocking()?.paragraphs ?? []).join("\n");
    expect(text).toMatch(/Seen by[^.]*stop showing your profile/);
    expect(text).toContain("That is not a block: a question they ask later can still reach you.");
  });

  it("is offered beside a report on the grievance page only where the reporter knows who the person is", () => {
    const howTo = GRIEVANCE_DOC.sections.find((section) => section.heading === "How to complain");
    const text = (howTo?.paragraphs ?? []).join("\n");
    expect(text).not.toContain("You can block the person at the same moment.");
    expect(text).toContain("Where you know who the person is, you can block them at the same moment.");
    // Through an answer to someone who has not introduced themselves there is no block and no report, only taking the
    // answer back: his answer page has neither, and its Seen-by line offers nothing else (src/app/(app)/seen-by/lines.ts).
    expect(text).toMatch(/not introduced themselves to you[^.]*cannot block or report them through your answer/);
    expect(text).toContain('your Seen by list offers "Stop showing my profile to this person" instead');
    expect(text).toContain("is not a block, so a question they ask later can still reach you.");
    expect(text).toContain("To complain about them or their question, write to the Grievance Officer.");
    // Having seen their name while the introduction waited does not make a block possible once it has ended
    // unanswered: its page names nobody and offers a report alone (src/app/(app)/chat/[id]/page.tsx).
    const endedUnanswered =
      "An introduction that ended before you replied leaves them unnamed too, so its page offers a report and no block.";
    expect(text).toContain(endedUnanswered);
    expect(passagesOf(SAFETY_DOC).some((passage) => passage.includes(endedUnanswered))).toBe(true);
  });
});

/** "every answer", or a list ending in one ("every profile, answer and ..."), without "you read" after it. */
const EVERY_ANSWER = /\bevery (?:\w+, )*answer\b(?! you read)/i;

describe("the Report button, wherever a page states where it is", () => {
  it("is beside every answer you read, never beside every answer", () => {
    // The writer of an answer finds no Report button beside it: not on his answer page, not on its Seen-by line.
    const misplaced = DOCS.flatMap((doc) => passagesOf(doc).map((passage) => `${doc.slug}: ${passage}`)).filter(
      (passage) => /\b(report|block)\b/i.test(passage) && EVERY_ANSWER.test(passage),
    );
    expect(misplaced).toEqual([]);
    expect(GRIEVANCE_DOC.summary).toContain("every answer you read");
  });

  it("the check above notices every answer said without the words that limit it", () => {
    expect(EVERY_ANSWER.test("You can report a person from every profile, answer and conversation.")).toBe(true);
    expect(EVERY_ANSWER.test("It is on every profile, every answer and every conversation.")).toBe(true);
    expect(EVERY_ANSWER.test("Block: on every profile and conversation, and beside every answer you read.")).toBe(false);
  });
});

describe("the founder's queue, on whether a reported profile is hidden", () => {
  it("says whether a report is keeping it hidden, which is all the line knows", () => {
    // The line reads the hide a report sets (members.hiddenPendingReview, in listReports). A member who is
    // suspended or paused is out of view with that flag down, so "not hidden" would be false of her.
    const moderation = screenWords("src/app/(founder)/founder/moderation/page.tsx");
    expectSaid(moderation, "so each report below says whether a report is keeping the profile hidden now.");
    expectSaid(moderation, '"A report is keeping their profile hidden."');
    expectSaid(moderation, '"No report is keeping their profile hidden."');
    expectSaid(moderation, "says whether the profile is hidden now", false);
    expectSaid(moderation, "Their profile is not hidden.", false);
    expectSaid(moderation, "Their profile is hidden at the moment.", false);
  });
});

/** Words that say something happens before anyone has looked. */
const AT_ONCE = /\b(at once|immediately|straight away|the moment it is filed)\b/i;

/** A sentence that says a profile is hidden, or that something hides one, before anyone has looked. */
function claimsHidingAtOnce(sentence: string): boolean {
  return /\b(hides?|is hidden|are hidden)\b/i.test(sentence) && AT_ONCE.test(sentence);
}

/** Words that send the reader to the grievance page for when a report hides a profile, not only for why. */
const POINTS_TO_WHEN = /grievance page[^.]*\b(when|cases)\b|\b(when|cases)\b[^.]*grievance page/i;

/** Every string inside a value, however deeply it sits in arrays and objects. */
function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value !== null && typeof value === "object") return Object.values(value).flatMap(stringsIn);
  return [];
}

/** The sentences that say a report hides a profile at once as if every such report did, rather than that one can. */
function unconditionalHidingIn(passages: readonly string[]): string[] {
  return passages.flatMap(sentencesOf).filter((sentence) => claimsHidingAtOnce(sentence) && !/\bcan hide\b/i.test(sentence));
}

describe("a report hiding a profile at once, wherever a page says so", () => {
  const conditions = () =>
    GRIEVANCE_DOC.sections.find((section) => section.heading === "Why some reports hide a profile at once");

  it("is given all its conditions once, on the grievance page, as the server applies them", () => {
    // fileReport and reportByAnswer in src/server/safety.ts. The report form says the same in its own words
    // (REPORT_FORM_NOTE in src/components/safety/sentences.ts).
    const text = (conditions()?.paragraphs ?? []).join("\n");
    for (const category of AUTO_HIDE_CATEGORIES) expect(text).toContain(`"${REPORT_CATEGORY_LABELS[category]}"`);
    expect(text).toContain("a report of these kinds hides a profile at once only when all of the following hold.");
    // mayHideOnTheirWord looks for an earlier report from the same account. A deleted account leaves no link to the
    // one its owner joins with again, so the page promises the rule for an account, not for a person.
    expect(text).toContain("No earlier report from your account has already hidden that person.");
    expect(text).not.toContain("only once");
    expect(text).toContain("Your own profile is not paused or hidden.");
    // reportByAnswer is used only from the page of an introduction made through the reporter's answer. Whether he
    // ever answered a question of the person reported changes nothing anywhere else, and must not: he may not learn it.
    expect(text).toContain(
      "And if you report them from the page of an introduction they made through your answer to their question, " +
        "that introduction is still going or you have replied to it.",
    );
    expect(text).not.toContain("if you answered their question");
    expect(text).toContain(
      `Otherwise the report waits for a person and hides nobody, and a person must still act on it within ${TAKEDOWN_HOURS} hours.`,
    );
  });

  it("is said everywhere else in that section as something a report can do, so nothing there contradicts the conditions", () => {
    const paragraphs = conditions()?.paragraphs ?? [];
    const others = paragraphs.filter((paragraph) => !paragraph.includes("only when all of the following hold"));
    expect(others).toHaveLength(paragraphs.length - 1);
    expect(unconditionalHidingIn(others)).toEqual([]);
    expect(others[0]).toContain("can hide the reported profile and photo at once");
    expect(others[0]).toContain("When one does, nobody can see that profile until a person has looked at the report.");
  });

  it("is said on every other page with a pointer to those conditions, never as if every such report did it", () => {
    const unqualified: string[] = [];
    for (const doc of DOCS) {
      const passages = [
        doc.summary,
        ...doc.sections
          .filter((section) => section !== conditions())
          .flatMap((section) => [...section.paragraphs, ...(section.bullets ?? [])]),
      ];
      for (const passage of passages) {
        const aboutReports = /\breports?\b/i.test(passage);
        if (aboutReports && sentencesOf(passage).some(claimsHidingAtOnce) && !POINTS_TO_WHEN.test(passage)) {
          unqualified.push(`${doc.slug}: ${passage}`);
        }
      }
    }
    // The founder's queue is all about reports, so every sentence there counts, and it carries its own pointer.
    for (const sentence of sentencesOf(screenWords("src/app/(founder)/founder/moderation/page.tsx"))) {
      if (claimsHidingAtOnce(sentence) && !POINTS_TO_WHEN.test(sentence)) unqualified.push(`moderation: ${sentence}`);
    }
    expect(unqualified).toEqual([]);
  });

  it("is said on the decisions page and in the founder's Books with the same pointer", async () => {
    const books = await import("./books");
    const passages = [
      ...DECISIONS.flatMap((decision) => [
        decision.title,
        decision.decision,
        decision.why,
        decision.assumption,
        decision.killLine ?? "",
        ...decision.rejected.flatMap((rejected) => [rejected.option, rejected.reason]),
      ]),
      ...stringsIn(Object.values(books)),
    ];
    const unqualified = passages.filter(
      (passage) =>
        /\breports?\b/i.test(passage) && sentencesOf(passage).some(claimsHidingAtOnce) && !POINTS_TO_WHEN.test(passage),
    );
    expect(unqualified).toEqual([]);
  });

  it("the check above notices a claim made without the conditions, and a pointer that gives only the reason", () => {
    expect(claimsHidingAtOnce("Reports of these kinds hide that person's profile at once.")).toBe(true);
    expect(claimsHidingAtOnce("The profile is hidden the moment it is filed.")).toBe(true);
    expect(claimsHidingAtOnce("The profile is hidden by software straight away.")).toBe(true);
    expect(claimsHidingAtOnce("It also notes whether a report hid a profile at once.")).toBe(false);
    expect(POINTS_TO_WHEN.test("The grievance page explains why.")).toBe(false);
    expect(POINTS_TO_WHEN.test("The grievance page lists when they do.")).toBe(true);
    expect(POINTS_TO_WHEN.test("In the cases the grievance page lists, software hides the profile.")).toBe(true);
    // The words the grievance section had before its conditions were written out, which an edit could bring back.
    expect(
      unconditionalHidingIn([
        "Reports of these kinds hide the reported profile and photo immediately, before any person has reviewed it.",
      ]),
    ).toHaveLength(1);
    expect(unconditionalHidingIn(["Reports of these kinds can hide the reported profile and photo at once."])).toEqual([]);
  });
});

/** Every source file under src/, tests left out, with its path from the project's folder in forward slashes. */
function sourceFiles(): { file: string; source: string }[] {
  const found: { file: string; source: string }[] = [];
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        found.push({ file: path.relative(ROOT, full).split(path.sep).join("/"), source: readFileSync(full, "utf8") });
      }
    }
  };
  visit(path.join(ROOT, "src"));
  return found;
}

/** The words of a comment as one line, without the stars that open each of its lines. */
function commentWords(comment: string): string {
  return comment.replace(/\n\s*\*(?!\/) ?/g, " ").replace(/\s+/g, " ");
}

describe("the event log, wherever its uses are stated", () => {
  it("names above the events table every file that reads the log, and no other, so that nobody stops writing a line that is read", () => {
    // A read selects from the table or joins it. Writing a line (insert) and the demo's clean-up (delete) are not reads.
    const readers = sourceFiles()
      .filter(({ source }) => /\.(?:from|innerJoin|leftJoin|rightJoin|fullJoin)\(\s*events\b|\.query\.events\b/.test(source))
      .map(({ file }) => file)
      .sort();
    expect(readers.length).toBeGreaterThan(0);
    const schema = readFileSync(path.join(ROOT, "src/db/schema.ts"), "utf8");
    const comment = commentWords(/\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*export const events = pgTable/.exec(schema)?.[1] ?? "");
    const named = [...new Set([...comment.matchAll(/src\/[\w()[\]./-]+?\.tsx?\b/g)].map((match) => match[0]))]
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .sort();
    expect(named).toEqual(readers);
  });

  it("are left to that list where a line is written, so that the two cannot disagree", () => {
    const notices = readFileSync(path.join(ROOT, "src/server/notices.ts"), "utf8");
    const comment = commentWords(/\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*export async function recordEvent/.exec(notices)?.[1] ?? "");
    expectSaid(comment, "the events table in src/db/schema.ts lists them with their readers");
    expectSaid(comment, "the rest are only kept", false);
  });

  it("are stated on the privacy page, the reading of reports included", () => {
    const log = passagesOf(PRIVACY_DOC).find((passage) => passage.startsWith("A plain log of things that happened"));
    expect(log).toContain("shows how far you have got in joining");
    expect(log).toContain("judge each question by the choices you had");
    expect(log).toContain("It also notes whether a report hid a profile at once");
    // The once rule looks for an earlier report from the same account (mayHideOnTheirWord in src/server/safety.ts),
    // and a deleted account leaves no link to the one its owner joins with again.
    expect(log).toContain("the reports from one account can do that to the same person only once");
    expect(log).not.toContain("one member's reports");
    expect(log).toContain("if you could not be seen during their time to reply, they are not locked out");
  });
});

// =====================================================================
// House style, checked on the source files themselves
// =====================================================================

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Every file this content lives in, this test included, as written on disk. */
function contentFiles(): { name: string; source: string }[] {
  const docsDir = path.join(HERE, "docs");
  const paths = [
    ...readdirSync(docsDir)
      .filter((name) => name.endsWith(".ts"))
      .sort()
      .map((name) => path.join(docsDir, name)),
    path.join(HERE, "decisions.ts"),
    path.join(HERE, "content.test.ts"),
  ];
  return paths.map((file) => ({ name: path.basename(file), source: readFileSync(file, "utf8") }));
}

describe("house style", () => {
  it("uses no long dashes anywhere", () => {
    // The en dash and the em dash, built from their character codes so that this file passes its own check.
    const longDashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
    for (const file of contentFiles()) expect(file.source, file.name).not.toMatch(longDashes);
  });

  it("never names a writing assistant, or the company behind one", () => {
    // The names are spelled backwards for the same reason: this file is checked too.
    const names = ["edualc", "ciporhtna", "tpgtahc", "tpg", "ianepo", "tolipoc", "inimeg", "mll", "tobtahc"].map(
      (backwards) => [...backwards].reverse().join(""),
    );
    const named = new RegExp(`\\b(${names.join("|")})\\b`, "i");
    // The two-letter abbreviation for machine intelligence, with or without full stops.
    const abbreviation = /\bA\.?I\b\.?/;
    for (const file of contentFiles()) {
      expect(file.source, file.name).not.toMatch(named);
      expect(file.source, file.name).not.toMatch(abbreviation);
    }
  });

  it("never borrows the date the pages were last changed as the date of a finding, so that moving it cannot change a fact", () => {
    // Built in two pieces for the same reason: this file is checked too.
    const borrowed = "$" + "{DOCS_UPDATED}";
    for (const file of contentFiles()) expect(file.source.includes(borrowed), file.name).toBe(false);
  });

  it("finds all nine content files, so that the checks above are not passing on nothing", () => {
    expect(contentFiles().map((file) => file.name)).toEqual([
      "community-rules.ts",
      "elitmus-data.ts",
      "grievance.ts",
      "privacy.ts",
      "safety.ts",
      "terms.ts",
      "types.ts",
      "decisions.ts",
      "content.test.ts",
    ]);
  });
});
