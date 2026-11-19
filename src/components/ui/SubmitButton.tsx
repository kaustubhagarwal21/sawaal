"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

import { buttonClass, type ButtonVariant } from "./Button";

/**
 * The button that sends a form. While the form is being sent it is disabled
 * and says what is happening, so nothing can be sent twice by an impatient tap.
 */
export function SubmitButton({
  children,
  pendingLabel,
  variant = "ink",
  small = false,
  className = "",
  name,
  value,
  disabled = false,
}: {
  children: ReactNode;
  /** What the button says while the form is being sent, for example "Posting". */
  pendingLabel?: string;
  variant?: ButtonVariant;
  small?: boolean;
  className?: string;
  /** Set when one form has several buttons and the server needs to know which was pressed. */
  name?: string;
  value?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending || disabled}
      aria-busy={pending}
      className={buttonClass(variant, small, className)}
    >
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
