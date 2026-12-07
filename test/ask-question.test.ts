import { describe, expect, it } from "vitest";

import { formatDay, formatDayAndTime } from "@/app/(app)/question/dates";
import {
  TAG_MARGIN_WORDS,
  answerNote,
  answerState,
  canAskFollowup,
  canIntroduce,
  filtersInWords,
  firstAnswerSentence,
  followupLine,
  followupStatus,
  followupStatusSentence,
  followupTextFrom,
  hoursToFirstAnswer,
  introductionLinkLabel,
  introductionRuleSentence,
  introductionSentence,
  introductionsLeft,
  isRead,
  justMarked,
  marginWord,
  questionSettled,
  questionStatusLine,
  toggledTags,
  undecidedCount,
} from "@/app/(app)/question/question-view";
import { OWN_CHOICE } from "@/app/(app)/ask/writing";
import { ANSWER_TAGS, INTRODUCTION_STATUSES } from "@/config/options";
import {
  ANSWERS_PER_QUESTION,
  FOLLOWUP_REPLY_HOURS,
  INTRODUCTION_FEE_INR,
  KEEP_DAYS,
  MAX_INTRODUCTIONS_PER_QUESTION,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
} from "@/config/rules";
import { FOLLOWUP_PRESETS } from "@/content/question-cards";
import { addDays, addHours } from "@/lib/time";
import type { AnswerForAsker } from "@/server/questions";

const NOW = new Date("2026-12-06T14:00:00Z");

/** Words for a person that the product never uses about the people in it. */
const PRONOUNS = /\b(he|she|him|her|his|hers)\b/i;

function anAnswer(overrides: Partial<AnswerForAsker> = {}): AnswerForAsker {
  return {
    answerId: "answer-1",
    answererId: "member-1",
    firstName: "Rohan",
    age: 29,
    verified: true,
    profileOpen: true,
    text: "I walked to the lake before the city woke up.",
    pasted: false,
    readAt: null,
    decision: null,
    decidedAt: null,
    timedOut: false,
    takenBack: false,
    tags: [],
    followup: null,
    introduction: null,
    ...overrides,
  };
}

describe("where an answer stands", () => {
  it("is undecided until she decides, or timed out if the time ran out first", () => {
    expect(answerState(anAnswer())).toBe("undecided");
    expect(answerState(anAnswer({ timedOut: true }))).toBe("timed_out");
  });

  it("follows her decision, which comes before timing out", () => {
    expect(answerState(anAnswer({ decision: "keep" }))).toBe("kept");
    expect(answerState(anAnswer({ decision: "pass" }))).toBe("passed");
    expect(answerState(anAnswer({ decision: "introduce" }))).toBe("introduced");
    expect(answerState(anAnswer({ decision: "keep", timedOut: true }))).toBe("kept");
  });

  it("is taken back once its writer took it back, kept, passed or undecided, but never once she introduced herself", () => {
    expect(answerState(anAnswer({ takenBack: true }))).toBe("taken_back");
    expect(answerState(anAnswer({ decision: "keep", takenBack: true }))).toBe("taken_back");
    expect(answerState(anAnswer({ decision: "pass", takenBack: true }))).toBe("taken_back");
    expect(answerState(anAnswer({ decision: "introduce", takenBack: true }))).toBe("introduced");
  });

  it("counts only the answers still waiting for her decision", () => {
    const answers = [
      anAnswer(),
      anAnswer({ decision: "keep" }),
      anAnswer({ timedOut: true }),
      anAnswer({ decision: "pass" }),
      anAnswer({ takenBack: true }),
      anAnswer(),
    ];
    expect(undecidedCount(answers)).toBe(2);
    expect(undecidedCount([])).toBe(0);
    expect(questionSettled({ acceptingAnswers: false, answers: [anAnswer({ takenBack: true })] })).toBe(true);
  });

  it("is read once it has been opened or decided on", () => {
    expect(isRead(anAnswer())).toBe(false);
    expect(isRead(anAnswer({ readAt: NOW }))).toBe(true);
    expect(isRead(anAnswer({ decision: "pass" }))).toBe(true);
  });
});

