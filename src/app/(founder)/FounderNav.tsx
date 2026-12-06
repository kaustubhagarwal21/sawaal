"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * The founder's three places: the Books, the moderation queue and the
 * consent log. Like the members' bar, it sits along the bottom of a phone
 * and in the header on a wider screen.
 */
const PLACES = [
  { href: "/founder", label: "Books" },
  { href: "/founder/moderation", label: "Moderation" },
  { href: "/founder/consents", label: "Consents" },
] as const;

export function FounderNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Founder"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-paper sm:static sm:border-0 sm:bg-transparent"
    >
      <ul className="mx-auto flex max-w-[42rem] items-stretch justify-around px-2 sm:justify-end sm:gap-6 sm:px-0">
        {PLACES.map((place) => {
          // Exact match: every place here is one page, and the Books' address is the start of the other two.
          const here = pathname === place.href;
          return (
            <li key={place.href}>
              <Link
                href={place.href}
                aria-current={here ? "page" : undefined}
                className={[
                  "flex min-h-12 items-center px-2 text-[0.9375rem] no-underline sm:min-h-0 sm:px-0 sm:py-1",
                  here ? "font-semibold underline decoration-2 underline-offset-[0.35em]" : "text-ink-soft hover:underline",
                ].join(" ")}
              >
                {place.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
