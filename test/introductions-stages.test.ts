import { describe, expect, it } from "vitest";

import {
  conversationSummary,
  endedSentence,
  groupByStage,
  metSentence,
  nameFor,
  nameToStart,
  noIntroductionsYet,
  stageOf,
  type Side,
} from "@/app/(app)/introductions/stages";
import { INTRODUCTION_STATUSES } from "@/config/options";
import { MAX_INTRODUCTIONS_PER_QUESTION, RESPONSE_WINDOW_HOURS } from "@/config/rules";

const NOW = new Date("2026-11-20T12:00:00Z");
const HOUR = 3_600_000;

function after(ms: number): Date {
  return new Date(NOW.getTime() + ms);
}

/** The house rules for words on screen, checked on every sentence these functions make. */
function expectHouseStyle(text: string) {
  expect(text).not.toMatch(/[—!]/);
  expect(text).not.toMatch(/\b(she|he|her|him|his|hers)\b/i);
  expect(text).not.toMatch(/\b(kept|passed)\b/i);
}

describe("where an introduction sits on the list", () => {
  it("waits while the answerer is still inside the time to respond, up to the last moment", () => {
    expect(stageOf("offered", after(HOUR), NOW)).toBe("waiting");
    expect(stageOf("offered", NOW, NOW)).toBe("waiting");
  });

  it("shows an introduction as ended once the time to respond has run out, before the server settles it", () => {
    expect(stageOf("offered", after(-1), NOW)).toBe("ended");
  });

  it("keeps an open conversation open, however old the introduction", () => {
    expect(stageOf("open", after(-100 * HOUR), NOW)).toBe("open");
  });

  it("treats every other status as ended", () => {
    for (const status of ["declined", "lapsed", "withdrawn", "closed"] as const) {
      expect(stageOf(status, after(HOUR), NOW)).toBe("ended");
    }
  });

  it("groups items in their original order and always returns all three groups", () => {
    const items = [
      { id: "a", stage: "open" as const },
      { id: "b", stage: "waiting" as const },
      { id: "c", stage: "open" as const },
    ];
    const groups = groupByStage(items, (item) => item.stage);
    expect(groups.open.map((item) => item.id)).toEqual(["a", "c"]);
    expect(groups.waiting.map((item) => item.id)).toEqual(["b"]);
    expect(groups.ended).toEqual([]);
  });
});

describe("names", () => {
  it("uses the first name, or a neutral stand-in when there is none", () => {
    expect(nameFor("Rohit")).toBe("Rohit");
    expect(nameFor("  ")).toBe("the other person");
    expect(nameToStart("")).toBe("The other person");
    expect(nameToStart("Meera")).toBe("Meera");
  });
});

describe("how an introduction ended", () => {
  it("says the same thing about a closed conversation to both sides, so a block looks like any goodbye", () => {
    expect(endedSentence("closed", "asker", "Rohit")).toBe("The conversation has ended.");
    expect(endedSentence("closed", "answerer", "Meera")).toBe("The conversation has ended.");
  });

  it("tells each side what happened from where they stand", () => {
    expect(endedSentence("lapsed", "asker", "Rohit")).toBe(
      `Rohit did not respond within ${RESPONSE_WINDOW_HOURS} hours, so the introduction ended.`,
    );
    expect(endedSentence("lapsed", "answerer", "Meera")).toBe(
      `You did not respond within ${RESPONSE_WINDOW_HOURS} hours, so the introduction ended.`,
    );
    expect(endedSentence("declined", "asker", "Rohit")).toBe("Rohit did not take up the introduction.");
    expect(endedSentence("declined", "answerer", "Meera")).toBe("You stepped back.");
    expect(endedSentence("withdrawn", "asker", "Rohit")).toBe("You withdrew the introduction.");
    expect(endedSentence("withdrawn", "answerer", "Meera")).toBe(
      "Meera withdrew the introduction, as anyone here may at any time.",
    );
  });

  it("describes an introduction whose time ran out as lapsed, even before the server marks it", () => {
    expect(endedSentence("offered", "asker", "Rohit")).toBe(endedSentence("lapsed", "asker", "Rohit"));
  });

  it("writes every sentence in the house style", () => {
    for (const status of INTRODUCTION_STATUSES) {
      for (const side of ["asker", "answerer"] as Side[]) {
        expectHouseStyle(endedSentence(status, side, "Rohit"));
      }
    }
  });
});

describe("a conversation in one line", () => {
  it("says when nothing has been written", () => {
    expect(conversationSummary(0, null)).toBe("No messages yet.");
    expect(conversationSummary(3, null)).toBe("No messages yet.");
  });

  it("counts the messages and gives the time of the last", () => {
    expect(conversationSummary(1, NOW)).toBe("1 message, the last on Fri 20 Nov, 5:30 pm.");
    expect(conversationSummary(12, NOW)).toBe("12 messages, the last on Fri 20 Nov, 5:30 pm.");
  });
});

describe("saying they met", () => {
  it("reports what each of the two has said", () => {
    expect(metSentence(true, true, "Rohit")).toBe("You both said you met.");
    expect(metSentence(true, false, "Rohit")).toBe("You said you met.");
    expect(metSentence(false, true, "Rohit")).toBe("Rohit said you met.");
    expect(metSentence(false, false, "Rohit")).toBeNull();
  });
});

describe("an empty list of introductions", () => {
  it("explains the asker's side, with the limit from the rules", () => {
    const lines = noIntroductionsYet({ canAsk: true, canAnswer: false });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`up to ${MAX_INTRODUCTIONS_PER_QUESTION} for each question`);
  });

  it("explains the answerer's side, with the time to respond from the rules", () => {
    const lines = noIntroductionsYet({ canAsk: false, canAnswer: true });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`${RESPONSE_WINDOW_HOURS} hours to say yes or step back`);
  });

  it("explains both sides to someone who can do both, and says something to someone who can do neither", () => {
    expect(noIntroductionsYet({ canAsk: true, canAnswer: true })).toHaveLength(2);
    expect(noIntroductionsYet({ canAsk: false, canAnswer: false })).toHaveLength(1);
  });

  it("writes every line in the house style", () => {
    for (const roles of [
      { canAsk: true, canAnswer: true },
      { canAsk: false, canAnswer: false },
    ]) {
      for (const line of noIntroductionsYet(roles)) expectHouseStyle(line);
    }
  });
});
