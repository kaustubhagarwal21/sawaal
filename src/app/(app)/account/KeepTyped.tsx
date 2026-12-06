"use client";

import type { FormEvent, ReactNode } from "react";

/**
 * Keeps what was typed into a form when the server sends it back.
 *
 * React empties a form's fields once its action has run, whatever the server
 * answered. When the answer is a refusal ("each line can be at most so many
 * characters"), the member should not lose what they wrote. So each field, as
 * it changes, takes what was typed as its starting value, and the emptying
 * puts that back instead of the old one.
 */
export function KeepTyped({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={className} onChange={keepAsStartingValue}>
      {children}
    </div>
  );
}

function keepAsStartingValue(event: FormEvent<HTMLDivElement>) {
  const field = event.target;
  if (field instanceof HTMLInputElement) {
    if (field.type === "checkbox" || field.type === "radio") field.defaultChecked = field.checked;
    else if (field.type !== "password") field.defaultValue = field.value;
  } else if (field instanceof HTMLTextAreaElement) {
    field.defaultValue = field.value;
  } else if (field instanceof HTMLSelectElement) {
    for (const option of field.options) option.defaultSelected = option.selected;
  }
}