describe("her marks in the margin", () => {
  it("writes a word for each decision and nothing for an undecided or timed-out answer", () => {
    expect(marginWord("kept")).toBe("kept");
    expect(marginWord("passed")).toBe("passed");
    expect(marginWord("introduced")?.replaceAll("­", "")).toBe("introduced");
    expect(marginWord("undecided")).toBeNull();
    expect(marginWord("timed_out")).toBeNull();
  });

  it("has a margin word for every tag", () => {
    for (const tag of ANSWER_TAGS) expect(TAG_MARGIN_WORDS[tag].length).toBeGreaterThan(0);
    expect(TAG_MARGIN_WORDS.thoughtful.replaceAll("­", "")).toBe("thoughtful");
  });

  it("draws the tick only for a mark made in the last minute", () => {
    expect(justMarked(null, NOW)).toBe(false);
    expect(justMarked(new Date(NOW.getTime() - 5_000), NOW)).toBe(true);
    expect(justMarked(new Date(NOW.getTime() - 120_000), NOW)).toBe(false);
    expect(justMarked(new Date(NOW.getTime() + 5_000), NOW)).toBe(false);
  });
});

describe("what she may do with an answer", () => {
  it("offers an introduction on an undecided or kept answer while the writer can still be seen", () => {
    expect(canIntroduce(anAnswer(), 1)).toBe(true);
    expect(canIntroduce(anAnswer({ decision: "keep" }), 1)).toBe(true);
  });

  it("offers no introduction once the question has none left, the writer cannot be seen or the answer is settled", () => {
    expect(canIntroduce(anAnswer(), 0)).toBe(false);
    expect(canIntroduce(anAnswer({ profileOpen: false }), 1)).toBe(false);
    expect(canIntroduce(anAnswer({ decision: "pass" }), 1)).toBe(false);
    expect(canIntroduce(anAnswer({ decision: "introduce" }), 1)).toBe(false);
    expect(canIntroduce(anAnswer({ timedOut: true }), 1)).toBe(false);
  });

  it("offers nothing on an answer its writer took back, even while she can still see him another way", () => {
    expect(canIntroduce(anAnswer({ takenBack: true }), 1)).toBe(false);
    expect(canIntroduce(anAnswer({ decision: "keep", takenBack: true }), 1)).toBe(false);
    expect(canAskFollowup(anAnswer({ decision: "keep", takenBack: true }))).toBe(false);
  });

  it("allows one follow-up, only on a kept answer, while the keep lasts", () => {
    const followup = { text: "What happened next?", askedAt: NOW, reply: null, repliedAt: null };
    expect(canAskFollowup(anAnswer({ decision: "keep" }))).toBe(true);
    expect(canAskFollowup(anAnswer({ decision: "keep", followup }))).toBe(false);
    expect(canAskFollowup(anAnswer({ decision: "keep", profileOpen: false }))).toBe(false);
    expect(canAskFollowup(anAnswer())).toBe(false);
  });

  it("counts the introductions a question has left, never below none", () => {
    expect(introductionsLeft({ introductionsUsed: 1, introductionsAllowed: MAX_INTRODUCTIONS_PER_QUESTION })).toBe(
      MAX_INTRODUCTIONS_PER_QUESTION - 1,
    );
    expect(introductionsLeft({ introductionsUsed: 5, introductionsAllowed: 2 })).toBe(0);
  });
});

