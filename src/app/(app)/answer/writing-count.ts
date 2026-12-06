import { tidy } from "@/lib/text-checks";

/**
 * The live count under a writing box, and the rule for the "pasted in" mark.
 *
 * Used inside the browser, so it may import only plain modules (never
 * anything from src/server). It counts the way the server will count when
 * the text is sent: spaces at either end dropped and runs of spaces counted
 * once. The number on screen and the server's verdict therefore never disagree.
 */

export type CountState = "empty" | "short" | "within" | "long";

export type WritingCount = { count: number; state: CountState; message: string };

function characters(count: number): string {
  return count === 1 ? "character" : "characters";
}

/** Leave `min` out when the only lower limit is "not empty". */
export function countWriting(text: string, max: number, min?: number): WritingCount {
  const count = tidy(text).length;
  if (count === 0) {
    const message = min === undefined ? `Up to ${max} characters.` : `Between ${min} and ${max} characters.`;
    return { count, state: "empty", message };
  }
  if (min !== undefined && count < min) {
    return { count, state: "short", message: `${count} ${characters(count)} so far. At least ${min} are needed.` };
  }
  if (count > max) {
    return { count, state: "long", message: `${count} characters, which is ${count - max} over the limit of ${max}.` };
  }
  return { count, state: "within", message: `${count} of ${max} characters.` };
}

/**
 * Pasted text keeps its mark until the box is emptied. Once nothing is left
 * in the box, nothing pasted is left either, so the mark goes with it.
 */
export function stillPasted(wasPasted: boolean, text: string): boolean {
  return wasPasted && text.length > 0;
}
