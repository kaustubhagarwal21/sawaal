import { describe, expect, it } from "vitest";

import {
  askerIntroductionCounts,
  currentQuestionSummary,
  earlierQuestionLine,
  introductionsSentence,
  noticesSentence,
  seenByCount,
  seenByNoun,
  seenBySentence,
  splitQuestions,
} from "@/app/(app)/home/home-view";
import { ANSWERS_PER_QUESTION } from "@/config/rules";
import type { MyQuestion } from "@/server/questions";

/** Words for a person that the product never uses about the people in it. */
const PRONOUNS = /\b(he|she|him|her|his|hers)\b/i;

function aQuestion(overrides: Partial<MyQuestion> = {}): MyQuestion {
  return {
    questionId: "question-1",
    text: "What did your last Sunday look like?",
    status: "open",
    openedAt: new Date("2026-12-01T06:30:00Z"),
    acceptingAnswers: true,
    answersCount: 0,
    undecidedCount: 0,
    ...overrides,
  };
}

describe("Seen by", () => {
  it("is nobody for a new member", () => {
    expect(seenByCount([])).toBe(0);
  });

  it("counts a named person once, however many reasons they have", () => {
    const lines = [
      { viewerId: "member-1", viewerName: "Rohan" },
      { viewerId: "member-1", viewerName: "Rohan" },
      { viewerId: "member-2", viewerName: "Kabir" },
    ];
    expect(seenByCount(lines)).toBe(2);
  });

  it("counts each unnamed line on its own, so two questions are never shown to share one asker", () => {
    const lines = [
      { viewerId: "member-3", viewerName: null },
      { viewerId: "member-3", viewerName: null },
      { viewerId: null, viewerName: null },
    ];
    expect(seenByCount(lines)).toBe(3);
  });

  it("says person or people to match the number", () => {
    expect(seenByNoun(0)).toBe("people");
    expect(seenByNoun(1)).toBe("person");
    expect(seenByNoun(4)).toBe("people");
  });

  it("explains why nobody is listed, and what any number means, without he or she", () => {
    expect(seenBySentence(0)).toBe(
      "Nobody is listed here, so nobody can find you. Your profile opens only to someone you choose.",
    );
    expect(seenBySentence(2)).toContain("you can end it");
    expect(seenBySentence(0)).not.toMatch(PRONOUNS);
    expect(seenBySentence(2)).not.toMatch(PRONOUNS);
  });
});

describe("her questions on the home screen", () => {
  it("takes the newest question that still needs something as the current one", () => {
    const open = aQuestion({ questionId: "q3" });
    const older = aQuestion({ questionId: "q1", acceptingAnswers: false, status: "closed", answersCount: 5 });
    const { current, earlier } = splitQuestions([open, older]);
    expect(current?.questionId).toBe("q3");
    expect(earlier.map((question) => question.questionId)).toEqual(["q1"]);
  });

  it("keeps a closed question current while answers wait for her decision", () => {
    const waiting = aQuestion({ acceptingAnswers: false, status: "closed", answersCount: 4, undecidedCount: 1 });
    expect(splitQuestions([waiting]).current).toBe(waiting);
  });

  it("has no current question when every question is settled, or there are none", () => {
    const settled = aQuestion({ acceptingAnswers: false, status: "closed", answersCount: 3 });
    expect(splitQuestions([settled])).toEqual({ current: null, earlier: [settled] });
    expect(splitQuestions([])).toEqual({ current: null, earlier: [] });
  });

  it("says when no answers have come yet", () => {
    expect(currentQuestionSummary(aQuestion())).toEqual({
      counts: "No answers yet.",
      status: "Still taking answers.",
      action: "See your question",
    });
  });

  it("says how many answers have come and how many wait for her", () => {
    expect(currentQuestionSummary(aQuestion({ answersCount: 3, undecidedCount: 2 }))).toEqual({
      counts: `3 of ${ANSWERS_PER_QUESTION} answers so far. 2 waiting for your decision.`,
      status: "Still taking answers.",
      action: "Read the answers",
    });
  });

  it("says when every answer has been decided on", () => {
    const summary = currentQuestionSummary(aQuestion({ answersCount: 3, acceptingAnswers: false, status: "closed" }));
    expect(summary.counts).toMatch(/You have decided on every one\.$/);
    expect(summary.status).toBe("Closed to new answers.");
  });

  it("dates an earlier question and counts its answers", () => {
    expect(earlierQuestionLine(aQuestion({ answersCount: 1 }))).toBe("Asked on 1 Dec. 1 answer.");
    expect(earlierQuestionLine(aQuestion({ answersCount: 6 }))).toBe("Asked on 1 Dec. 6 answers.");
  });
});

describe("introductions on the home screen", () => {
  const asker = (status: "offered" | "open" | "declined", needsMyResponse = false) => ({
    myRole: "asker" as const,
    status,
    needsMyResponse,
  });

  it("counts only the introductions she made, by where they stand", () => {
    const counts = askerIntroductionCounts([
      asker("offered"),
      asker("open", true),
      asker("open"),
      asker("declined"),
      { myRole: "answerer", status: "offered", needsMyResponse: true },
    ]);
    expect(counts).toEqual({ waiting: 1, open: 2, yourTurn: 1 });
  });

  it("says nothing when nothing is waiting or open", () => {
    expect(introductionsSentence({ waiting: 0, open: 0, yourTurn: 0 })).toBeNull();
  });

  it("says what is waiting and what is open, in plain numbers", () => {
    expect(introductionsSentence({ waiting: 1, open: 0, yourTurn: 0 })).toBe(
      "1 introduction is waiting for a response.",
    );
    expect(introductionsSentence({ waiting: 0, open: 2, yourTurn: 1 })).toBe(
      "2 conversations are open, and 1 is waiting for your reply.",
    );
    expect(introductionsSentence({ waiting: 2, open: 1, yourTurn: 0 })).toBe(
      "2 introductions are waiting for a response. 1 conversation is open.",
    );
  });
});

describe("notices", () => {
  it("counts the new notices", () => {
    expect(noticesSentence(1)).toBe("You have 1 new notice.");
    expect(noticesSentence(3)).toBe("You have 3 new notices.");
  });
});
