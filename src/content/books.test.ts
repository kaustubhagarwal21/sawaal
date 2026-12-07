import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { CITIES } from "@/config/options";
import {
  ANSWERS_PER_QUESTION,
  CITY_OPENS_AT_ASKERS,
  CITY_STOP_DAY,
  INTRODUCTION_FEE_INR,
  MAX_INTRODUCTIONS_PER_QUESTION,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  RESPONSE_WINDOW_HOURS,
  WAIVERS_PER_YEAR,
  WEEK_DAYS,
} from "@/config/rules";

import {
  EMPLOYERS_LEFT_OUT,
  FAMILY_PAGE_PRICE_INR,
  GO_NO_GO_ASKERS_PER_WEEK,
  GO_NO_GO_MEASURE,
  HYPOTHESES,
  MARKET_DEFAULTS,
  PILOT_CITY,
  PILOT_COST_INR,
  PILOT_COSTS,
  PILOT_DAYS,
  PILOT_MEASURE_IDS,
  PILOT_MEASURES,
  REVENUE_FACTORS,
  REVENUE_PLAINLY,
  ROUTES_TO_MONEY,
  SCENARIO_NAMES,
  STOP_RULE_MEASURE,
  grouped,
  inr,
  lakh,
  measureDefinition,
  revenueFactor,
  revenueFor,
  shareInWords,
  thresholdInWords,
} from "./books";
import { DECISIONS } from "./decisions";

const LAKH = 100_000;

function killLineOfDecision(id: string): string | undefined {
  return DECISIONS.find((decision) => decision.id === id)?.killLine;
}

/** Every sentence the Books page shows from this file. */
function allText(): string[] {
  return [
    ...PILOT_MEASURES.flatMap((measure) => [measure.name, measure.counts, thresholdInWords(measure)]),
    ...HYPOTHESES.flatMap((hypothesis) => [hypothesis.believed, hypothesis.killLine]),
    ...PILOT_COSTS.flatMap((line) => [line.item, line.basis, line.source ?? ""]),
    ...REVENUE_FACTORS.flatMap((factor) => [factor.name, factor.basis]),
    ...Object.values(SCENARIO_NAMES),
    ...REVENUE_PLAINLY,
    ...ROUTES_TO_MONEY.flatMap((route) => [route.title, route.text]),
    EMPLOYERS_LEFT_OUT.title,
    EMPLOYERS_LEFT_OUT.decision,
    EMPLOYERS_LEFT_OUT.why,
    ...Object.values(MARKET_DEFAULTS.basis),
  ].filter((text) => text !== "");
}

// =====================================================================
// The pilot, its stop rule and its one number
// =====================================================================

describe("the pilot", () => {
  it("runs in a city that is open", () => {
    expect(CITIES.find((city) => city.id === PILOT_CITY)?.open).toBe(true);
  });

  it("judges the go or no-go number against its own target, by the last day of the pilot", () => {
    expect(measureDefinition(GO_NO_GO_MEASURE)).toMatchObject({
      kind: "count",
      threshold: GO_NO_GO_ASKERS_PER_WEEK,
      side: "at_least",
      byDay: PILOT_DAYS,
    });
  });

  it("stops the city below the city gate by the stop day", () => {
    expect(measureDefinition(STOP_RULE_MEASURE)).toMatchObject({
      kind: "count",
      threshold: CITY_OPENS_AT_ASKERS,
      side: "at_least",
      byDay: CITY_STOP_DAY,
    });
  });

  it("agrees with the decisions page on both numbers, so the two pages cannot disagree", () => {
    const goNoGo = killLineOfDecision("honest-money") ?? "";
    expect(goNoGo).toContain(`${GO_NO_GO_ASKERS_PER_WEEK} askers`);
    expect(goNoGo).toContain(`day ${PILOT_DAYS}`);
    const stop = killLineOfDecision("city-gate") ?? "";
    expect(stop).toContain(`${CITY_OPENS_AT_ASKERS} verified askers`);
    expect(stop).toContain(`day ${CITY_STOP_DAY}`);
  });
});

// =====================================================================
// Measures and hypotheses
// =====================================================================

