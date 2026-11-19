import { describe, expect, it } from "vitest";

import { compatible, poolSide, rolesFor, seeks, type Person } from "./roles";

const womanSeekingMen: Person = { gender: "woman", seeking: "men" };
const manSeekingWomen: Person = { gender: "man", seeking: "women" };
const manSeekingMen: Person = { gender: "man", seeking: "men" };
const womanSeekingEveryone: Person = { gender: "woman", seeking: "everyone" };
const nonbinarySeekingEveryone: Person = { gender: "nonbinary", seeking: "everyone" };

describe("who can be introduced to whom", () => {
  it("needs each person to be looking for the other", () => {
    expect(compatible(womanSeekingMen, manSeekingWomen)).toBe(true);
    expect(compatible(womanSeekingMen, manSeekingMen)).toBe(false);
    expect(compatible(manSeekingMen, manSeekingMen)).toBe(true);
    expect(compatible(womanSeekingEveryone, manSeekingWomen)).toBe(true);
  });

  it("matches non-binary members only with people open to everyone", () => {
    expect(seeks(manSeekingWomen, nonbinarySeekingEveryone)).toBe(false);
    expect(compatible(womanSeekingEveryone, nonbinarySeekingEveryone)).toBe(true);
  });
});

describe("who asks and who answers", () => {
  it("makes the scarcer side ask and the other side answer", () => {
    const counts = { women: 60, men: 240 }; // four to one, as in the launch city
    expect(rolesFor(womanSeekingMen, { ownSide: counts.women, otherSide: counts.men })).toEqual({
      canAsk: true,
      canAnswer: false,
    });
    expect(rolesFor(manSeekingWomen, { ownSide: counts.men, otherSide: counts.women })).toEqual({
      canAsk: false,
      canAnswer: true,
    });
  });

  it("follows the numbers, not gender: with more women than men the roles swap", () => {
    expect(rolesFor(manSeekingWomen, { ownSide: 50, otherSide: 200 })).toEqual({ canAsk: true, canAnswer: false });
    expect(rolesFor(womanSeekingMen, { ownSide: 200, otherSide: 50 })).toEqual({ canAsk: false, canAnswer: true });
  });

  it("lets everyone do both when the pool is within 1.5 to 1", () => {
    expect(rolesFor(womanSeekingMen, { ownSide: 100, otherSide: 140 })).toEqual({ canAsk: true, canAnswer: true });
    expect(rolesFor(manSeekingWomen, { ownSide: 140, otherSide: 100 })).toEqual({ canAsk: true, canAnswer: true });
    // Exactly 1.5 to 1 counts as lopsided.
    expect(rolesFor(womanSeekingMen, { ownSide: 100, otherSide: 150 })).toEqual({ canAsk: true, canAnswer: false });
  });

  it("gives both roles to members outside the two-sided pool and in pools too small to judge", () => {
    expect(poolSide(manSeekingMen)).toBeNull();
    expect(rolesFor(manSeekingMen, { ownSide: 5, otherSide: 500 })).toEqual({ canAsk: true, canAnswer: true });
    expect(rolesFor(nonbinarySeekingEveryone, { ownSide: 1, otherSide: 1 })).toEqual({ canAsk: true, canAnswer: true });
    expect(rolesFor(womanSeekingMen, { ownSide: 1, otherSide: 6 })).toEqual({ canAsk: true, canAnswer: true });
  });
});
