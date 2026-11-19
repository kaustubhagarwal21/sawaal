/**
 * What a form action sends back to its form: whether it worked and one
 * sentence to show. Null before the form has been sent.
 *
 * Most successful actions do not return at all: they move the member to the
 * next screen instead.
 */
export type FormState = { ok: boolean; message: string } | null;

export function problem(message: string): FormState {
  return { ok: false, message };
}

export function done(message: string): FormState {
  return { ok: true, message };
}
