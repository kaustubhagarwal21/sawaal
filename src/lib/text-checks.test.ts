import { describe, expect, it } from "vitest";

import { QUESTION_CARDS, STARTER_CARD_IDS, findCard } from "@/content/question-cards";

import { checkAnswerText, checkQuestionText, findContactDetails, tidy } from "./text-checks";

describe("contact details", () => {
  it("spots phone numbers, payment ids, emails and links", () => {
    expect(findContactDetails("call me on 98765 43210")).toEqual(["phone"]);
    expect(findContactDetails("+91-9876543210 is my number")).toEqual(["phone"]);
    expect(findContactDetails("send it to rohit26@okaxis")).toEqual(["upi"]);
    expect(findContactDetails("write to rohit.das@example.com")).toEqual(["email"]);
    expect(findContactDetails("see https://example.com/me")).toEqual(["link"]);
    expect(findContactDetails("find me on insta.me")).toEqual(["link"]);
  });

  it("leaves ordinary sentences alone, including ones with numbers", () => {
    expect(findContactDetails("I saved 20000 rupees in 2024 by cooking at home.")).toEqual([]);
    expect(findContactDetails("We were 12 people in a 3 BHK in Marathahalli.")).toEqual([]);
  });
});

describe("questions and answers", () => {
  it("tidies spacing before counting length", () => {
    expect(tidy("  two   spaces\n and a line break ")).toBe("two spaces and a line break");
  });

  it("accepts a real answer and returns the tidied text", () => {
    const result = checkAnswerText("  My flatmate was ill, so I made khichdi for a week and learnt it properly.  ");
    expect(result).toEqual({ ok: true, text: "My flatmate was ill, so I made khichdi for a week and learnt it properly." });
  });

  it("refuses answers that are too short, too long or carry contact details", () => {
    expect(checkAnswerText("hey").ok).toBe(false);
    expect(checkAnswerText("x".repeat(401)).ok).toBe(false);
    expect(checkAnswerText("I would rather talk on WhatsApp, my number is 9876543210, message me there.").ok).toBe(false);
  });

  it("applies the same checks to a question in her own words", () => {
    expect(checkQuestionText("What did you last cook for someone else?").ok).toBe(true);
    expect(checkQuestionText("Too short?").ok).toBe(false);
  });
});

describe("the question library", () => {
  it("contains only questions that pass the same checks as a custom one", () => {
    for (const card of QUESTION_CARDS) {
      expect(checkQuestionText(card.text), card.id).toMatchObject({ ok: true });
    }
  });

  it("has unique ids, and the starter cards exist", () => {
    const ids = QUESTION_CARDS.map((card) => card.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of STARTER_CARD_IDS) expect(findCard(id)).toBeDefined();
    expect(findCard("no-such-card")).toBeUndefined();
  });
});
