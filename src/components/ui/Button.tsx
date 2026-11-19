import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * ink    the main action on a screen
 * line   a second choice
 * mark   something a reader does to what she has read (red pen)
 * quiet  the least important action; looks like underlined writing
 */
export type ButtonVariant = "ink" | "line" | "mark" | "quiet";

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  ink: "btn btn-ink",
  line: "btn btn-line",
  mark: "btn btn-mark",
  quiet: "btn btn-quiet",
};

export function buttonClass(variant: ButtonVariant = "ink", small = false, extra = ""): string {
  return [VARIANT_CLASS[variant], small ? "btn-small" : "", extra].filter(Boolean).join(" ");
}

type ButtonProps = ComponentProps<"button"> & { variant?: ButtonVariant; small?: boolean };

export function Button({ variant = "ink", small = false, className = "", type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={buttonClass(variant, small, className)} {...rest} />;
}

type ButtonLinkProps = ComponentProps<typeof Link> & { variant?: ButtonVariant; small?: boolean };

/** A link that looks like a button, for actions that simply go somewhere. */
export function ButtonLink({ variant = "ink", small = false, className = "", ...rest }: ButtonLinkProps) {
  return <Link className={buttonClass(variant, small, className)} {...rest} />;
}
