import { PUBLIC_COUNT_STEP, PUBLIC_MONEY_STEP_INR } from "@/config/rules";

/**
 * Public figures made rough on purpose.
 *
 * An exact count that anyone can look at again and again tells them the
 * moment it moves by one: that someone joined or left, read an answer, or
 * paid for an introduction. Rounded, a single act rarely shows, and when a
 * figure does move nobody can say whose act moved it.
 */

/** none: nothing at all. few: at least one, fewer than one step. about: rounded to the nearest step. */
export type Rough = { kind: "none" } | { kind: "few"; below: number } | { kind: "about"; value: number };

function roughTo(value: number, step: number): Rough {
  if (value <= 0) return { kind: "none" };
  if (value < step) return { kind: "few", below: step };
  return { kind: "about", value: Math.round(value / step) * step };
}

/** A count of people or of things people did, as the Board shows it. */
export function roughCount(count: number): Rough {
  return roughTo(count, PUBLIC_COUNT_STEP);
}

/** An amount in rupees, as the Board shows it. */
export function roughRupees(amount: number): Rough {
  return roughTo(amount, PUBLIC_MONEY_STEP_INR);
}

/**
 * The number a rough count stands for, for working something out from it
 * (the Board's ratio), so that the result moves no more than the counts
 * shown. Below one step the count itself is used, so that a city that small
 * still has a ratio.
 */
export function roughValue(count: number): number {
  const rough = roughCount(count);
  return rough.kind === "about" ? rough.value : count;
}
