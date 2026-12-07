import { describe, expect, it } from "vitest";

import { PUBLIC_COUNT_STEP, PUBLIC_MONEY_STEP_INR } from "@/config/rules";

import { roughCount, roughRupees, roughValue } from "./rough";
import { startOfDayInIndia } from "./time";

describe("a rough count", () => {
  it("is nothing for nothing, fewer than a step for a few, and the nearest step above that", () => {
    expect(roughCount(0)).toEqual({ kind: "none" });
    expect(roughCount(1)).toEqual({ kind: "few", below: PUBLIC_COUNT_STEP });
    expect(roughCount(PUBLIC_COUNT_STEP - 1)).toEqual({ kind: "few", below: PUBLIC_COUNT_STEP });
    expect(roughCount(PUBLIC_COUNT_STEP)).toEqual({ kind: "about", value: PUBLIC_COUNT_STEP });
    expect(roughCount(58)).toEqual({ kind: "about", value: 60 });
    expect(roughCount(62)).toEqual({ kind: "about", value: 60 });
  });

  it("does not move when one person joins or leaves, most of the time", () => {
    const moved = Array.from({ length: 100 }, (_, index) => index + 10).filter(
      (count) => roughValue(count) !== roughValue(count + 1),
    );
    expect(moved.length).toBe(100 / PUBLIC_COUNT_STEP);
  });

  it("stands for its rounded value in sums, and for itself below one step", () => {
    expect(roughValue(243)).toBe(245);
    expect(roughValue(3)).toBe(3);
    expect(roughValue(0)).toBe(0);
  });
});

describe("a rough amount of money", () => {
  it("hides a single fee", () => {
    expect(roughRupees(0)).toEqual({ kind: "none" });
    expect(roughRupees(149)).toEqual({ kind: "few", below: PUBLIC_MONEY_STEP_INR });
    expect(roughRupees(4470)).toEqual({ kind: "about", value: 4500 });
    expect(roughRupees(4470 + 149)).toEqual({ kind: "about", value: 4500 });
  });
});

describe("the start of a day in India", () => {
  it("is midnight in India, five and a half hours before midnight in UTC", () => {
    // 17:30 in India on 20 November.
    expect(startOfDayInIndia(new Date("2026-11-20T12:00:00Z"))).toEqual(new Date("2026-11-19T18:30:00Z"));
    // 00:30 in India on 21 November.
    expect(startOfDayInIndia(new Date("2026-11-20T19:00:00Z"))).toEqual(new Date("2026-11-20T18:30:00Z"));
    // Exactly midnight belongs to the day it begins.
    expect(startOfDayInIndia(new Date("2026-11-20T18:30:00Z"))).toEqual(new Date("2026-11-20T18:30:00Z"));
  });
});
