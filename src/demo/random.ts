/**
 * A small random number generator that starts from a seed.
 *
 * The demo city is invented, but it must be the same invention every time:
 * a reviewer who resets the demo should meet the same people, and a test
 * should be able to say exactly who they are. Math.random cannot be seeded,
 * so everything the demo invents draws from this instead.
 *
 * The method is mulberry32, a well-known generator of about ten lines. It is
 * good enough to scatter names and ages; it is not for anything secret.
 */

export type Random = {
  /** A number from 0 up to, but never reaching, 1. */
  next(): number;
  /** A whole number from min to max, both included. */
  int(min: number, max: number): number;
  /** One item of the list, each equally likely. */
  pick<T>(list: readonly T[]): T;
  /** One value from a list of [value, weight] pairs; a weight of 2 is twice as likely as a weight of 1. */
  pickWeighted<T>(list: readonly (readonly [T, number])[]): T;
  /** True with probability p (0 is never, 1 is always). */
  chance(p: number): boolean;
  /** A copy of the list in a random order. The list passed in is left as it was. */
  shuffle<T>(list: readonly T[]): T[];
};

export function createRandom(seed: number): Random {
  // The generator works on whole numbers of 32 bits, so the seed is forced into that shape.
  let state = seed >>> 0;

  function next(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  }

  function int(min: number, max: number): number {
    return min + Math.floor(next() * (max - min + 1));
  }

  function pick<T>(list: readonly T[]): T {
    // An empty list here is a mistake in the demo's data, not something a visitor can cause.
    if (list.length === 0) throw new Error("Cannot pick from an empty list.");
    return list[int(0, list.length - 1)];
  }

  function pickWeighted<T>(list: readonly (readonly [T, number])[]): T {
    const total = list.reduce((sum, [, weight]) => sum + weight, 0);
    if (list.length === 0 || total <= 0) throw new Error("Cannot pick from a list with no weight.");
    let remaining = next() * total;
    for (const [value, weight] of list) {
      remaining -= weight;
      if (remaining < 0) return value;
    }
    // Only reachable through rounding in the subtraction above.
    return list[list.length - 1][0];
  }

  function chance(p: number): boolean {
    return next() < p;
  }

  function shuffle<T>(list: readonly T[]): T[] {
    const copy = [...list];
    // Fisher-Yates: walk back from the end, swapping each item with a random earlier one.
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = int(0, index);
      [copy[index], copy[other]] = [copy[other], copy[index]];
    }
    return copy;
  }

  return { next, int, pick, pickWeighted, chance, shuffle };
}
