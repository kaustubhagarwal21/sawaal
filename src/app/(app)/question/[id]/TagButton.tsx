"use client";

import { useFormStatus } from "react-dom";

import { buttonClass } from "@/components/ui/Button";

/**
 * One tag she can put on an answer, as a button that is either pressed or
 * not. A pressed tag is her mark, so it is drawn in her red pen, with a tick
 * so that the difference does not rest on colour alone.
 */
export function TagButton({ tag, label, pressed }: { tag: string; label: string; pressed: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name="tag"
      value={tag}
      aria-pressed={pressed}
      disabled={pending}
      className={pressed ? buttonClass("mark", true, "bg-mark-wash") : buttonClass("line", true, "border-rule text-ink-soft")}
    >
      {pressed ? (
        <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
          <path
            d="M3.5 10.5 8 15 16.5 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
      {label}
    </button>
  );
}