describe("the pilot measures", () => {
  it("are each listed once, in the declared order", () => {
    expect(PILOT_MEASURES.map((measure) => measure.id)).toEqual([...PILOT_MEASURE_IDS]);
  });

  it("each say what they count, and a share's threshold lies between nothing and everything", () => {
    for (const measure of PILOT_MEASURES) {
      expect(measure.name.trim(), measure.id).not.toBe("");
      expect(measure.counts.trim(), measure.id).not.toBe("");
      if (measure.kind === "share") {
        expect(measure.threshold, measure.id).toBeGreaterThan(0);
        expect(measure.threshold, measure.id).toBeLessThan(1);
        expect(measure.byDay, measure.id).toBeNull();
      } else {
        expect(Number.isInteger(measure.threshold), measure.id).toBe(true);
        expect(measure.byDay, measure.id).not.toBeNull();
      }
    }
  });

  it("are put in words the way a reader expects", () => {
    expect(shareInWords(0.5)).toBe("half");
    expect(shareInWords(0.2)).toBe("20%");
    expect(thresholdInWords(measureDefinition("verified_askers"))).toBe(
      `at least ${CITY_OPENS_AT_ASKERS} by day ${CITY_STOP_DAY}`,
    );
    expect(thresholdInWords(measureDefinition("answers_generic"))).toBe("at most half");
  });
});

describe("the hypotheses", () => {
  it("are one for each measure, in the same order", () => {
    expect(HYPOTHESES.map((hypothesis) => hypothesis.measure)).toEqual([...PILOT_MEASURE_IDS]);
  });

  it("use the decisions page's own kill line wherever it has one", () => {
    const withDecision = HYPOTHESES.filter((hypothesis) => hypothesis.decisionId !== null);
    expect(withDecision.length).toBeGreaterThanOrEqual(7);
    for (const hypothesis of withDecision) {
      expect(hypothesis.killLine, hypothesis.measure).toBe(killLineOfDecision(hypothesis.decisionId as string));
    }
  });

  it("state in the kill line the threshold the Books judge the measure by", () => {
    for (const hypothesis of HYPOTHESES) {
      const measure = measureDefinition(hypothesis.measure);
      const threshold = measure.kind === "share" ? shareInWords(measure.threshold) : String(measure.threshold);
      expect(hypothesis.killLine, hypothesis.measure).toContain(threshold);
      if (measure.byDay !== null) expect(hypothesis.killLine, hypothesis.measure).toContain(`day ${measure.byDay}`);
      expect(hypothesis.believed, hypothesis.measure).toMatch(/^That /);
    }
  });
});

// =====================================================================
// Money
// =====================================================================

describe("the cost of the pilot", () => {
  it("adds up to roughly Rs 5 to 6 lakh", () => {
    expect(PILOT_COST_INR).toBe(PILOT_COSTS.reduce((total, line) => total + line.amountInr, 0));
    expect(PILOT_COST_INR).toBeGreaterThanOrEqual(5 * LAKH);
    expect(PILOT_COST_INR).toBeLessThanOrEqual(6 * LAKH);
  });

  it("gives every line an amount and one line of basis, and says so where a figure is assumed", () => {
    for (const line of PILOT_COSTS) {
      expect(line.item.trim(), line.item).not.toBe("");
      expect(line.amountInr, line.item).toBeGreaterThan(0);
      expect(line.basis, line.item).not.toMatch(/\n/);
      if (line.source === null) expect(line.basis, line.item).toMatch(/^Assumed/);
      else expect(line.source.trim(), line.item).not.toBe("");
    }
  });

  it("covers what a bootstrapped pilot pays for, reserve last", () => {
    const items = PILOT_COSTS.map((line) => line.item.toLowerCase()).join(" | ");
    for (const word of ["people", "mailing", "identity", "hosting", "moderation", "legal", "reserve"]) {
      expect(items).toContain(word);
    }
    expect(PILOT_COSTS[PILOT_COSTS.length - 1].item.toLowerCase()).toContain("reserve");
  });
});