describe("the follow-up", () => {
  const asked = { text: "What happened next?", askedAt: NOW, reply: null, repliedAt: null };

  it("is waiting until the writer's time to reply runs out, then has expired", () => {
    const until = addHours(NOW, FOLLOWUP_REPLY_HOURS);
    expect(followupStatus(asked, addHours(NOW, 1))).toEqual({ kind: "waiting", until });
    expect(followupStatus(asked, addHours(NOW, FOLLOWUP_REPLY_HOURS + 1))).toEqual({ kind: "expired" });
  });

  it("is replied once a reply has come, whenever it came", () => {
    const replied = { ...asked, reply: "We stayed for the sunrise.", repliedAt: addHours(NOW, 2) };
    expect(followupStatus(replied, addHours(NOW, FOLLOWUP_REPLY_HOURS + 10))).toEqual({ kind: "replied" });
  });

  it("says when the reply is due, or that none came, and nothing once replied", () => {
    const until = addHours(NOW, FOLLOWUP_REPLY_HOURS);
    expect(followupStatusSentence({ kind: "waiting", until })).toContain(formatDayAndTime(until));
    expect(followupStatusSentence({ kind: "expired" })).toBe(`No reply came within ${FOLLOWUP_REPLY_HOURS} hours.`);
    expect(followupStatusSentence({ kind: "replied" })).toBeNull();
  });

  it("no longer says a reply may come once its writer took the answer back", () => {
    const soon = addHours(NOW, 1);
    expect(followupLine(asked, false, soon)).toBe(followupStatusSentence(followupStatus(asked, soon)));
    expect(followupLine(asked, true, soon)).toBe("No reply will come: its writer took the answer back.");
    // A reply sent before he took it back is still hers to read, with nothing said under it.
    const replied = { ...asked, reply: "We stayed for the sunrise.", repliedAt: addHours(NOW, 2) };
    expect(followupLine(replied, true, soon)).toBeNull();
  });

  it("takes a preset by its place in the list, or her own words", () => {
    expect(followupTextFrom("1", "", FOLLOWUP_PRESETS)).toEqual({ ok: true, text: FOLLOWUP_PRESETS[1] });
    expect(followupTextFrom(OWN_CHOICE, "Where was the lake?", FOLLOWUP_PRESETS)).toEqual({
      ok: true,
      text: "Where was the lake?",
    });
  });

  it("refuses a choice that is not one of the follow-ups", () => {
    const refused = { ok: false, message: "Choose one of the follow-ups, or write your own." };
    expect(followupTextFrom("", "", FOLLOWUP_PRESETS)).toEqual(refused);
    expect(followupTextFrom(String(FOLLOWUP_PRESETS.length), "", FOLLOWUP_PRESETS)).toEqual(refused);
    expect(followupTextFrom("-1", "", FOLLOWUP_PRESETS)).toEqual(refused);
    expect(followupTextFrom("1.5", "", FOLLOWUP_PRESETS)).toEqual(refused);
  });
});

describe("tags", () => {
  it("turns a tag on with one tap and off with the next", () => {
    expect(toggledTags(["funny"], "specific")).toEqual(["funny", "specific"]);
    expect(toggledTags(["funny", "specific"], "funny")).toEqual(["specific"]);
    expect(toggledTags([], "generic")).toEqual(["generic"]);
  });
});

describe("what she is told about an introduction", () => {
  it("names the writer when she may still see them, and describes them otherwise", () => {
    expect(introductionSentence("open", "Rohan")).toBe("Rohan said yes. Your conversation is open.");
    expect(introductionSentence("declined", null)).toMatch(/^The person who wrote this answer /);
  });

  it("has a sentence for every status, without he or she", () => {
    for (const status of INTRODUCTION_STATUSES) {
      const sentence = introductionSentence(status, null);
      expect(sentence.length).toBeGreaterThan(0);
      expect(sentence).not.toMatch(PRONOUNS);
    }
  });

  it("links to the conversation once it is open", () => {
    expect(introductionLinkLabel("open")).toBe("Open the conversation");
    expect(introductionLinkLabel("offered")).toBe("See the introduction");
  });
});

