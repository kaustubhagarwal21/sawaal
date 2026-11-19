import { describe, expect, it } from "vitest";

import { ALLOWANCE_DEFAULT, ALLOWANCE_MAX, ALLOWANCE_MIN } from "@/config/rules";

import { cityCapacity, placesFree, weeklyAllowance } from "./allowance";
import { fairDraw, readingOrder, stableHash } from "./fair-draw";
import { inTen, oneIn, shareWithNone } from "./odds";

describe("the fair draw", () => {
  const candidates = [
    { id: "a", recentReads: 3 },
    { id: "b", recentReads: 0 },
    { id: "c", recentReads: 1 },
    { id: "d", recentReads: 0 },
    { id: "e", recentReads: 5 },
  ];

  it("offers a question first to those who have been read least", () => {
    const drawn = fairDraw(candidates, "question-1", 3);
    expect(drawn).toHaveLength(3);
    expect(new Set(drawn.slice(0, 2))).toEqual(new Set(["b", "d"]));
    expect(drawn[2]).toBe("c");
  });

  it("gives the same result every time for one question", () => {
    expect(fairDraw(candidates, "question-1", 5)).toEqual(fairDraw(candidates, "question-1", 5));
  });

  it("breaks ties differently from question to question, so nobody is always first", () => {
    const tied = Array.from({ length: 12 }, (_, index) => ({ id: `member-${index}`, recentReads: 0 }));
    const firstPicks = new Set(
      Array.from({ length: 30 }, (_, index) => fairDraw(tied, `question-${index}`, 1)[0]),
    );
    expect(firstPicks.size).toBeGreaterThan(4);
  });

  it("returns everyone when there are fewer candidates than places", () => {
    expect(fairDraw(candidates, "q", 16)).toHaveLength(5);
  });
});

describe("the order in which answers are read", () => {
  const answers = ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"].map((id) => ({ id }));

  it("is stable for one question and keeps every answer", () => {
    const order = readingOrder(answers, "question-1");
    expect(order).toEqual(readingOrder(answers, "question-1"));
    expect(order.map((answer) => answer.id).sort()).toEqual(answers.map((answer) => answer.id));
  });

  it("differs between questions, so the first to answer is not always read first", () => {
    const orders = new Set(
      Array.from({ length: 20 }, (_, index) =>
        readingOrder(answers, `question-${index}`)
          .map((answer) => answer.id)
          .join(","),
      ),
    );
    expect(orders.size).toBeGreaterThan(10);
  });

  it("hashes text to the same number every time", () => {
    expect(stableHash("sawaal")).toBe(stableHash("sawaal"));
    expect(stableHash("a")).not.toBe(stableHash("b"));
  });
});

describe("the weekly allowance", () => {
  it("comes from the questions actually asked: eight answers of room each", () => {
    expect(cityCapacity(30)).toBe(240);
  });

  it("is the same for everyone and never below the minimum or above the maximum", () => {
    expect(weeklyAllowance(240, 240)).toBe(1);
    expect(weeklyAllowance(360, 240)).toBe(2); // rounded up so questions can fill
    expect(weeklyAllowance(2400, 240)).toBe(ALLOWANCE_MAX);
    expect(weeklyAllowance(0, 240)).toBe(ALLOWANCE_MIN);
  });

  it("uses the default before a city has any answerers", () => {
    expect(weeklyAllowance(0, 0)).toBe(ALLOWANCE_DEFAULT);
  });

  it("admits new answerers only while everyone already in still gets a turn", () => {
    expect(placesFree(240, 200)).toBe(40);
    expect(placesFree(240, 240)).toBe(0);
    expect(placesFree(240, 258)).toBe(0);
  });
});

describe("telling bad luck from a bad sign", () => {
  it("works out how many people would have no introduction after a few answers", () => {
    expect(shareWithNone(1 / 9, 4)).toBeCloseTo(0.624, 2);
    expect(shareWithNone(0, 10)).toBe(1);
    expect(shareWithNone(1, 1)).toBe(0);
  });

  it("says it in whole numbers", () => {
    expect(inTen(0.624)).toBe("about 6 in 10");
    expect(inTen(0.02)).toBe("fewer than 1 in 10");
    expect(inTen(0.97)).toBe("nearly everyone");
    expect(oneIn(1 / 9)).toBe("1 in 9");
    expect(oneIn(0)).toBeNull();
  });
});
