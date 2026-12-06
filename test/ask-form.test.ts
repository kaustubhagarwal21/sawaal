import { describe, expect, it } from "vitest";

import { cardsInOrder, eligibleSentence, readFilters, readQuestionForm } from "@/app/(app)/ask/ask-form";
import { OWN_CHOICE, counterText, orList, plural } from "@/app/(app)/ask/writing";
import { FAIR_DRAW_HOURS, FAIR_DRAW_SIZE, MIN_AGE, QUESTION_MAX_CHARS, QUESTION_MIN_CHARS } from "@/config/rules";
import { QUESTION_CARDS, STARTER_CARD_IDS } from "@/content/question-cards";

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const each of Array.isArray(value) ? value : [value]) data.append(name, each);
  }
  return data;
}

describe("the order of the cards", () => {
  it("puts the starter cards first, in their own order, then the rest of the library", () => {
    const { starter, more } = cardsInOrder(QUESTION_CARDS, STARTER_CARD_IDS);
    expect(starter.map((card) => card.id)).toEqual([...STARTER_CARD_IDS]);
    expect(more).toHaveLength(QUESTION_CARDS.length - STARTER_CARD_IDS.length);
    expect(more.some((card) => STARTER_CARD_IDS.includes(card.id))).toBe(false);
  });

  it("leaves out a starter id that is not in the library", () => {
    const { starter } = cardsInOrder(QUESTION_CARDS, ["no-such-card", STARTER_CARD_IDS[0]]);
    expect(starter.map((card) => card.id)).toEqual([STARTER_CARD_IDS[0]]);
  });
});

describe("reading the ask form", () => {
  it("asks her to choose when no question was picked", () => {
    const read = readQuestionForm(form({ minAge: "24", maxAge: "31" }));
    expect(read).toEqual({ ok: false, message: "Choose one of the questions, or write your own." });
  });

  it("sends a card by its id and ignores any words typed in the box", () => {
    const read = readQuestionForm(form({ question: "last-sunday", questionText: "ignored", minAge: "24", maxAge: "31" }));
    expect(read.ok && read.input.cardId).toBe("last-sunday");
    expect(read.ok && read.input.text).toBeNull();
  });

  it("sends her own words when she chose to write her own", () => {
    const read = readQuestionForm(
      form({ question: OWN_CHOICE, questionText: "What did you cook last weekend?", minAge: "24", maxAge: "31" }),
    );
    expect(read.ok && read.input.cardId).toBeNull();
    expect(read.ok && read.input.text).toBe("What did you cook last weekend?");
  });

  it("reads the ages as numbers, and an empty age as not given rather than zero", () => {
    const read = readQuestionForm(form({ question: "last-sunday", minAge: "24", maxAge: "" }));
    expect(read.ok && read.input.minAge).toBe(24);
    expect(read.ok && Number.isNaN(read.input.maxAge)).toBe(true);
  });

  it("reads the ticked intents and conditions, and leaves unticked ones off", () => {
    const read = readQuestionForm(
      form({
        question: "last-sunday",
        minAge: "24",
        maxAge: "31",
        intents: ["long_term", "marriage_soon"],
        requireSharedLanguage: "on",
      }),
    );
    expect(read.ok && read.input.intents).toEqual(["long_term", "marriage_soon"]);
    expect(read.ok && read.input.requireSharedLanguage).toBe(true);
    expect(read.ok && read.input.requireSameHomeState).toBe(false);
    expect(read.ok && read.input.showLanguagesInStub).toBe(false);
  });
});

describe("the live choices sent while she edits", () => {
  const valid = {
    minAge: 24,
    maxAge: 31,
    intents: ["long_term"],
    requireSharedLanguage: false,
    requireSameHomeState: true,
  };

  it("accepts complete, sensible choices", () => {
    expect(readFilters(valid)).toEqual(valid);
  });

  it("ignores choices with a missing or broken age", () => {
    expect(readFilters({ ...valid, maxAge: null })).toBeNull();
    expect(readFilters({ ...valid, minAge: 24.5 })).toBeNull();
    expect(readFilters({ ...valid, minAge: MIN_AGE - 1 })).toBeNull();
  });

  it("ignores an oldest age below the youngest", () => {
    expect(readFilters({ ...valid, minAge: 30, maxAge: 29 })).toBeNull();
  });

  it("ignores an intent that is not one we know", () => {
    expect(readFilters({ ...valid, intents: ["anything"] })).toBeNull();
  });

  it("ignores something that is not choices at all", () => {
    expect(readFilters("24 to 31")).toBeNull();
    expect(readFilters(null)).toBeNull();
  });
});

describe("how many people fit, said coarsely", () => {
  it("says fewer than the fair draw for any number below it, including none", () => {
    expect(eligibleSentence(0)).toBe(eligibleSentence(FAIR_DRAW_SIZE - 1));
    expect(eligibleSentence(0)).toContain(`Fewer than ${FAIR_DRAW_SIZE} people`);
  });

  it("says at least the fair draw for any number from it upwards", () => {
    expect(eligibleSentence(FAIR_DRAW_SIZE)).toBe(eligibleSentence(FAIR_DRAW_SIZE * 10));
    expect(eligibleSentence(FAIR_DRAW_SIZE)).toContain(`At least ${FAIR_DRAW_SIZE} people`);
    expect(eligibleSentence(FAIR_DRAW_SIZE)).toContain(`first ${FAIR_DRAW_HOURS} hours`);
  });

  it("has only two possible sentences, so no exact number can be read from it", () => {
    const counts = [0, 1, FAIR_DRAW_SIZE - 1, FAIR_DRAW_SIZE, FAIR_DRAW_SIZE + 1, FAIR_DRAW_SIZE * 30];
    expect(new Set(counts.map(eligibleSentence)).size).toBe(2);
  });
});

describe("words for the writing boxes", () => {
  it("counts towards the limits with the minimum while short", () => {
    expect(counterText(5, { min: QUESTION_MIN_CHARS, max: QUESTION_MAX_CHARS })).toBe(
      `5 of ${QUESTION_MAX_CHARS} characters. At least ${QUESTION_MIN_CHARS} are needed.`,
    );
  });

  it("counts plainly once long enough", () => {
    expect(counterText(QUESTION_MIN_CHARS, { min: QUESTION_MIN_CHARS, max: QUESTION_MAX_CHARS })).toBe(
      `${QUESTION_MIN_CHARS} of ${QUESTION_MAX_CHARS} characters.`,
    );
    expect(counterText(0, { max: 140 })).toBe("0 of 140 characters.");
  });

  it("says how many characters are too many", () => {
    expect(counterText(142, { max: 140 })).toBe("142 of 140 characters: 2 characters too many.");
    expect(counterText(141, { max: 140 })).toBe("141 of 140 characters: 1 character too many.");
  });

  it("writes counts and lists in plain English", () => {
    expect(plural(1, "answer")).toBe("1 answer");
    expect(plural(3, "answer")).toBe("3 answers");
    expect(orList(["English"])).toBe("English");
    expect(orList(["English", "Hindi"])).toBe("English or Hindi");
    expect(orList(["English", "Hindi", "Kannada"])).toBe("English, Hindi or Kannada");
    expect(orList([])).toBe("");
  });
});
