import { Suspense, type ReactNode } from "react";

import { DemoBar } from "@/components/shell/DemoBar";
import { Wordmark } from "@/components/shell/Wordmark";

import { FounderNav } from "./FounderNav";

/**
 * The frame around the founder's pages: the name, the founder's three
 * places, and (in demo mode) the strip saying who is signed in.
 *
 * Like the members' frame, it checks nobody. A layout does not run again
 * when someone moves between pages, so each page checks for itself that the
 * reader is the founder (see founderContext in src/server/context.ts).
 */
export default function FounderLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[42rem] flex-col px-4 pb-24 pt-4 sm:px-6 sm:pb-12">
      <header className="mb-5 flex items-center justify-between gap-4">
        <Wordmark href="/founder" />
        <Suspense fallback={null}>
          <FounderNav />
        </Suspense>
      </header>
      <Suspense fallback={null}>
        <DemoBar />
      </Suspense>
      <main className="flex-1">{children}</main>
    </div>
  );
}