describe("the note under an answer", () => {
  it("says an answer that timed out can no longer be used", () => {
    expect(answerNote(anAnswer({ timedOut: true }), null)).toMatch(/^Not read in time/);
  });

  it("says its writer took an answer back, never that it was not read in time", () => {
    for (const decision of [null, "keep", "pass"] as const) {
      const note = answerNote(anAnswer({ decision, takenBack: true, profileOpen: false }), null);
      expect(note).toBe("Its writer took this answer back. You can still read it, but nothing more can be done with it.");
      expect(note).not.toMatch(PRONOUNS);
    }
  });

  it("says a passed answer's writer learns only that it was read", () => {
    expect(answerNote(anAnswer({ decision: "pass" }), null)).toBe("Passed. Its writer is told only that it was read.");
  });

  it("describes the introduction made through an answer", () => {
    const introduced = anAnswer({ decision: "introduce", introduction: { id: "intro-1", status: "offered" } });
    expect(answerNote(introduced, "Rohan")).toBe(introductionSentence("offered", "Rohan"));
  });

  it("says how long a keep lasts", () => {
    expect(answerNote(anAnswer({ decision: "keep" }), "Rohan")).toContain(`${KEEP_DAYS} days`);
  });

  it("says when an answer can no longer lead to an introduction", () => {
    expect(answerNote(anAnswer({ profileOpen: false }), null)).toBe(
      "This answer can no longer lead to an introduction.",
    );
  });

  it("says nothing about an undecided answer, whose buttons say enough", () => {
    expect(answerNote(anAnswer(), "Rohan")).toBeNull();
  });
});

describe("the line under the question", () => {
  const openedAt = new Date("2026-12-01T06:30:00Z");
  const lastDay = formatDay(addDays(openedAt, QUESTION_OPEN_DAYS));

  it("says how full it is and until when it takes answers", () => {
    const line = questionStatusLine(
      { openedAt, answersCount: 3, acceptingAnswers: true, status: "open" },
      addDays(openedAt, 1),
    );
    expect(line).toBe(`Asked on 1 Dec. 3 of ${ANSWERS_PER_QUESTION} answers. Taking answers until ${lastDay}.`);
  });

  it("says when it has all the answers it can take", () => {
    const line = questionStatusLine(
      { openedAt, answersCount: ANSWERS_PER_QUESTION, acceptingAnswers: false, status: "open" },
      addDays(openedAt, 1),
    );
    expect(line).toMatch(/It has all the answers it can take\.$/);
  });

  it("says it was closed when she closed it early", () => {
    const line = questionStatusLine(
      { openedAt, answersCount: 2, acceptingAnswers: false, status: "closed" },
      addDays(openedAt, 1),
    );
    expect(line).toMatch(/Closed to new answers\.$/);
  });

  it("is settled once nothing waits for her, and still waiting while open with no answers", () => {
    expect(questionSettled({ acceptingAnswers: true, answers: [anAnswer({ decision: "keep" })] })).toBe(true);
    expect(questionSettled({ acceptingAnswers: false, answers: [] })).toBe(true);
    expect(questionSettled({ acceptingAnswers: true, answers: [] })).toBe(false);
    expect(questionSettled({ acceptingAnswers: false, answers: [anAnswer(), anAnswer({ decision: "pass" })] })).toBe(
      false,
    );
    expect(questionSettled({ acceptingAnswers: false, answers: [anAnswer({ timedOut: true })] })).toBe(true);
  });

  it("says when it stopped once its days ran out", () => {
    const line = questionStatusLine(
      { openedAt, answersCount: 2, acceptingAnswers: false, status: "open" },
      addDays(openedAt, QUESTION_OPEN_DAYS + 1),
    );
    expect(line).toMatch(new RegExp(`It stopped taking answers on ${lastDay}\\.$`));
  });
});

