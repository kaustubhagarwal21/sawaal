import { describe, expect, it } from "vitest";

import { REACH_DEFAULTS } from "@/lib/reach";

import { asTyped, counted, grouped, readAll, readTyped, rupees, typedFrom, whatItTakes, type Field } from "./figures";

describe("reading what the founder typed", () => {
  it("reads a percentage as a share", () => {
    expect(readTyped({ kind: "share" }, "26.5")).toBe(0.265);
    expect(readTyped({ kind: "share" }, " 100 ")).toBe(1);
    expect(readTyped({ kind: "share" }, "0")).toBe(0);
  });

  it("refuses a percentage over a hundred, a negative number, and words", () => {
    expect(readTyped({ kind: "share" }, "101")).toBeNull();
    expect(readTyped({ kind: "count" }, "-3")).toBeNull();
    expect(readTyped({ kind: "rate" }, "a lot")).toBeNull();
    expect(readTyped({ kind: "rate" }, "")).toBeNull();
  });

  it("reads whole numbers with Indian commas, and refuses a fraction of a person or a rupee", () => {
    expect(readTyped({ kind: "count" }, "10,00,000")).toBe(1_000_000);
    expect(readTyped({ kind: "count" }, "12.5")).toBeNull();
    expect(readTyped({ kind: "rupees" }, "149.5")).toBeNull();
    expect(readTyped({ kind: "rate" }, "0.6")).toBe(0.6);
  });

  it("refuses a value outside the field's limits", () => {
    expect(readTyped({ kind: "count", min: 1, max: 36 }, "36")).toBe(36);
    expect(readTyped({ kind: "count", min: 1, max: 36 }, "37")).toBeNull();
    expect(readTyped({ kind: "count", min: 1, max: 36 }, "0")).toBeNull();
  });
});

describe("writing the starting values", () => {
  it("writes a share as the percentage a reader would type, without stray decimals", () => {
    expect(asTyped("share", 0.0196)).toBe("1.96");
    expect(asTyped("share", 0.265)).toBe("26.5");
    expect(asTyped("share", 0.7)).toBe("70");
    expect(asTyped("count", 1_000_000)).toBe("1000000");
  });

  it("reads back exactly what it wrote, for every starting value of the reach calculator", () => {
    const fields: Field<keyof typeof REACH_DEFAULTS.value>[] = Object.keys(REACH_DEFAULTS.value).map((key) => ({
      key: key as keyof typeof REACH_DEFAULTS.value,
      label: key,
      kind: key === "addresses" ? "count" : "share",
    }));
    const { values, unreadable } = readAll(fields, typedFrom(fields, REACH_DEFAULTS.value));
    expect(unreadable).toEqual([]);
    expect(values).toEqual(REACH_DEFAULTS.value);
  });

  it("says what a blank takes when it cannot be read", () => {
    expect(whatItTakes({ kind: "share" })).toBe("Please write a percentage from 0 to 100.");
    expect(whatItTakes({ kind: "count", min: 1, max: 36 })).toBe("Please write a whole number from 1 to 36.");
    expect(whatItTakes({ kind: "rate", max: 2 })).toBe("Please write a number no larger than 2.");
    expect(whatItTakes({ kind: "count" })).toBe("Please write a whole number.");
  });

  it("names the blanks it cannot read, and gives no values until every one can be", () => {
    const fields: Field<"a" | "b">[] = [
      { key: "a", label: "A", kind: "count" },
      { key: "b", label: "B", kind: "share" },
    ];
    expect(readAll(fields, { a: "3", b: "150" })).toEqual({ values: null, unreadable: ["b"] });
    expect(readAll(fields, { a: "3", b: "50" })).toEqual({ values: { a: 3, b: 0.5 }, unreadable: [] });
  });
});

describe("writing numbers for a reader", () => {
  it("groups the Indian way and counts in words", () => {
    expect(grouped(1_063.4)).toBe("1,063");
    expect(rupees(128_736)).toBe("Rs 1,28,736");
    expect(counted(1, "answer")).toBe("1 answer");
    expect(counted(3, "answer")).toBe("3 answers");
  });
});
