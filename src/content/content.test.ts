import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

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

describe("refunds, wherever a page states them", () => {
  it("list on the decisions page every case the terms list", () => {
    const price = DECISIONS.find((decision) => decision.id === "price-at-his-yes")?.decision ?? "";
    const cases = [
      `writes nothing for ${REFUND_IF_SILENT_DAYS} days`,
      "ends it without writing",
      `within ${REFUND_IF_WITHDRAWN_HOURS} hours`,
      "deletes her account or is removed",
      "his report about her is upheld",
    ];
    for (const words of cases) expect(price).toContain(words);
    // One case for each bullet of the terms' list, so a case added there has to be added here too.
    const terms = TERMS_DOC.sections.find((section) => section.heading === "Refunds");
    expect(terms?.bullets).toHaveLength(cases.length);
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

  it("finds all nine content files, so that the two checks above are not passing on nothing", () => {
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
