import { describe, expect, it } from "vitest";

import { simulateMarket, totalRevenue, type MarketInputs } from "./market";
import { REACH_DEFAULTS, reachFunnel } from "./reach";

describe("how many people one invitation reaches", () => {
  it("turns a million addresses into a few hundred askers in one city", () => {
    const reach = reachFunnel(REACH_DEFAULTS.value);
    expect(reach.delivered).toBe(650_000);
    expect(reach.clicked).toBe(12_740);
    expect(reach.joined).toBe(3_376);
    expect(reach.finished).toBe(2_363);
    expect(reach.inCity).toBe(1_063);
    expect(reach.askers).toBe(213);
    expect(reach.answerers).toBe(851);
    expect(reach.answerersPerAsker).toBe(4);
  });

  it("shows how little is left if the list responds at a fifth of the benchmark", () => {
    const reach = reachFunnel({ ...REACH_DEFAULTS.value, clicked: REACH_DEFAULTS.value.clicked / 5 });
    expect(reach.askers).toBe(43); // below the 60 a city needs to open
  });

  it("has a stated basis for every default", () => {
    for (const key of Object.keys(REACH_DEFAULTS.value)) {
      expect(REACH_DEFAULTS.basis[key as keyof typeof REACH_DEFAULTS.basis].length).toBeGreaterThan(20);
    }
    expect(reachFunnel({ ...REACH_DEFAULTS.value, askers: 0 }).answerersPerAsker).toBeNull();
  });
});

describe("a city month by month", () => {
  const base: MarketInputs = {
    months: 6,
    startAskers: 60,
    startAnswerers: 240,
    newAskersPerMonth: 0,
    newAnswerersPerMonth: 0,
    weeklyAskShare: 0.5,
    introductionsPerQuestion: 0.6,
    yesShare: 0.8,
    pairedOffShare: 0.25,
    driftAwayShare: 0,
    paidShare: 0.4,
    keptShare: 0.9,
    feeInr: 149,
  };

  it("works out a month's questions, room, places and allowance from the number of askers", () => {
    const [first] = simulateMarket(base);
    expect(first).toMatchObject({
      month: 1,
      askers: 60,
      answerers: 240,
      answerersPerAsker: 4,
      questionsPerWeek: 30,
      capacityPerWeek: 240,
      admitted: 240,
      waiting: 0,
      allowance: 1,
    });
    // 30 questions a week for a month, 0.6 introductions each, 80% yes, a quarter pair off.
    expect(first.introductions).toBe(78);
    expect(first.yeses).toBe(62);
    expect(first.pairedOff).toBe(16);
    expect(first.revenueInr).toBe(Math.round(62.4 * 0.4 * 0.9 * 149));
  });

  it("drifts towards more answerers per asker when nobody new arrives, because pairs leave from both sides", () => {
    const months = simulateMarket(base);
    const ratios = months.map((month) => month.answerersPerAsker ?? 0);
    for (let index = 1; index < ratios.length; index += 1) {
      expect(ratios[index]).toBeGreaterThanOrEqual(ratios[index - 1]);
    }
    expect(ratios[ratios.length - 1]).toBeGreaterThan(4.5);
    // Fewer askers means less room, so some answerers lose their place.
    expect(months[months.length - 1].waiting).toBeGreaterThan(0);
  });

  it("holds its ratio when new askers keep arriving", () => {
    const months = simulateMarket({ ...base, newAskersPerMonth: 16, newAnswerersPerMonth: 16 });
    const last = months[months.length - 1];
    expect(last.answerersPerAsker).toBeCloseTo(4, 0);
  });

  it("adds up revenue and never lets a side go below zero", () => {
    const months = simulateMarket({ ...base, pairedOffShare: 1, months: 24 });
    expect(months.every((month) => month.askers >= 0 && month.answerers >= 0)).toBe(true);
    expect(totalRevenue(simulateMarket(base))).toBe(simulateMarket(base).reduce((sum, m) => sum + m.revenueInr, 0));
  });
});
