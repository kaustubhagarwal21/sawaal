import { describe, expect, it } from "vitest";

import { ALLOWANCE_MAX, ALLOWANCE_MIN, ANSWERS_PER_QUESTION, CITY_OPENS_AT_ASKERS } from "@/config/rules";

import { cityCapacity, weeklyAllowance } from "./allowance";
import { shareWithNone } from "./odds";
import {
  HORIZON_WEEKS,
  QUESTIONS_RANGE,
  RATIO_RANGE,
  answerersInTen,
  answersAWeek,
  askersForWhatIf,
  introductionEvery,
  startingRatio,
  whatIf,
} from "./what-if";

/** A city of sixty askers, the size the demo city is built at, with the sliders where the test puts them. */
function sixtyAskers(answerersPerAsker: number, questionsPerAskerPerMonth: number, introductionsPerAnswer: number | null = 0.1) {
  return whatIf({ askers: 60, answerersPerAsker, questionsPerAskerPerMonth, introductionsPerAnswer });
}

/** Every position the two sliders can be in. */
function everySliderPosition(): { ratio: number; questions: number }[] {
  const positions: { ratio: number; questions: number }[] = [];
  for (let ratio = RATIO_RANGE.min; ratio <= RATIO_RANGE.max; ratio += RATIO_RANGE.step) {
    for (let questions = QUESTIONS_RANGE.min; questions <= QUESTIONS_RANGE.max; questions += QUESTIONS_RANGE.step) {
      positions.push({ ratio, questions });
    }
  }
  return positions;
}

describe("a city like the demo city", () => {
  // Sixty askers asking twice a month, about four and a third answerers for each.
  const city = sixtyAskers(4.3, 2, 1 / 12);

  it("counts the people, the questions and the room they make", () => {
    expect(city).toMatchObject({
      askers: 60,
      answerers: 258,
      questionsPerWeek: 30, // 120 questions in four weeks
      capacity: 30 * ANSWERS_PER_QUESTION,
    });
  });

  it("gives places only while there is room for one answer each, and leaves the rest waiting", () => {
    expect(city.withAPlace).toBe(240);
    expect(city.waiting).toBe(18);
    expect(city.shareReadable).toBeCloseTo(240 / 258);
  });

  it("gives everyone with a place the same one answer a week", () => {
    expect(city.allowance).toBe(1);
    expect(city.answersPerWeek).toBe(1);
  });

  it("works out the wait between introductions at the city's own rate", () => {
    expect(city.weeksBetweenIntroductions).toBeCloseTo(12);
  });

  it("counts those still waiting for a place among the answerers with no introduction", () => {
    const unlucky = 240 * shareWithNone(1 / 12, HORIZON_WEEKS);
    expect(city.shareWithNoIntroduction).toBeCloseTo((18 + unlucky) / 258);
  });
});

describe("the allowance", () => {
  it("is the one the server would give, from the same two rules", () => {
    for (const { ratio, questions } of everySliderPosition()) {
      const result = sixtyAskers(ratio, questions);
      expect(result.capacity).toBe(cityCapacity(result.questionsPerWeek));
      expect(result.allowance).toBe(weeklyAllowance(result.capacity, result.withAPlace));
    }
  });

  it("stops at the most anyone may write, so in a balanced city some questions never fill", () => {
    const balanced = sixtyAskers(1, 8);

    expect(balanced.capacity).toBe(960);
    expect(balanced.withAPlace).toBe(60);
    expect(balanced.allowance).toBe(ALLOWANCE_MAX);
    expect(balanced.answersPerWeek).toBe(ALLOWANCE_MAX);
    expect(balanced.shareReadable).toBe(1);
  });

  it("is rounded up, so the room is shared out and nobody writes into a full question", () => {
    // Room for 360 answers among 210 people: two each are allowed, about 1.7 each fit.
    const result = sixtyAskers(3.5, 3);

    expect(result.capacity).toBe(360);
    expect(result.withAPlace).toBe(210);
    expect(result.allowance).toBe(2);
    expect(result.answersPerWeek).toBeCloseTo(360 / 210);
  });

  it("never promises more reading than the questions make room for", () => {
    for (const { ratio, questions } of everySliderPosition()) {
      const result = sixtyAskers(ratio, questions);
      expect(result.allowance).toBeGreaterThanOrEqual(ALLOWANCE_MIN);
      expect(result.allowance).toBeLessThanOrEqual(ALLOWANCE_MAX);
      expect(result.answersPerWeek).toBeLessThanOrEqual(result.allowance);
      expect(result.withAPlace * result.answersPerWeek).toBeLessThanOrEqual(result.capacity + 1e-9);
      expect(result.withAPlace + result.waiting).toBe(result.answerers);
    }
  });
});

