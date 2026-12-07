import { describe, expect, it } from "vitest";

import { luckLine, periodSummaries, tagLines } from "@/app/(app)/readout/readout-logic";
import { REPORT_PERIODS_DAYS } from "@/config/rules";
import { inTen, shareWithNone } from "@/lib/odds";
import { addDays } from "@/lib/time";
import type { MyAnswer } from "@/server/answers";
import type { MyPeriod } from "@/server/readout";

const NOW = new Date("2026-12-06T12:00:00Z");
const [SHORTER, LONGER] = REPORT_PERIODS_DAYS;

function period(introductions: number): MyPeriod {
  return { written: 0, read: 0, profilesOpened: 0, followupsReceived: 0, introductions, saidYes: 0 };
}

function written(daysAgo: number, state: MyAnswer["state"]): Pick<MyAnswer, "createdAt" | "state"> {
  return { createdAt: addDays(NOW, -daysAgo), state };
}

describe("what happened to his answers in each period", () => {
  const answers = [
    written(1, "waiting"),
    written(2, "read"),
    written(3, "introduced"),
    written(SHORTER + 1, "not_read_in_time"),
    written(SHORTER + 2, "read"),
    written(SHORTER + 3, "taken_back"),
    written(LONGER + 1, "read"),
  ];
  const summaries = periodSummaries({ mine: { week: period(1), month: period(2) } }, answers, NOW);

  it("gives one summary per reporting period, shortest first", () => {
    expect(summaries.map((summary) => summary.days)).toEqual([SHORTER, LONGER]);
  });

  it("counts an answer that led to an introduction as read", () => {
    expect(summaries[0]).toEqual({
      days: SHORTER,
      written: 3,
      read: 2,
      notReadInTime: 0,
      waiting: 1,
      takenBack: 0,
      introductions: 1,
    });
  });

  it("counts every answer written inside the longer period, and none from before it", () => {
    expect(summaries[1]).toEqual({
      days: LONGER,
      written: 6,
      read: 3,
      notReadInTime: 1,
      waiting: 1,
      takenBack: 1,
      introductions: 2,
    });
  });

  it("always splits what he wrote into read, not read in time, waiting and taken back", () => {
    for (const summary of summaries) {
      expect(summary.read + summary.notReadInTime + summary.waiting + summary.takenBack).toBe(summary.written);
    }
  });

  it("leaves out an answer written exactly a period ago, as the server does", () => {
    const [week] = periodSummaries({ mine: { week: period(0), month: period(0) } }, [written(SHORTER, "read")], NOW);
    expect(week.written).toBe(0);
  });
});

describe("the sentence about luck", () => {
  it("is left out when there is nothing to base it on", () => {
    expect(luckLine(null)).toBeNull();
  });

  it("says plainly when nobody in the city had an introduction", () => {
    const luck = { answers: 3, cityRate: 0, shareWithNone: 1, inTen: inTen(1) };
    expect(luckLine(luck)).toEqual({ kind: "none_in_city", days: LONGER });
  });

  it("gives the city's rate and how often chance alone leaves someone with none", () => {
    const share = shareWithNone(1 / 9, 4);
    const luck = { answers: 4, cityRate: 1 / 9, shareWithNone: share, inTen: inTen(share) };
    expect(luckLine(luck)).toEqual({
      kind: "chance",
      days: LONGER,
      rate: "1 in 9",
      share: "about 6 in 10",
      everyone: false,
      answers: 4,
    });
  });

  it("knows when the share is nearly everyone, so the page does not add a word", () => {
    const share = shareWithNone(1 / 200, 2);
    const luck = { answers: 2, cityRate: 1 / 200, shareWithNone: share, inTen: inTen(share) };
    expect(luckLine(luck)).toMatchObject({ share: "nearly everyone", everyone: true });
  });
});

describe("readers' tags", () => {
  it("stay withheld while the server withholds them", () => {
    expect(tagLines(null)).toBeNull();
  });

  it("are written in words, in the server's order", () => {
    expect(
      tagLines([
        { tag: "specific", count: 4 },
        { tag: "too_long", count: 1 },
      ]),
    ).toEqual([
      { tag: "specific", label: "Specific", count: 4 },
      { tag: "too_long", label: "Too long", count: 1 },
    ]);
  });
});
