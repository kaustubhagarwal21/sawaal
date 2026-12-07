import { describe, expect, it } from "vitest";

import { DECISIONS } from "@/config/options";
import { UNREAD_RETURN_DAYS } from "@/config/rules";

import { howAnswerReturned, slotCameBack, wasTakenBack } from "./answer-return";
import { addDays, addHours } from "./time";

const WRITTEN = new Date("2026-12-01T09:00:00Z");
const DAYS_UP = addDays(WRITTEN, UNREAD_RETURN_DAYS);

function answer(input: Partial<Parameters<typeof howAnswerReturned>[0]> = {}) {
  return { decision: null, slotReturnedAt: null, createdAt: WRITTEN, ...input };
}

describe("how an answer left her hands", () => {
  it("has not, while nothing has marked it", () => {
    expect(howAnswerReturned(answer())).toBeNull();
    for (const decision of DECISIONS) expect(howAnswerReturned(answer({ decision }))).toBeNull();
  });

  it("was not read in time when it is undecided and marked once its days were up, as the job marks it", () => {
    expect(howAnswerReturned(answer({ slotReturnedAt: DAYS_UP }))).toBe("not_read_in_time");
    expect(howAnswerReturned(answer({ slotReturnedAt: addHours(DAYS_UP, 30) }))).toBe("not_read_in_time");
  });

  it("was taken back when it was marked before its days were up", () => {
    expect(howAnswerReturned(answer({ slotReturnedAt: addHours(DAYS_UP, -1) }))).toBe("taken_back");
    expect(howAnswerReturned(answer({ slotReturnedAt: WRITTEN }))).toBe("taken_back");
  });

  it("was taken back whenever a decided answer carries the mark, because the job marks only undecided ones", () => {
    for (const decision of DECISIONS) {
      expect(howAnswerReturned(answer({ decision, slotReturnedAt: addHours(WRITTEN, 2) }))).toBe("taken_back");
      expect(howAnswerReturned(answer({ decision, slotReturnedAt: addDays(DAYS_UP, 3) }))).toBe("taken_back");
    }
  });

  it("gives the slot back only for an answer not read in time", () => {
    const cases = [
      answer(),
      answer({ slotReturnedAt: DAYS_UP }),
      answer({ slotReturnedAt: addHours(DAYS_UP, -1) }),
      answer({ decision: "keep", slotReturnedAt: DAYS_UP }),
    ];
    expect(cases.map(slotCameBack)).toEqual([false, true, false, false]);
    expect(cases.map(wasTakenBack)).toEqual([false, false, true, true]);
  });
});
