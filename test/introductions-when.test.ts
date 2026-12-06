import { describe, expect, it } from "vitest";

import { counted, dayLabel, momentLabel, timeLabel, timeLeftWords } from "@/app/(app)/introductions/when";

// 12:00 in London is 17:30 in India.
const NOW = new Date("2026-11-20T12:00:00Z");

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function after(ms: number): Date {
  return new Date(NOW.getTime() + ms);
}

describe("dates and times on the introduction screens", () => {
  it("writes the day and time in India's time zone, whatever the server's zone", () => {
    expect(dayLabel(NOW)).toBe("Fri 20 Nov");
    expect(timeLabel(NOW)).toBe("5:30 pm");
    expect(momentLabel(NOW)).toBe("Fri 20 Nov, 5:30 pm");
  });

  it("moves to the next day at midnight in India, not at midnight in London", () => {
    const beforeMidnight = new Date("2026-12-07T18:29:00Z");
    const atMidnight = new Date("2026-12-07T18:30:00Z");
    expect(momentLabel(beforeMidnight)).toBe("Mon 7 Dec, 11:59 pm");
    expect(momentLabel(atMidnight)).toBe("Tue 8 Dec, 12:00 am");
  });

  it("keeps two digits for the minutes", () => {
    expect(timeLabel(new Date("2026-12-08T03:35:00Z"))).toBe("9:05 am");
  });
});

describe("counted", () => {
  it("uses the plural except for one", () => {
    expect(counted(0, "message")).toBe("0 messages");
    expect(counted(1, "message")).toBe("1 message");
    expect(counted(12, "message")).toBe("12 messages");
  });
});

describe("time left to respond", () => {
  it("gives days and hours while more than a day is left", () => {
    expect(timeLeftWords(after(2 * DAY + 5 * HOUR + 30 * MINUTE), NOW)).toBe("2 days and 5 hours");
    expect(timeLeftWords(after(DAY + HOUR), NOW)).toBe("1 day and 1 hour");
    expect(timeLeftWords(after(3 * DAY + 20 * MINUTE), NOW)).toBe("3 days");
  });

  it("gives hours, then minutes, as the time runs down", () => {
    expect(timeLeftWords(after(HOUR), NOW)).toBe("1 hour");
    expect(timeLeftWords(after(5 * HOUR + 59 * MINUTE), NOW)).toBe("5 hours");
    expect(timeLeftWords(after(40 * MINUTE + 30_000), NOW)).toBe("40 minutes");
    expect(timeLeftWords(after(30_000), NOW)).toBe("less than a minute");
  });

  it("rounds down, so nobody is told they have longer than they have", () => {
    expect(timeLeftWords(after(DAY - 1), NOW)).toBe("23 hours");
    expect(timeLeftWords(after(2 * MINUTE - 1), NOW)).toBe("1 minute");
  });

  it("has nothing to say once the moment has passed", () => {
    expect(timeLeftWords(NOW, NOW)).toBeNull();
    expect(timeLeftWords(after(-HOUR), NOW)).toBeNull();
  });
});
