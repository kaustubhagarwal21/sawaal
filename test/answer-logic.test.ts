import { describe, expect, it } from "vitest";

import {
  answerStatus,
  closesOn,
  followupOutcome,
  hoursLeft,
  introductionAwaitingMe,
  noun,
  oldestCountedAnswerStopsCounting,
  RECENT_DAYS,
  splitRecent,
  whyNoQuestions,
} from "@/app/(app)/answer/answer-logic";
import { FOLLOWUP_REPLY_HOURS, QUESTION_OPEN_DAYS, REPORT_PERIODS_DAYS, UNREAD_RETURN_DAYS, WEEK_DAYS } from "@/config/rules";
import { addDays, addHours } from "@/lib/time";
import type { MyAnswer } from "@/server/answers";

const NOW = new Date("2026-12-06T12:00:00Z");

function answer(input: Partial<MyAnswer> = {}): MyAnswer {
  return {
    answerId: "a",
    questionText: "Walk me through your last Sunday.",
    text: "I woke at nine, made poha for my flatmates and spent the afternoon fixing my cycle in Indiranagar.",
    createdAt: addDays(NOW, -1),
    state: "waiting",
    followup: null,
    introductionId: null,
    ...input,
  };
}

function followup(askedAt: Date, reply: string | null = null): NonNullable<MyAnswer["followup"]> {
  return {
    text: "What did you cook?",
    askedAt,
    reply,
    repliedAt: reply === null ? null : addHours(askedAt, 1),
    replyDueAt: addHours(askedAt, FOLLOWUP_REPLY_HOURS),
  };
}

describe("the one state an answer is shown in", () => {
  it("shows an unread answer as waiting, with the day it would be marked not read in time", () => {
    const written = addDays(NOW, -2);
    expect(answerStatus(answer({ createdAt: written }), NOW)).toEqual({
      kind: "waiting",
      notReadInTimeAt: addDays(written, UNREAD_RETURN_DAYS),
    });
  });

  it("leaves the day out once it has passed and the answer is still waiting to be marked", () => {
    const written = addDays(NOW, -UNREAD_RETURN_DAYS - 1);
    expect(answerStatus(answer({ createdAt: written }), NOW)).toEqual({ kind: "waiting", notReadInTimeAt: null });
  });

  it("shows a read answer only as read", () => {
    expect(answerStatus(answer({ state: "read" }), NOW)).toEqual({ kind: "read" });
  });

  it("shows an answer nobody read in time as not read in time", () => {
    expect(answerStatus(answer({ state: "not_read_in_time" }), NOW)).toEqual({ kind: "not_read_in_time" });
  });

  it("shows an answer he took back as taken back, with no box for a follow-up that no longer waits for him", () => {
    expect(answerStatus(answer({ state: "taken_back" }), NOW)).toEqual({ kind: "taken_back" });
    const asked = addHours(NOW, -10);
    expect(answerStatus(answer({ state: "taken_back", followup: followup(asked) }), NOW)).toEqual({ kind: "taken_back" });
  });

  it("shows a follow-up waiting for his reply instead of read, with the time it is due", () => {
    const asked = addHours(NOW, -10);
    const status = answerStatus(answer({ state: "read", followup: followup(asked) }), NOW);
    expect(status).toEqual({ kind: "followup_waiting", dueAt: addHours(asked, FOLLOWUP_REPLY_HOURS) });
  });

  it("still takes a reply at the very moment it is due, as the server does", () => {
    const asked = addHours(NOW, -FOLLOWUP_REPLY_HOURS);
    expect(answerStatus(answer({ state: "read", followup: followup(asked) }), NOW).kind).toBe("followup_waiting");
  });

  it("goes back to read once he has replied or the time to reply has passed", () => {
    const replied = answer({ state: "read", followup: followup(addHours(NOW, -10), "Rajma, badly.") });
    const missed = answer({ state: "read", followup: followup(addHours(NOW, -FOLLOWUP_REPLY_HOURS - 1)) });
    expect(answerStatus(replied, NOW)).toEqual({ kind: "read" });
    expect(answerStatus(missed, NOW)).toEqual({ kind: "read" });
  });

  it("shows an introduction ahead of everything else, even a follow-up still waiting", () => {
    const introduced = answer({ state: "introduced", introductionId: "i", followup: followup(addHours(NOW, -1)) });
    expect(answerStatus(introduced, NOW)).toEqual({ kind: "introduced" });
  });
});

describe("what became of a follow-up", () => {
  it("is replied once he has sent a reply, whenever that was", () => {
    expect(followupOutcome(followup(addHours(NOW, -FOLLOWUP_REPLY_HOURS - 5), "Rajma."), NOW)).toBe("replied");
  });

  it("is open up to and including the moment it is due, and ran out after that", () => {
    expect(followupOutcome(followup(addHours(NOW, -1)), NOW)).toBe("open");
    expect(followupOutcome(followup(addHours(NOW, -FOLLOWUP_REPLY_HOURS)), NOW)).toBe("open");
    expect(followupOutcome(followup(addHours(NOW, -FOLLOWUP_REPLY_HOURS - 1)), NOW)).toBe("ran_out");
  });
});

