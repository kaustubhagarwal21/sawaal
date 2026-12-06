import type { ReactNode } from "react";

import { buttonClass, type ButtonVariant } from "@/components/ui/Button";

/**
 * A step that cannot be taken back, behind one extra tap.
 *
 * The first tap opens the explanation and the real button in place, so a
 * stray tap on a phone does nothing, and the member reads what will happen
 * before it does. It needs no script, so it works before the page has loaded.
 */
export function ConfirmInPlace({
  label,
  variant = "line",
  children,
}: {
  /** What the first button says, for example "Withdraw". */
  label: string;
  variant?: ButtonVariant;
  /** The explanation and the form with the real button. */
  children: ReactNode;
}) {
  return (
    <details className="text-[0.9375rem]">
      <summary className={buttonClass(variant, true, "list-none [&::-webkit-details-marker]:hidden")}>{label}</summary>
      <div className="mt-2 space-y-3 border-l-2 border-rule py-1 pl-4">{children}</div>
    </details>
  );
}
