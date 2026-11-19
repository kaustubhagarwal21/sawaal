import Link from "next/link";

import { APP_NAME } from "@/config/brand";

/**
 * The product's name, set in the same serif as the questions, with the one
 * red mark the brand allows itself: a reader's tick.
 */
export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-baseline gap-1.5 font-serif text-[1.5rem] leading-none text-ink no-underline">
      <span>{APP_NAME}</span>
      <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" className="text-mark">
        <path d="M3.5 10.5 8 15 16.5 4.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Link>
  );
}
