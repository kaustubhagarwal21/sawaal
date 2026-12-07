import { describe, expect, it } from "vitest";

import { afterChange, seenByLine, whySeenByNobody, type SeenByInput } from "@/app/(app)/seen-by/lines";

const NOW = new Date("2026-11-20T12:00:00Z");
// Whatever end date the server works out; the line only writes it.
const UNTIL = new Date("2026-12-04T12:00:00Z");
const QUESTION = "Walk me through your last Sunday.";
const ANSWER_ID = "6f1c2a9e-4b7d-4c1a-9e2f-3d5b8a7c6e10";
const INTRODUCTION_ID = "0b9d8c7e-6f5a-4e3d-8c2b-1a0f9e8d7c6b";
const ASKER_ID = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";

function entry(input: Partial<SeenByInput> = {}): SeenByInput {
  return {
    key: "answer-1",
    viewerName: null,
    reason: "i_answered",
    access: "full",
    since: NOW,
    until: UNTIL,
    questionText: QUESTION,
    answerId: ANSWER_ID,
    introductionId: null,
    lastOpenedAt: null,
    ...input,
  };
}

function expectHouseStyle(text: string | null) {
  if (text === null) return;
  expect(text).not.toMatch(/[—!]/);
  expect(text).not.toMatch(/\b(she|he|her|him|his|hers)\b/i);
  expect(text).not.toMatch(/\b(kept|passed)\b/i);
}

describe("a person who asked a question I answered and has not introduced themselves", () => {
  it("is described by the question alone, with the date their view ends", () => {
    const line = seenByLine(entry());
    expect(line.name).toBeNull();
    expect(line.who).toBe(`The person who asked “${QUESTION}” can see your profile until Fri 4 Dec.`);
    expect(line.sees).toBe("They see your whole profile, because you answered their question. You see nothing of theirs.");
    expect(line.since).toBe("Since you answered on Fri 20 Nov.");
  });

  it("carries nothing that could identify them, even if the server sent an id by mistake", () => {
    const careless = { ...entry(), viewerId: ASKER_ID };
    const line = seenByLine(careless);
    const everything = JSON.stringify(line);
    expect(everything).not.toContain(ASKER_ID);
    expect(line.actions).toEqual([{ kind: "stop_showing", answerId: ANSWER_ID }]);
  });

  it("says nothing about opening the profile, even if the server sent a time", () => {
    for (const lastOpenedAt of [null, NOW]) {
      const line = seenByLine(entry({ lastOpenedAt }));
      expect(line.hasOpened).toBe(false);
      expect(line.opened).toBeNull();
      for (const text of [line.who, line.sees, line.since]) expect(text).not.toMatch(/opened/i);
    }
  });

  it("says for now when the server gives no end date", () => {
    expect(seenByLine(entry({ until: null })).who).toBe(`The person who asked “${QUESTION}” can see your profile for now.`);
  });

  it("never says what the asker decided about the answer, and keeps the house style", () => {
    const line = seenByLine(entry({ lastOpenedAt: NOW }));
    for (const text of [line.who, line.sees, line.since, line.opened]) expectHouseStyle(text);
  });
});

describe("a person who introduced themselves to me", () => {
  it("is named, and the line leads to the introduction", () => {
    const line = seenByLine(entry({ viewerName: "Meera", introductionId: INTRODUCTION_ID, until: null }));
    expect(line.name).toBe("Meera");
    expect(line.who).toBe(`Meera, who asked “${QUESTION}”, introduced themselves to you.`);
    expect(line.opened).toBe("Meera has not opened it.");
    expect(line.actions).toEqual([{ kind: "go", introductionId: INTRODUCTION_ID }]);
  });
});

