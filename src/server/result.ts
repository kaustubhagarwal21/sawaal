/**
 * How server functions report an expected failure.
 *
 * Things like "that question is already full" are part of normal use, so they
 * are returned as values the interface can show, not thrown as exceptions.
 * Exceptions are kept for genuine bugs.
 *
 *   const result = await submitAnswer(...);
 *   if (!result.ok) return showMessage(result.message);
 */
export type Failure<Code extends string = string> = {
  ok: false;
  /** A short machine-readable reason, for tests and for choosing what to show. */
  error: Code;
  /** A sentence that can be shown to the member as it is. */
  message: string;
};

export type Result<Value extends object = object, Code extends string = string> =
  | ({ ok: true } & Value)
  | Failure<Code>;

export function fail<Code extends string>(error: Code, message: string): Failure<Code> {
  return { ok: false, error, message };
}
