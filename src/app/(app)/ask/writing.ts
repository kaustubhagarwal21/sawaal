/**
 * Small pieces of wording shared by the asking screens. Nothing here reads
 * the database or the clock, so it can run in the browser as well.
 */

/** The value of the "in my own words" choice, beside the ready-made ones. No card or preset uses it. */
export const OWN_CHOICE = "own";

/** "1 answer", "3 answers". */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** "a or b", "a, b or c": for choices of which any one will do. */
export function orList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

/**
 * The line under a box she is writing in. The length passed in is the one
 * the server will measure (spaces tidied), so the count never disagrees with
 * the sentence that comes back.
 */
export function counterText(length: number, limits: { min?: number; max: number }): string {
  const { min, max } = limits;
  if (length > max) return `${length} of ${max} characters: ${plural(length - max, "character")} too many.`;
  if (min !== undefined && length < min) return `${length} of ${max} characters. At least ${min} are needed.`;
  return `${length} of ${max} characters.`;
}