describe("a person I introduced myself to", () => {
  const mine = { reason: "i_introduced_myself" as const, viewerName: "Rohit", introductionId: INTRODUCTION_ID, until: null };

  it("sees a little until they say yes, and the introduction can be withdrawn", () => {
    const line = seenByLine(entry({ ...mine, access: "intro" }));
    // The question's own full stop ends the sentence: never a second one after the quote.
    expect(line.who).toBe(`You introduced yourself to Rohit, who answered “${QUESTION}”`);
    expect(line.sees).toContain("sees a little of your profile until they say yes");
    expect(line.since).toBe("Since Fri 20 Nov.");
    expect(line.actions).toEqual([
      { kind: "withdraw", introductionId: INTRODUCTION_ID },
      { kind: "go", introductionId: INTRODUCTION_ID },
    ]);
  });

  it("closes the sentence itself when a question written in someone's own words has no full stop", () => {
    const line = seenByLine(entry({ ...mine, access: "intro", questionText: "Tell me about a place you love" }));
    expect(line.who).toBe("You introduced yourself to Rohit, who answered “Tell me about a place you love”.");
  });

  it("sees everything after a yes, and the introduction can still be withdrawn, or the conversation closed", () => {
    const line = seenByLine(entry({ ...mine, access: "full", lastOpenedAt: NOW }));
    expect(line.sees).toBe("Rohit said yes and can see your whole profile.");
    expect(line.opened).toBe("Rohit opened it on Fri 20 Nov.");
    expect(line.actions).toEqual([
      { kind: "withdraw", introductionId: INTRODUCTION_ID },
      { kind: "close", introductionId: INTRODUCTION_ID },
      { kind: "go", introductionId: INTRODUCTION_ID },
    ]);
  });

  it("writes every line in the house style", () => {
    for (const access of ["intro", "full"] as const) {
      const line = seenByLine(entry({ ...mine, access }));
      for (const text of [line.who, line.sees, line.since, line.opened]) expectHouseStyle(text);
    }
  });
});

describe("when a named person last opened my profile", () => {
  // Two opens on the same day in India: 9:32 am and 9:02 pm.
  const MORNING = new Date("2026-11-20T04:02:00Z");
  const EVENING = new Date("2026-11-20T15:32:00Z");

  it("is given as the day, never the minute, so it cannot be lined up with the moment a question's answer was read", () => {
    const lines = [
      { reason: "i_answered" as const, viewerName: "Meera", introductionId: INTRODUCTION_ID, until: null },
      { reason: "i_introduced_myself" as const, viewerName: "Rohit", introductionId: INTRODUCTION_ID, until: null },
    ];
    for (const named of lines) {
      const opened = (at: Date) => seenByLine(entry({ ...named, lastOpenedAt: at })).opened;
      expect(opened(MORNING)).toBe(`${named.viewerName} opened it on Fri 20 Nov.`);
      expect(opened(EVENING)).toBe(opened(MORNING));
      expect(opened(EVENING)).not.toMatch(/\d{1,2}:\d{2}/);
    }
  });
});

describe("Seen by 0 people", () => {
  it("says that nobody can find the member, then how a profile comes to be seen", () => {
    const lines = whySeenByNobody({ canAsk: true, canAnswer: true });
    expect(lines[0]).toBe("Nobody is listed here, and nobody can search for you or browse to you.");
    expect(lines[1]).toContain("when you answer someone's question");
    expect(lines[1]).toContain("when you introduce yourself to someone who answered your question");
    expect(lines[lines.length - 1]).toBe("Whoever can see it appears here, with the reason, and you can end it.");
  });

  it("mentions only what this member can do", () => {
    const asker = whySeenByNobody({ canAsk: true, canAnswer: false }).join(" ");
    expect(asker).toContain("when you introduce yourself");
    expect(asker).not.toContain("when you answer");

    const answerer = whySeenByNobody({ canAsk: false, canAnswer: true }).join(" ");
    expect(answerer).toContain("when you answer");
    expect(answerer).not.toContain("when you introduce yourself");

    expect(whySeenByNobody({ canAsk: false, canAnswer: false })).toHaveLength(2);
  });

  it("writes every line in the house style", () => {
    for (const line of whySeenByNobody({ canAsk: true, canAnswer: true })) expectHouseStyle(line);
  });
});

describe("after a change on the page", () => {
  it("says what changed, and nothing for anything it does not know", () => {
    expect(afterChange("withdrawn")).toBe("You withdrew the introduction. They can no longer see your profile.");
    expect(afterChange("closed")).toBe("The conversation is closed. They can no longer see your profile.");
    // Stopping took his answer back: it speaks of that answer only, so it is true whoever asked.
    expect(afterChange("stopped")).toBe(
      "Done. Your answer no longer shows your profile to the person who asked, and they can no longer introduce themselves to you through it.",
    );
    // Nothing on this page blocks anyone, so it never says that it did.
    expect(afterChange("blocked")).toBeNull();
    expect(afterChange("something else")).toBeNull();
    expect(afterChange(undefined)).toBeNull();
  });
});
