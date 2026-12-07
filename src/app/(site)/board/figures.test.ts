import { describe, expect, it } from "vitest";

import { PUBLIC_COUNT_STEP, PUBLIC_MONEY_STEP_INR } from "@/config/rules";

import {
  NOTHING_YET,
  count,
  hoursInWords,
  medianCount,
  percentInWords,
  perAnswerInWords,
  periodIsEmpty,
  plural,
  ratioInWords,
  roughInWords,
  roughRupeesInWords,
  rupeesInWords,
  sentenceStart,
} from "./figures";

describe("a figure that does not exist", () => {
  it("is said to be missing, never shown as zero or as a share of nothing", () => {
    expect(ratioInWords(null)).toBe(NOTHING_YET);
    expect(percentInWords(null)).toBe(NOTHING_YET);
    expect(hoursInWords(null)).toBe(NOTHING_YET);
    expect(perAnswerInWords(null)).toBe(NOTHING_YET);
  });
});

describe("the ratio", () => {
  it("is shown to one decimal place, as the server rounds it", () => {
    expect(ratioInWords(4.3)).toBe("4.3");
    expect(ratioInWords(4)).toBe("4");
  });
});

describe("a share", () => {
  it("is a whole percentage", () => {
    expect(percentInWords(0.714)).toBe("71%");
  });

  it("says none and all in words", () => {
    expect(percentInWords(0)).toBe("none");
    expect(percentInWords(1)).toBe("all");
  });

  it("never shows a little as nothing, or most as everything", () => {
    expect(percentInWords(0.004)).toBe("under 1%");
    expect(percentInWords(0.996)).toBe("over 99%");
  });
});

describe("the wait for a read", () => {
  it("is in hours for the first two days, then in days", () => {
    expect(hoursInWords(0.4)).toBe("under an hour");
    expect(hoursInWords(1.2)).toBe("1 hour");
    expect(hoursInWords(9.4)).toBe("9 hours");
    expect(hoursInWords(47.4)).toBe("47 hours");
    expect(hoursInWords(47.6)).toBe("2 days");
    expect(hoursInWords(80)).toBe("3 days");
  });
});

describe("introductions per answer", () => {
  it("says how many answers it took for one introduction", () => {
    expect(perAnswerInWords(1 / 9)).toBe("1 in 9");
  });

  it("says none when answers were written and none led anywhere", () => {
    expect(perAnswerInWords(0)).toBe("none");
  });
});

describe("a median count", () => {
  it("is said as a plain count when it is whole", () => {
    expect(medianCount(1, "answer")).toBe("1 answer");
    expect(medianCount(4, "answer")).toBe("4 answers");
    expect(medianCount(0, "introduction")).toBe("no introductions");
  });

  it("is said as the two counts it falls between, never as a fraction of a person's answer", () => {
    expect(medianCount(1.5, "answer")).toBe("1 or 2 answers");
    expect(medianCount(0.5, "introduction")).toBe("0 or 1 introductions");
  });
});

describe("counts and money", () => {
  it("use Indian grouping", () => {
    expect(count(120000)).toBe("1,20,000");
    expect(rupeesInWords(149)).toBe("Rs 149");
    expect(rupeesInWords(149000)).toBe("Rs 1,49,000");
  });

  it("agree in number with what they count", () => {
    expect(plural(1, "answer")).toBe("answer");
    expect(plural(2, "answer")).toBe("answers");
    expect(plural(0, "person", "people")).toBe("people");
  });
});

describe("an empty period", () => {
  it("is one in which nothing at all began", () => {
    expect(periodIsEmpty({ questions: 0, answers: 0, introductions: 0 })).toBe(true);
    expect(periodIsEmpty({ questions: 1, answers: 0, introductions: 0 })).toBe(false);
    expect(periodIsEmpty({ questions: 0, answers: 3, introductions: 0 })).toBe(false);
  });
});

describe("rough figures", () => {
  it("say a count as none, fewer than a step, or about the nearest step", () => {
    expect(roughInWords(0)).toBe("none");
    expect(roughInWords(0, "no")).toBe("no");
    expect(roughInWords(3)).toBe(`fewer than ${PUBLIC_COUNT_STEP}`);
    expect(roughInWords(243)).toBe("about 245");
    expect(roughInWords(1_20_003)).toBe("about 1,20,005");
  });

  it("say money as nothing, under a step, or about the nearest step, so one fee does not show", () => {
    expect(roughRupeesInWords(0)).toBe("nothing");
    expect(roughRupeesInWords(149)).toBe(`under ${rupeesInWords(PUBLIC_MONEY_STEP_INR)}`);
    expect(roughRupeesInWords(4470)).toBe("about Rs 4,500");
    expect(roughRupeesInWords(4470 + 149)).toBe("about Rs 4,500");
  });

  it("can begin a sentence", () => {
    expect(sentenceStart(roughInWords(243))).toBe("About 245");
    expect(sentenceStart(roughRupeesInWords(0))).toBe("Nothing");
  });
});
