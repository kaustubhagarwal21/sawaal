import type { ReactNode } from "react";

import { buttonClass, type ButtonVariant } from "@/components/ui/Button";

/**
 * A step with consequences, behind one extra tap.
 *
 * The first tap opens what will happen and the real button in place, so a
 * stray tap on a phone does nothing, and the member reads before acting. It
 * needs no script, so it works before the page has finished loading.
 */
export function ConfirmFirst({
  label,
  variant = "line",
  children,
}: {
  /** What the first button says, for example "Withdraw". */
  label: string;
  variant?: ButtonVariant;
  /** What will happen, and the button that does it. */
  children: ReactNode;
}) {
  return (
    <details>
      <summary className={buttonClass(variant, false, "list-none [&::-webkit-details-marker]:hidden")}>{label}</summary>
      <div className="mt-3 space-y-3 border-l-2 border-rule py-1 pl-4">{children}</div>
    </details>
  );
}
