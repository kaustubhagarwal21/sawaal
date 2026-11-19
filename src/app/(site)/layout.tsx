import Link from "next/link";
import type { ReactNode } from "react";

import { Wordmark } from "@/components/shell/Wordmark";
import { APP_NAME } from "@/config/brand";

/** The frame around the public pages: what the product is, its numbers, its reasoning and its rules. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[42rem] flex-col px-4 pt-4 sm:px-6">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <Wordmark />
        <nav aria-label="Site" className="flex items-center gap-5 text-[0.9375rem]">
          <Link href="/board" className="text-ink-soft hover:underline">
            The numbers
          </Link>
          <Link href="/why" className="text-ink-soft hover:underline">
            Why it works this way
          </Link>
          <Link href="/login" className="font-semibold underline decoration-1 underline-offset-[0.3em]">
            Sign in
          </Link>
        </nav>
      </header>

      <main className="flex-1 pb-14">{children}</main>

      <footer className="border-t border-rule py-6 text-[0.875rem] text-graphite">
        <p className="max-w-[36rem]">
          {APP_NAME} is a prototype built for an assignment. Every member you meet in it is an invented demo persona.
          Verification, payments and email are simulated, and each screen says so where it applies.
        </p>
        <nav aria-label="Rules and policies" className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
          <Link href="/legal/privacy" className="link">
            Privacy
          </Link>
          <Link href="/legal/terms" className="link">
            Terms
          </Link>
          <Link href="/legal/rules" className="link">
            Community rules
          </Link>
          <Link href="/legal/safety" className="link">
            Meeting safely
          </Link>
          <Link href="/legal/grievance" className="link">
            Complaints
          </Link>
          <Link href="/legal/elitmus-data" className="link">
            eLitmus data
          </Link>
        </nav>
      </footer>
    </div>
  );
}
