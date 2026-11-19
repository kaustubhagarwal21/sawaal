"use client";

import { useActionState, type ReactNode } from "react";

import type { FormState } from "@/lib/form-state";

import { Notice } from "./Marks";

/**
 * A form that posts to a server action and shows the sentence it sends back.
 *
 * Put the fields and a <SubmitButton> inside. The action receives the
 * previous state and the form's data, and returns a FormState (or moves the
 * member to another screen).
 */
export function ActionForm({
  action,
  children,
  className = "",
}: {
  action: (previous: FormState, formData: FormData) => Promise<FormState>;
  children: ReactNode;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form action={formAction} className={className}>
      {state ? (
        <div className="mb-4">
          <Notice problem={!state.ok}>{state.message}</Notice>
        </div>
      ) : null}
      {children}
    </form>
  );
}
