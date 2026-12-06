import type { Metadata } from "next";

import { Wordmark } from "@/components/shell/Wordmark";
import { ButtonLink } from "@/components/ui/Button";
import { PageTitle } from "@/components/ui/Paper";

export const metadata: Metadata = { title: "Not here" };

/**
 * Shown for an address that does not exist and for anything that is not the
 * visitor's to see: a profile, a question or a conversation. The two cases
 * get the same words on purpose. Saying "this exists, but not for you" would
 * tell a stranger that a person or a question is there.
 *
 * It replaces the frame of whichever part of the app it appears in, so it
 * brings a plain frame of its own, and it reads nothing.
 */
export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[42rem] flex-col px-4 pt-4 sm:px-6">
      <header className="mb-8">
        <Wordmark />
      </header>
      <main className="flex-1 pb-14">
        <PageTitle title="That page is not here, or is not yours to see">
          The address may be mistyped, or the page may belong to someone else or have ended. For everyone&apos;s
          privacy, this page does not say which.
        </PageTitle>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <ButtonLink href="/">Go to the front page</ButtonLink>
          <ButtonLink href="/home" variant="quiet">
            Your home screen, if you are signed in
          </ButtonLink>
        </div>
      </main>
    </div>
  );
}
