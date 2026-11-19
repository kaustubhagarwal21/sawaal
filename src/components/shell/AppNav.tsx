"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * The four places a member goes. On a phone this is a bar along the bottom,
 * within reach of a thumb; on a wider screen it sits in the header.
 * Words only: this is a product about words.
 */
const PLACES = [
  { href: "/home", label: "Home" },
  { href: "/introductions", label: "Introductions" },
  { href: "/seen-by", label: "Seen by" },
  { href: "/profile", label: "You" },
] as const;

export function AppNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-paper sm:static sm:border-0 sm:bg-transparent"
    >
      <ul className="mx-auto flex max-w-[42rem] items-stretch justify-around px-2 sm:justify-end sm:gap-6 sm:px-0">
        {PLACES.map((place) => {
          const here = pathname === place.href || pathname.startsWith(`${place.href}/`);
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