describe("who may answer, in words", () => {
  it("lists the ages, the intents in their usual order and the conditions", () => {
    expect(
      filtersInWords({
        minAge: 24,
        maxAge: 31,
        intents: ["marriage_soon", "long_term"],
        requireSharedLanguage: true,
        requireSameHomeState: true,
      }),
    ).toBe(
      "Who may answer: aged 24 to 31; looking for a long-term relationship or marriage in the next couple of years; " +
        "speaks one of your languages; from your home state.",
    );
  });

  it("says only the ages when any intent will do and there are no conditions", () => {
    expect(
      filtersInWords({ minAge: 24, maxAge: 31, intents: [], requireSharedLanguage: false, requireSameHomeState: false }),
    ).toBe("Who may answer: aged 24 to 31.");
  });
});

describe("the introduction rule, said once", () => {
  it("gives the limit and what a yes costs the person who receives it", () => {
    const sentence = introductionRuleSentence(0, MAX_INTRODUCTIONS_PER_QUESTION);
    expect(sentence).toContain(`at most ${MAX_INTRODUCTIONS_PER_QUESTION} introductions.`);
    expect(sentence).toContain(`Rs ${INTRODUCTION_FEE_INR} only if they say yes`);
    expect(sentence).toContain(`within ${REFUND_IF_SILENT_DAYS} days`);
    expect(sentence).not.toContain("You have made");
    expect(sentence).not.toMatch(PRONOUNS);
  });

  it("says how many she has made so far", () => {
    expect(introductionRuleSentence(1, 2)).toContain("You have made 1.");
  });

  it("drops the fee once the limit is reached", () => {
    const sentence = introductionRuleSentence(2, 2);
    expect(sentence).toBe("One question can lead to at most 2 introductions, and this one has led to 2.");
  });
});

describe("when answers usually come", () => {
  it("takes the earliest answer to each question, from when it was asked", () => {
    const openedAt = new Date("2026-12-01T00:00:00Z");
    const rows = [
      { questionId: "q1", openedAt, answeredAt: addHours(openedAt, 10) },
      { questionId: "q1", openedAt, answeredAt: addHours(openedAt, 4) },
      { questionId: "q2", openedAt, answeredAt: addHours(openedAt, 30) },
    ];
    expect(hoursToFirstAnswer(rows).sort((a, b) => a - b)).toEqual([4, 30]);
    expect(hoursToFirstAnswer([])).toEqual([]);
  });

  it("never gives a negative wait", () => {
    const openedAt = new Date("2026-12-01T00:00:00Z");
    expect(hoursToFirstAnswer([{ questionId: "q1", openedAt, answeredAt: addHours(openedAt, -1) }])).toEqual([0]);
  });

  it("puts the typical wait in hours or days, and says nothing without history", () => {
    expect(firstAnswerSentence(null, "Bengaluru", 30)).toBeNull();
    expect(firstAnswerSentence(0.5, "Bengaluru", 30)).toBe(
      "In Bengaluru over the last 30 days, half of the questions that were answered had their first answer within an hour.",
    );
    expect(firstAnswerSentence(5.2, "Pune", 30)).toMatch(/within 6 hours\.$/);
    expect(firstAnswerSentence(36, "Pune", 30)).toMatch(/within 36 hours\.$/);
    expect(firstAnswerSentence(50, "Pune", 30)).toMatch(/within 3 days\.$/);
  });
});

describe("dates", () => {
  const spaced = (text: string) => text.replace(/\s/g, " ");

  it("are written in Indian time whatever the server's zone", () => {
    expect(formatDay(new Date("2026-12-06T14:00:00Z"))).toBe("6 Dec");
    expect(formatDay(new Date("2026-12-06T20:00:00Z"))).toBe("7 Dec");
  });

  it("carry the time of day when it matters", () => {
    expect(spaced(formatDayAndTime(new Date("2026-12-06T14:00:00Z")))).toBe("6 Dec, 7:30 pm");
  });
});
