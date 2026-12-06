"use client";

import type { FormEvent, ReactNode } from "react";

/**
 * Keeps what was typed into a form when the server sends it back.
 *
 * React empties a form's fields once its action has run, whatever the server
 * answered. When the answer is a refusal ("that email address already has an
 * account"), the member should not have to fill everything in again. So each
 * field, as it changes, takes what was typed as its default value, and the
 * emptying puts that back instead of a blank.
 *
 * Passwords are left out on purpose: after a refusal they are typed again.
 */
export function KeepEntries({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={className} onChange={keepAsDefault}>
      {children}
    </div>
  );
}

function keepAsDefault(event: FormEvent<HTMLDivElement>) {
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