describe("the revenue arithmetic", () => {
  it("names each factor once, with its basis", () => {
    const ids = REVENUE_FACTORS.map((factor) => factor.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const factor of REVENUE_FACTORS) {
      expect(factor.name.trim(), factor.id).not.toBe("");
      expect(factor.basis.trim(), factor.id).not.toBe("");
      if (factor.kind === "share") {
        for (const value of Object.values(factor.values)) {
          expect(value, factor.id).toBeGreaterThan(0);
          expect(value, factor.id).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("charges the price the product charges", () => {
    expect(revenueFactor("price").values).toEqual({ pilot: INTRODUCTION_FEE_INR, firstYear: INTRODUCTION_FEE_INR });
  });

  it("multiplies every factor together", () => {
    const product = (scenario: "pilot" | "firstYear") =>
      Math.round(REVENUE_FACTORS.reduce((total, factor) => total * factor.values[scenario], 1));
    expect(revenueFor("pilot")).toBe(product("pilot"));
    expect(revenueFor("firstYear")).toBe(product("firstYear"));
  });

  it("earns of the order of Rs 10,000 in the pilot and roughly Rs 1 to 2 lakh in a first year", () => {
    expect(revenueFor("pilot")).toBeGreaterThan(5_000);
    expect(revenueFor("pilot")).toBeLessThan(20_000);
    expect(revenueFor("firstYear")).toBeGreaterThanOrEqual(LAKH);
    expect(revenueFor("firstYear")).toBeLessThanOrEqual(2 * LAKH);
  });

  it("says so plainly, with the sums it computed, and calls a first year's sum a ceiling", () => {
    const plainly = REVENUE_PLAINLY.join(" ");
    expect(plainly).toContain(inr(revenueFor("pilot")));
    expect(plainly).toContain(`about ${lakh(revenueFor("firstYear"))}: a ceiling and not a forecast`);
    expect(plainly).toContain(lakh(PILOT_COST_INR));
    // One figure for a first year, the computed one, and no range beside it.
    expect(plainly).not.toMatch(/Rs \d+ to \d+ lakh/);
  });

  it("assumes refunds in the cases the product refunds, saying whose report must be upheld", () => {
    const basis = revenueFactor("keptShare").basis;
    expect(basis).toContain(`writes nothing for ${REFUND_IF_SILENT_DAYS} days after the yes`);
    expect(basis).toContain("ends the introduction without writing");
    expect(basis).toContain(`within ${REFUND_IF_WITHDRAWN_HOURS} hours of the yes`);
    expect(basis).toContain("deletes their account or is removed while the two are talking");
    expect(basis).toContain("the answerer's report about the asker is upheld");
    expect(basis).toContain("is still waiting for review when the asker deletes their account");
  });

  it("names the routes to money that matters, the family page with its price", () => {
    const routes = ROUTES_TO_MONEY.map((route) => `${route.title} ${route.text}`.toLowerCase()).join(" | ");
    for (const words of ["cities", "graduating batch", "older batches", "family"]) expect(routes).toContain(words);
    expect(routes).toContain(inr(FAMILY_PAGE_PRICE_INR).toLowerCase());
    expect(routes).toContain("not built");
  });

  it("leaves employers out for the reason the decisions page gives", () => {
    const decision = DECISIONS.find((one) => one.id === "employers-out");
    expect(EMPLOYERS_LEFT_OUT).toEqual({ title: decision?.title, decision: decision?.decision, why: decision?.why });
  });
});

describe("the city model's starting inputs", () => {
  it("give a basis for every input", () => {
    for (const key of Object.keys(MARKET_DEFAULTS.value) as (keyof typeof MARKET_DEFAULTS.value)[]) {
      expect(MARKET_DEFAULTS.basis[key].trim().length, key).toBeGreaterThan(10);
    }
  });

  it("start at the city gate, charge the product's price and agree with the revenue arithmetic", () => {
    const { value } = MARKET_DEFAULTS;
    expect(value.startAskers).toBe(CITY_OPENS_AT_ASKERS);
    expect(value.feeInr).toBe(INTRODUCTION_FEE_INR);
    expect(value.introductionsPerQuestion).toBe(revenueFactor("introductionsPerQuestion").values.firstYear);
    expect(value.yesShare).toBe(revenueFactor("yesShare").values.firstYear);
    expect(value.paidShare).toBe(revenueFactor("paidShare").values.firstYear);
    expect(value.keptShare).toBe(revenueFactor("keptShare").values.firstYear);
  });
});

// =====================================================================
// Numbers: a rule is read from the rules, never typed
// =====================================================================

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(path.join(HERE, "books.ts"), "utf8");
const THIS_TEST = readFileSync(path.join(HERE, "books.test.ts"), "utf8");

describe("numbers", () => {
  it("never type a product rule into the source: each is interpolated from the rules", () => {
    const typed = [
      new RegExp(`\\b${INTRODUCTION_FEE_INR}\\b`),
      new RegExp(`(?<![.\\d])\\b${CITY_OPENS_AT_ASKERS}\\b`),
      new RegExp(`(?<![.\\d])\\b${CITY_STOP_DAY}\\b`),
      new RegExp(`\\b${ANSWERS_PER_QUESTION} answers`),
      new RegExp(`\\b${WEEK_DAYS} days`),
      new RegExp(`\\b${QUESTION_OPEN_DAYS} days`),
      new RegExp(`\\b${REFUND_IF_SILENT_DAYS} days`),
      new RegExp(`\\b${REFUND_IF_WITHDRAWN_HOURS} hours`),
      new RegExp(`\\b${RESPONSE_WINDOW_HOURS} hours`),
      new RegExp(`at most ${MAX_INTRODUCTIONS_PER_QUESTION}\\b`),
      new RegExp(`\\b${WAIVERS_PER_YEAR} waiver`),
    ];
    for (const pattern of typed) expect(SOURCE, String(pattern)).not.toMatch(pattern);
  });

  it("state no number of hours or days that is not a rule or the pilot's own length", () => {
    const days = [WEEK_DAYS, QUESTION_OPEN_DAYS, REFUND_IF_SILENT_DAYS, CITY_STOP_DAY, PILOT_DAYS];
    const hours = [RESPONSE_WINDOW_HOURS, REFUND_IF_WITHDRAWN_HOURS];
    const stray: string[] = [];
    for (const text of allText()) {
      for (const match of text.matchAll(/\b(\d+)[ -](hour|day)s?\b/g)) {
        if (!(match[2] === "hour" ? hours : days).includes(Number(match[1]))) stray.push(match[0]);
      }
      for (const match of text.matchAll(/\bday (\d+)\b/g)) {
        if (!days.includes(Number(match[1]))) stray.push(match[0]);
      }
    }
    expect(stray).toEqual([]);
  });

  it("never spell a number of hours or days in words, where the check above could not see it", () => {
    const inWords =
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|twenty|twenty-four|twenty-eight|thirty|forty-five|ninety|seventy-two)[ -](hour|day)s?\b/i;
    for (const text of allText()) expect(text).not.toMatch(inWords);
  });

  it("group large numbers the Indian way", () => {
    expect(grouped(1_000_000)).toBe("10,00,000");
    expect(inr(9_655)).toBe("Rs 9,655");
    expect(lakh(592_000)).toBe("Rs 5.9 lakh");
  });
});

// =====================================================================
// House style
// =====================================================================

describe("house style", () => {
  it("never raises its voice", () => {
    for (const text of allText()) expect(text).not.toContain("!");
  });

  it("uses no long dashes, in this file or the test", () => {
    const longDashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
    expect(SOURCE).not.toMatch(longDashes);
    expect(THIS_TEST).not.toMatch(longDashes);
  });

  it("contains none of the names the house style bans", () => {
    // Spelled backwards, so that this file passes its own check.
    const names = ["edualc", "ciporhtna", "tpgtahc", "tpg", "ianepo", "tolipoc", "inimeg", "mll", "tobtahc"].map(
      (backwards) => [...backwards].reverse().join(""),
    );
    const named = new RegExp(`\\b(${names.join("|")})\\b`, "i");
    const abbreviation = /\bA\.?I\b\.?/;
    for (const source of [SOURCE, THIS_TEST]) {
      expect(source).not.toMatch(named);
      expect(source).not.toMatch(abbreviation);
    }
  });
});
