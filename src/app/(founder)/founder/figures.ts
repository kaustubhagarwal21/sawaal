/**
 * Reading and writing the numbers in the founder's two calculators.
 *
 * Plain functions with no React in them, so that the calculators themselves
 * stay small and this part can be tested.
 */

/** How a calculator's blank is filled in: whole people, a percentage, a rate such as 0.6, or rupees. */
export type FieldKind = "count" | "share" | "rate" | "rupees";

export type Field<Key extends string> = {
  key: Key;
  label: string;
  kind: FieldKind;
  /** The smallest and largest values that make sense, where there are such limits. */
  min?: number;
  max?: number;
};

const INDIAN_DIGITS = new Intl.NumberFormat("en-IN");

/** "10,00,000": numbers grouped the Indian way. */
export function grouped(amount: number): string {
  return INDIAN_DIGITS.format(Math.round(amount));
}

export function rupees(amount: number): string {
  return `Rs ${grouped(amount)}`;
}

/** A value as it is first written into its blank. A share is shown as a percentage, so 0.265 reads "26.5". */
export function asTyped(kind: FieldKind, value: number): string {
  if (kind === "share") return String(Math.round(value * 100_000) / 1000);
  return String(value);
}

/**
 * What the reader typed, as the number the calculation takes, or null when it
 * cannot be one. Shares are typed as percentages from 0 to 100. Counts and
 * rupees are whole numbers, and may be typed with commas ("10,00,000").
 */
export function readTyped(field: Pick<Field<string>, "kind" | "min" | "max">, typed: string): number | null {
  const cleaned = typed.trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (field.kind === "share") return value <= 100 ? value / 100 : null;
  if ((field.kind === "count" || field.kind === "rupees") && !Number.isInteger(value)) return null;
  if (field.min !== undefined && value < field.min) return null;
  if (field.max !== undefined && value > field.max) return null;
  return value;
}

/** What to say under a blank that cannot be read: what it takes. */
export function whatItTakes(field: Pick<Field<string>, "kind" | "min" | "max">): string {
  if (field.kind === "share") return "Please write a percentage from 0 to 100.";
  if (field.kind === "rupees") return "Please write a whole number of rupees.";
  const what = field.kind === "count" ? "a whole number" : "a number";
  if (field.min !== undefined && field.max !== undefined) return `Please write ${what} from ${field.min} to ${field.max}.`;
  if (field.max !== undefined) return `Please write ${what} no larger than ${field.max}.`;
  return `Please write ${what}.`;
}

/** Every blank as first shown: the starting values, written the way a reader types them. */
export function typedFrom<Key extends string>(
  fields: readonly Field<Key>[],
  values: Record<Key, number>,
): Record<Key, string> {
  const typed = {} as Record<Key, string>;
  for (const field of fields) typed[field.key] = asTyped(field.kind, values[field.key]);
  return typed;
}

/**
 * Reads every blank. The values come back only when all of them can be read;
 * otherwise the blanks that cannot are named, so the form can say which.
 */
export function readAll<Key extends string>(
  fields: readonly Field<Key>[],
  typed: Record<Key, string>,
): { values: Record<Key, number> | null; unreadable: Key[] } {
  const values = {} as Record<Key, number>;
  const unreadable: Key[] = [];
  for (const field of fields) {
    const value = readTyped(field, typed[field.key]);
    if (value === null) unreadable.push(field.key);
    else values[field.key] = value;
  }
  return { values: unreadable.length === 0 ? values : null, unreadable };
}

/** "1 answer", "3 answers". */
export function counted(amount: number, singular: string, plural = `${singular}s`): string {
  return `${grouped(amount)} ${amount === 1 ? singular : plural}`;
}
