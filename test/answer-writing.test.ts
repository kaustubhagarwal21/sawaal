import { describe, expect, it } from "vitest";

import { formatDay, formatDayAndTime } from "@/app/(app)/answer/format";
import { countWriting, stillPasted } from "@/app/(app)/answer/writing-count";
import { ANSWER_MAX_CHARS, ANSWER_MIN_CHARS } from "@/config/rules";
import { checkAnswerText } from "@/lib/text-checks";

function letters(length: number): string {
  return "a".repeat(length);
}

describe("the live count under the answer box", () => {
  it("counts the way the server does, ignoring spaces at the ends and runs of spaces", () => {
    expect(countWriting("  two    words  ", ANSWER_MAX_CHARS, ANSWER_MIN_CHARS).count).toBe("two words".length);
  });

  it("states both limits while the box is empty", () => {
    expect(countWriting("", ANSWER_MAX_CHARS, ANSWER_MIN_CHARS)).toEqual({
      count: 0,
      state: "empty",
      message: `Between ${ANSWER_MIN_CHARS} and ${ANSWER_MAX_CHARS} characters.`,
    });
  });

  it("says how far there is to go while the answer is too short", () => {
    expect(countWriting(letters(12), ANSWER_MAX_CHARS, ANSWER_MIN_CHARS)).toEqual({
      count: 12,
      state: "short",
      message: `12 characters so far. At least ${ANSWER_MIN_CHARS} are needed.`,
    });
    expect(countWriting("a", ANSWER_MAX_CHARS, ANSWER_MIN_CHARS).message).toBe(
      `1 character so far. At least ${ANSWER_MIN_CHARS} are needed.`,
    );
  });

  it("counts against the limit between the two limits, both included", () => {
    expect(countWriting(letters(ANSWER_MIN_CHARS), ANSWER_MAX_CHARS, ANSWER_MIN_CHARS).state).toBe("within");
    expect(countWriting(letters(ANSWER_MAX_CHARS), ANSWER_MAX_CHARS, ANSWER_MIN_CHARS)).toEqual({
      count: ANSWER_MAX_CHARS,
      state: "within",
      message: `${ANSWER_MAX_CHARS} of ${ANSWER_MAX_CHARS} characters.`,
    });
  });

  it("says by how much an answer is over the limit", () => {
    expect(countWriting(letters(ANSWER_MAX_CHARS + 3), ANSWER_MAX_CHARS, ANSWER_MIN_CHARS)).toEqual({
      count: ANSWER_MAX_CHARS + 3,
      state: "long",
      message: `${ANSWER_MAX_CHARS + 3} characters, which is 3 over the limit of ${ANSWER_MAX_CHARS}.`,
    });
  });

  it("agrees with the server at both limits", () => {
    for (const length of [ANSWER_MIN_CHARS - 1, ANSWER_MIN_CHARS, ANSWER_MAX_CHARS, ANSWER_MAX_CHARS + 1]) {
      const text = letters(length);
      const serverAccepts = checkAnswerText(text).ok;
      expect(countWriting(text, ANSWER_MAX_CHARS, ANSWER_MIN_CHARS).state === "within").toBe(serverAccepts);
    }
  });

  it("needs only some text when there is no lower limit, as for a reply", () => {
    expect(countWriting("", ANSWER_MAX_CHARS).message).toBe(`Up to ${ANSWER_MAX_CHARS} characters.`);
    expect(countWriting("Yes", ANSWER_MAX_CHARS).state).toBe("within");
  });
});

describe("the pasted-in mark", () => {
  it("stays while any text is left in the box", () => {
    expect(stillPasted(true, "edited after pasting")).toBe(true);
  });

  it("goes when the box is emptied, because nothing pasted is left", () => {
    expect(stillPasted(true, "")).toBe(false);
  });

  it("never appears by typing alone", () => {
    expect(stillPasted(false, "typed by hand")).toBe(false);
  });
});

describe("dates", () => {
  it("are written in Indian time, whatever time the server keeps", () => {
    const lateEvening = new Date("2026-12-08T20:00:00Z");
    expect(formatDay(lateEvening)).toBe("Wednesday 9 December");
    expect(formatDayAndTime(lateEvening)).toBe("Wednesday 9 December, 1:30 am");
  });

  it("write the time on the twelve-hour clock", () => {
    expect(formatDayAndTime(new Date("2026-12-06T06:30:00Z"))).toBe("Sunday 6 December, 12:00 pm");
  });
});
