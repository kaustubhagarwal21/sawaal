import { Suspense, type ReactNode } from "react";

import { AppNav } from "@/components/shell/AppNav";
import { DemoBar } from "@/components/shell/DemoBar";
import { Wordmark } from "@/components/shell/Wordmark";

/**
 * The frame around every signed-in screen: the name, the four places, and
 * (in demo mode) a strip saying who you are signed in as.
 *
 * Nothing here checks who is signed in. A layout does not run again when a
 * member moves between pages, so it is the wrong place for that; each page
 * checks for itself (see src/server/context.ts).
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[42rem] flex-col px-4 pb-24 pt-4 sm:px-6 sm:pb-12">
      <header className="mb-5 flex items-center justify-between gap-4">
        <Wordmark href="/home" />
        <Suspense fallback={null}>
          <AppNav />
        </Suspense>
      </header>
      <Suspense fallback={null}>
        <DemoBar />
      </Suspense>
      <main className="flex-1">{children}</main>
    </div>
  );
}
