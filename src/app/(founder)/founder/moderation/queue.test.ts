import { describe, expect, it } from "vitest";

import { GRIEVANCE_DAYS, TAKEDOWN_HOURS } from "@/config/rules";
import { addDays, addHours } from "@/lib/time";
import type { ReportLine } from "@/server/safety";

import { momentLabel, personOrGone, splitQueue } from "./queue";

const NOW = new Date("2026-12-07T09:10:00Z");

function report(id: string, input: Partial<ReportLine>): ReportLine {
  return {
    id,
    category: "harassment",
    categoryLabel: "Harassment or threats",
    details: "",
    status: "open",
    action: null,
    createdAt: NOW,
    dueBy: addDays(NOW, GRIEVANCE_DAYS),
    overdue: false,
    subjectId: null,
    subjectName: "Rohit",
    subjectHidden: false,
    reporterName: "Ananya",
    ...input,
  };
}

describe("the order of the queue", () => {
  it("puts waiting reports first, the one due soonest at the top, and decided ones after", () => {
    const old = report("old", { createdAt: addDays(NOW, -2), dueBy: addDays(NOW, GRIEVANCE_DAYS - 2) });
    const urgent = report("urgent", { category: "intimate_image", dueBy: addHours(NOW, TAKEDOWN_HOURS) });
    const fresh = report("fresh", {});
    const seen = report("seen", { status: "acknowledged", dueBy: addDays(NOW, 1) });
    const done = report("done", { status: "resolved", action: "warned" });

    // The server lists newest first.
    const { waiting, decided } = splitQueue([fresh, urgent, done, seen, old]);
    expect(waiting.map((one) => one.id)).toEqual(["urgent", "seen", "old", "fresh"]);
    expect(decided.map((one) => one.id)).toEqual(["done"]);
  });

  it("does not change the list it was given", () => {
    const list = [report("b", { dueBy: addDays(NOW, 2) }), report("a", { dueBy: addDays(NOW, 1) })];
    splitQueue(list);
    expect(list.map((one) => one.id)).toEqual(["b", "a"]);
  });
});

describe("the words of the queue", () => {
  it("writes a moment in India's time", () => {
    // 09:10 in Greenwich is 2:40 pm in India.
    expect(momentLabel(NOW)).toBe("Mon 7 Dec, 2:40 pm");
  });

  it("says plainly when a person's account has gone", () => {
    expect(personOrGone("Rohit")).toBe("Rohit");
    expect(personOrGone(null)).toBe("a member who has since deleted their account");
  });
});
