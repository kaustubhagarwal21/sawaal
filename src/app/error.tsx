"use client";

import { useEffect } from "react";

import { Wordmark } from "@/components/shell/Wordmark";
import { Button, ButtonLink } from "@/components/ui/Button";
import { PageTitle } from "@/components/ui/Paper";

/**
 * What a member sees when a page fails for a reason nobody planned for.
 *
 * Expected problems (a question that is full, an introduction that has
 * lapsed) are said on the page itself, in a sentence that says what to do.
 * This is for everything else, so it promises nothing it cannot know: it
 * says the page could not be shown and offers to try again. In production
 * the error itself is never shown, because it may carry details that are not
 * the visitor's to see; its reference matches the server's log.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const reference =
    error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[42rem] flex-col px-4 pt-4 sm:px-6">
      <header className="mb-8">
        <Wordmark />
      </header>
      <main className="flex-1 pb-14">
        <PageTitle title="This page could not be shown">
          Something went wrong while it was being put together. Trying again often works. If it does not, the front
          page is a safe place to start from.
        </PageTitle>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button onClick={() => retry()}>Try again</Button>
          <ButtonLink href="/" variant="quiet">
            Go to the front page
          </ButtonLink>
        </div>
        {reference !== null ? <p className="pencil mt-8">Reference for the error log: {reference}</p> : null}
      </main>
    </div>
  );
}
