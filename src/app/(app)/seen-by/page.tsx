import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { Blank, Notice, Tick } from "@/components/ui/Marks";
import { MarginRow, PageTitle, Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { memberContext } from "@/server/context";
import { whoCanSeeMe } from "@/server/visibility";

import { ConfirmInPlace } from "../introductions/ConfirmInPlace";
import { closeHereAction, stopShowingAction, withdrawHereAction } from "./actions";
import { afterChange, seenByLine, whySeenByNobody, type SeenByAction, type SeenByLine } from "./lines";

export const metadata: Metadata = { title: "Seen by" };

export default function SeenByPage(props: PageProps<"/seen-by">) {
  return (
    <>
      <PageTitle title="Seen by">Everyone who can see your profile right now, why, and for how long.</PageTitle>
      <Suspense fallback={<SheetSkeleton />}>
        <SeenByList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function SeenByList({ searchParams }: { searchParams: PageProps<"/seen-by">["searchParams"] }) {
  const { db, member, now } = await memberContext();
  const { done } = await searchParams;
  const changed = afterChange(typeof done === "string" ? done : undefined);

  const lines = (await whoCanSeeMe(db, member.userId, now)).map(seenByLine);
  const count = lines.length;

  return (
    <>
      {changed ? (
        <div className="mb-4">
          <Notice>{changed}</Notice>
        </div>
      ) : null}
      <Sheet>
        <div className="px-4 py-5 sm:px-6">
          <h2 className="text-[1.75rem] sm:text-[2rem]">
            Seen by <Blank>{count}</Blank> {count === 1 ? "person" : "people"}
          </h2>
          {count === 0
            ? whySeenByNobody({ canAsk: member.canAsk, canAnswer: member.canAnswer }).map((line) => (
                <p key={line} className="mt-3 max-w-[36rem] text-ink-soft">
                  {line}
                </p>
              ))
            : null}
        </div>
        {count > 0 ? (
          <ul className="divide-y divide-rule border-t border-rule">
            {lines.map((line) => (
              <SeenByRow key={line.key} line={line} />
            ))}
          </ul>
        ) : null}
      </Sheet>
    </>
  );
}

function SeenByRow({ line }: { line: SeenByLine }) {
  return (
    <MarginRow as="li" className="py-2 pr-4" margin={line.hasOpened ? <Tick label="Opened your profile" /> : null}>
      <p className="font-medium">{line.who}</p>
      <p className="mt-1 text-ink-soft">{line.sees}</p>
      <p className="pencil mt-1">
        {line.since} {line.opened}
      </p>
      {line.actions.length > 0 ? (
        <div className="mt-3 flex flex-col items-start gap-3">
          {line.actions.map((action) => (
            <Action key={`${action.kind}-${"answerId" in action ? action.answerId : action.introductionId}`} action={action} name={line.name} />
          ))}
        </div>
      ) : null}
    </MarginRow>
  );
}

function Action({ action, name }: { action: SeenByAction; name: string | null }) {
  switch (action.kind) {
    case "stop_showing":
      return (
        <ConfirmInPlace label="Stop showing my profile to this person">
          <p className="pencil max-w-[32rem]">
            The person who asked will no longer be able to open your profile or introduce themselves to you, and your
            answers will not reach them again. They are not told. It cannot be undone.
          </p>
          <ActionForm action={stopShowingAction.bind(null, action.answerId)}>
            <SubmitButton small pendingLabel="Stopping">
              Stop showing my profile
            </SubmitButton>
          </ActionForm>
        </ConfirmInPlace>
      );
    case "withdraw":
      return (
        <ConfirmInPlace label="Withdraw">
          <p className="pencil max-w-[32rem]">
            {name ?? "They"} will no longer see your profile, and {name ? "is" : "are"} told only that the introduction
            was withdrawn.
          </p>
          <ActionForm action={withdrawHereAction.bind(null, action.introductionId)}>
            <SubmitButton small pendingLabel="Withdrawing">
              Withdraw the introduction
            </SubmitButton>
          </ActionForm>
        </ConfirmInPlace>
      );
    case "close":
      return (
        <ConfirmInPlace label="Close this conversation">
          <p className="pencil max-w-[32rem]">
            The conversation ends for both of you, and neither of you can see the other any longer.
          </p>
          <ActionForm action={closeHereAction.bind(null, action.introductionId)}>
            <SubmitButton small pendingLabel="Closing">
              Close the conversation
            </SubmitButton>
          </ActionForm>
        </ConfirmInPlace>
      );
    case "go":
      return (
        <Link href={`/chat/${action.introductionId}`} className="link">
          Go to the introduction
        </Link>
      );
  }
}
