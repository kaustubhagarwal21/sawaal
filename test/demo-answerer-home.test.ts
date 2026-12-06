import { describe, expect, it } from "vitest";

import { OPEN_QUESTIONS_SHOWN, splitOpenQuestions } from "@/app/(app)/answer/AnswererHome";
import { ANSWERS_PER_QUESTION } from "@/config/rules";
import { addHours } from "@/lib/time";
import type { OpenQuestion } from "@/server/eligibility";

/**
 * The answering half of the home screen lists only the first few open
 * questions; in the demo city about two dozen are open at once, which made a
 * very long page on a phone.
 */

const NOW = new Date("2026-12-07T13:30:00Z");

function open(id: string, answersSoFar: number, hoursAgo: number): OpenQuestion {
  return {
    questionId: id,
    text: `Question ${id}`,
    hint: null,
    stub: "A woman, 24-27, Bengaluru.",
    answersSoFar,
    placesLeft: ANSWERS_PER_QUESTION - answersSoFar,
    openedAt: addHours(NOW, -hoursAgo),
  };
}

describe("the open questions on the home screen", () => {
  it("lists first those with the fewest answers, the one closing soonest first on a tie, and folds the rest away", () => {
    const questions = [
      open("a", 3, 10),
      open("b", 1, 5),
      open("c", 1, 40),
      open("d", 0, 2),
      open("e", 5, 100),
      open("f", 2, 30),
      open("g", 0, 60),
      open("h", 6, 1),
      open("i", 2, 70),
      open("j", 4, 20),
    ];

    const { shown, folded } = splitOpenQuestions(questions);

    expect(shown).toHaveLength(OPEN_QUESTIONS_SHOWN);
    expect(shown.map((question) => question.questionId)).toEqual(["g", "d", "c", "b", "i", "f"]);
    expect(folded.map((question) => question.questionId)).toEqual(["a", "j", "e", "h"]);
  });

  it("folds nothing away when no more than that are open", () => {
    const questions = Array.from({ length: OPEN_QUESTIONS_SHOWN }, (_, index) => open(String(index), index, index));
    expect(splitOpenQuestions(questions)).toEqual({ shown: questions, folded: [] });
  });
});