describe("a more lopsided city", () => {
  it("leaves most answerers waiting for a place when there are eight for every asker", () => {
    const result = sixtyAskers(8, 1);

    expect(result.answerers).toBe(480);
    expect(result.capacity).toBe(120);
    expect(result.withAPlace).toBe(120);
    expect(result.shareReadable).toBe(0.25);
    expect(result.allowance).toBe(1);
  });

  it("is never better for an answerer than a less lopsided one", () => {
    for (let questions = QUESTIONS_RANGE.min; questions <= QUESTIONS_RANGE.max; questions += QUESTIONS_RANGE.step) {
      let previous = sixtyAskers(RATIO_RANGE.min, questions);
      for (let ratio = RATIO_RANGE.min + RATIO_RANGE.step; ratio <= RATIO_RANGE.max; ratio += RATIO_RANGE.step) {
        const next = sixtyAskers(ratio, questions);
        expect(next.shareReadable).toBeLessThanOrEqual(previous.shareReadable);
        expect(next.allowance).toBeLessThanOrEqual(previous.allowance);
        expect(next.shareWithNoIntroduction!).toBeGreaterThanOrEqual(previous.shareWithNoIntroduction! - 1e-9);
        previous = next;
      }
    }
  });

  it("is helped by askers asking more often", () => {
    const rarely = sixtyAskers(6, 1);
    const often = sixtyAskers(6, 4);

    expect(often.shareReadable).toBeGreaterThan(rarely.shareReadable);
    expect(often.shareWithNoIntroduction!).toBeLessThan(rarely.shareWithNoIntroduction!);
  });
});

describe("the introduction figures", () => {
  it("are left blank instead of guessed when the city has no rate to base them on", () => {
    for (const rate of [null, 0]) {
      const result = sixtyAskers(4, 2, rate);
      expect(result.weeksBetweenIntroductions).toBeNull();
      expect(result.shareWithNoIntroduction).toBeNull();
      expect(result.allowance).toBe(1); // the rules still apply
    }
  });

  it("keep every share between none and all", () => {
    for (const { ratio, questions } of everySliderPosition()) {
      const result = sixtyAskers(ratio, questions, 0.3);
      for (const share of [result.shareReadable, result.shareWithNoIntroduction!]) {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(1);
      }
    }
  });

  it("treat a rate above one introduction per answer as one", () => {
    expect(sixtyAskers(1, 2, 3).shareWithNoIntroduction).toBe(0);
  });
});

describe("numbers outside the sliders", () => {
  it("are brought inside the sliders' ranges, and questions are counted whole", () => {
    const low = sixtyAskers(0, 0.2);
    expect(low.answerers).toBe(60 * RATIO_RANGE.min);
    expect(low.questionsPerWeek).toBe(sixtyAskers(RATIO_RANGE.min, QUESTIONS_RANGE.min).questionsPerWeek);

    const high = sixtyAskers(50, 2.4);
    expect(high.answerers).toBe(60 * RATIO_RANGE.max);
    expect(high.questionsPerWeek).toBe(30);
  });

  it("are worked out for at least one asker, so nothing is divided by zero", () => {
    const empty = whatIf({ askers: 0, answerersPerAsker: 4, questionsPerAskerPerMonth: 2, introductionsPerAnswer: 0.1 });

    expect(empty.askers).toBe(1);
    expect(Number.isFinite(empty.answersPerWeek)).toBe(true);
    expect(Number.isFinite(empty.shareWithNoIntroduction!)).toBe(true);
  });
});

describe("where the sliders start", () => {
  it("starts the ratio at the city's own figure, on the nearest step the slider has", () => {
    expect(startingRatio(4.3)).toBe(4.5);
    expect(startingRatio(4.2)).toBe(4);
    expect(startingRatio(6)).toBe(6);
  });

  it("keeps the start inside the slider", () => {
    expect(startingRatio(0.4)).toBe(RATIO_RANGE.min);
    expect(startingRatio(12.7)).toBe(RATIO_RANGE.max);
  });

  it("starts a city with no askers at a balanced city", () => {
    expect(startingRatio(null)).toBe(RATIO_RANGE.min);
  });

  it("does the sums for the city's own askers, or for the number a city opens at", () => {
    expect(askersForWhatIf(57)).toBe(57);
    expect(askersForWhatIf(0)).toBe(CITY_OPENS_AT_ASKERS);
  });
});

describe("the words", () => {
  it("says how many answers a week, rounding only when it has to", () => {
    expect(answersAWeek(1)).toBe("1 answer a week");
    expect(answersAWeek(3)).toBe("3 answers a week");
    expect(answersAWeek(360 / 210)).toBe("about 1.7 answers a week");
    expect(answersAWeek(2.98)).toBe("about 3 answers a week");
  });

  it("says how often an introduction comes", () => {
    expect(introductionEvery(12.4)).toBe("about one introduction every 12 weeks");
    expect(introductionEvery(1.2)).toBe("about one introduction a week");
    expect(introductionEvery(0.3)).toBe("more than one introduction a week");
  });

  it("says a share of answerers in tenths, and never calls the whole of them nearly all", () => {
    expect(answerersInTen(0.53)).toBe("about 5 in 10 answerers");
    expect(answerersInTen(0.97)).toBe("nearly every answerer");
    expect(answerersInTen(1)).toBe("every answerer");
    expect(answerersInTen(0.02)).toBe("fewer than 1 in 10 answerers");
  });
});
