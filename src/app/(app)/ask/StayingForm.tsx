"use client";

import { startTransition, useActionState, type FormEvent, type ReactNode } from "react";

import { buttonClass, type ButtonVariant } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Marks";
import type { FormState } from "@/lib/form-state";

/**
 * A form that posts to a server action, shows the sentence that comes back
 * beside its button, and keeps every choice she made when that sentence is a
 * problem to fix.
 *
 * Why not the shared ActionForm: a form given an action directly is reset by
 * React when the action finishes, even when it returns a problem. Ticked
 * boxes and the chosen radio button then jump back to how the page started,
 * and she would have to choose everything again. Sending the form from a
 * submit handler instead leaves the fields alone.
 *
 * The form needs JavaScript to send; every screen behind sign-in does anyway.
 */
export function StayingForm({
  action,
  children,
  submitLabel,
  pendingLabel,
  variant = "ink",
  small = false,
  className = "",
}: {
  action: (previous: FormState, formData: FormData) => Promise<FormState>;
  children: ReactNode;
  submitLabel: string;
  /** What the button says while the form is being sent, for example "Posting". */
  pendingLabel: string;
  variant?: ButtonVariant;
  small?: boolean;
  className?: string;
}) {
  const [state, dispatch, pending] = useActionState(action, null);

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => dispatch(formData));
  }

  return (
    <form onSubmit={send} className={className}>
      {children}
      <div className="mt-4">
        <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass(variant, small)}>
          {pending ? pendingLabel : submitLabel}
        </button>
      </div>
      {state ? (
        <div className="mt-3">
          <Notice problem={!state.ok}>{state.message}</Notice>
        </div>
      ) : null}
    </form>
  );
}