describe("time left to reply", () => {
  it("counts whole hours, rounding down", () => {
    expect(hoursLeft(addHours(NOW, 41.7), NOW)).toBe(41);
  });

  it("is zero in the last hour and never below zero", () => {
    expect(hoursLeft(addHours(NOW, 0.5), NOW)).toBe(0);
    expect(hoursLeft(addHours(NOW, -3), NOW)).toBe(0);
  });
});

describe("when a question closes", () => {
  it("closes the set number of days after it was asked", () => {
    const opened = addDays(NOW, -2);
    expect(closesOn(opened)).toEqual(addDays(opened, QUESTION_OPEN_DAYS));
  });
});

describe("why no question is listed", () => {
  const free = { lockedOutUntil: null, owesResponse: false, answersLeft: 1 };

  it("says he is locked out, and until when, before anything else", () => {
    const until = addDays(NOW, 3);
    expect(whyNoQuestions({ ...free, lockedOutUntil: until, owesResponse: true, answersLeft: 0 }, NOW)).toEqual({
      kind: "locked_out",
      until,
    });
  });

  it("ignores a lockout that has ended", () => {
    expect(whyNoQuestions({ ...free, lockedOutUntil: addDays(NOW, -1) }, NOW)).toEqual({ kind: "none_open" });
  });

  it("puts an introduction waiting for him ahead of his allowance", () => {
    expect(whyNoQuestions({ ...free, owesResponse: true, answersLeft: 0 }, NOW)).toEqual({ kind: "owes_response" });
  });

  it("says the allowance is used up when none is left", () => {
    expect(whyNoQuestions({ ...free, answersLeft: 0 }, NOW)).toEqual({ kind: "no_allowance" });
  });

  it("otherwise says that no question fits him right now", () => {
    expect(whyNoQuestions(free, NOW)).toEqual({ kind: "none_open" });
  });
});

describe("when this week's oldest answer stops counting", () => {
  it("is a week after the oldest answer that still counts", () => {
    const answers = [
      answer({ createdAt: addDays(NOW, -1) }),
      answer({ createdAt: addDays(NOW, -5), state: "read" }),
      answer({ createdAt: addDays(NOW, -3), state: "introduced" }),
    ];
    expect(oldestCountedAnswerStopsCounting(answers, NOW)).toEqual(addDays(NOW, -5 + WEEK_DAYS));
  });

  it("leaves out answers not read in time and answers older than a week", () => {
    const answers = [
      answer({ createdAt: addDays(NOW, -6), state: "not_read_in_time" }),
      answer({ createdAt: addDays(NOW, -WEEK_DAYS), state: "read" }),
      answer({ createdAt: addDays(NOW, -2), state: "read" }),
    ];
    expect(oldestCountedAnswerStopsCounting(answers, NOW)).toEqual(addDays(NOW, -2 + WEEK_DAYS));
  });

  it("is null when no answer counts", () => {
    expect(oldestCountedAnswerStopsCounting([answer({ createdAt: addDays(NOW, -WEEK_DAYS - 1) })], NOW)).toBeNull();
    expect(oldestCountedAnswerStopsCounting([], NOW)).toBeNull();
  });

  it("keeps counting an answer he took back, as the server does", () => {
    const answers = [answer({ createdAt: addDays(NOW, -4), state: "taken_back" }), answer({ createdAt: addDays(NOW, -1) })];
    expect(oldestCountedAnswerStopsCounting(answers, NOW)).toEqual(addDays(NOW, -4 + WEEK_DAYS));
  });
});

describe("the answers home lists", () => {
  it("covers the Readout's longest period", () => {
    expect(RECENT_DAYS).toBe(Math.max(...REPORT_PERIODS_DAYS));
  });

  it("keeps the recent ones in their order and counts the older ones", () => {
    const newest = answer({ answerId: "new", createdAt: addDays(NOW, -1) });
    const edge = answer({ answerId: "edge", createdAt: addDays(NOW, -RECENT_DAYS + 0.5) });
    const old = answer({ answerId: "old", createdAt: addDays(NOW, -RECENT_DAYS) });
    const { recent, olderCount } = splitRecent([newest, edge, old], NOW);
    expect(recent.map((item) => item.answerId)).toEqual(["new", "edge"]);
    expect(olderCount).toBe(1);
  });
});

describe("the introduction waiting for his yes or his step back", () => {
  const base = { myRole: "answerer" as const, status: "offered" as const, needsMyResponse: true };

  it("finds the one due soonest", () => {
    const later = { ...base, respondBy: addHours(NOW, 60) };
    const sooner = { ...base, respondBy: addHours(NOW, 5) };
    expect(introductionAwaitingMe([later, sooner])).toBe(sooner);
  });

  it("ignores introductions he made as an asker, open conversations and ones no longer waiting", () => {
    const introductions = [
      { ...base, myRole: "asker" as const, respondBy: null },
      { ...base, status: "open" as const, respondBy: null },
      { ...base, needsMyResponse: false, respondBy: addHours(NOW, -1) },
    ];
    expect(introductionAwaitingMe(introductions)).toBeNull();
  });
});

describe("words after numbers", () => {
  it("uses the singular for exactly one and the plural otherwise", () => {
    expect(noun(1, "answer")).toBe("answer");
    expect(noun(0, "answer")).toBe("answers");
    expect(noun(3, "has", "have")).toBe("have");
  });
});
