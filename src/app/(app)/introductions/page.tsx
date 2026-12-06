import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { ButtonLink } from "@/components/ui/Button";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { memberContext } from "@/server/context";
import { myIntroductions, respondByFor, type IntroductionSummary } from "@/server/introductions";

import { withdrawFromListAction } from "./actions";
import { ConfirmInPlace } from "./ConfirmInPlace";
import {
  conversationSummary,
  endedSentence,
  groupByStage,
  metSentence,
  nameFor,
  nameToStart,
  noIntroductionsYet,
  stageOf,
} from "./stages";
import { dayLabel, momentLabel, timeLeftWords } from "./when";

export const metadata: Metadata = { title: "Introductions" };

export default function IntroductionsPage() {
  return (
    <>
      <PageTitle title="Introductions">
        Everyone you have introduced yourself to, and everyone who has introduced themselves to you.
      </PageTitle>
      <Suspense fallback={<SheetSkeleton />}>
        <IntroductionList />
      </Suspense>
    </>
  );
}

async function IntroductionList() {
  const { db, member, now } = await memberContext();
  const introductions = await myIntroductions(db, member.userId, now);

  if (introductions.length === 0) {
    return (
      <Sheet className="px-4 py-5 sm:px-6">
        <h2 className="text-[1.375rem]">No introductions yet</h2>
        {noIntroductionsYet({ canAsk: member.canAsk, canAnswer: member.canAnswer }).map((line) => (
          <p key={line} className="mt-3 max-w-[36rem] text-ink-soft">
            {line}
          </p>
        ))}
        <ButtonLink href="/home" variant="line" className="mt-5">
          Go to your home page
        </ButtonLink>
      </Sheet>
    );
  }

  const groups = groupByStage(introductions, (item) => stageOf(item.status, respondByFor(item.createdAt), now));

  return (
    <div className="space-y-8">
      {groups.waiting.length > 0 ? (
        <Group id="waiting" title="Waiting for a response">
          {groups.waiting.map((item) => (
            <WaitingRow key={item.id} item={item} now={now} />
          ))}
        </Group>
      ) : null}
      {groups.open.length > 0 ? (
        <Group id="open" title="Open conversations">
          {groups.open.map((item) => (
            <OpenRow key={item.id} item={item} />
          ))}
        </Group>
      ) : null}
      {groups.ended.length > 0 ? (
        <Group id="ended" title="Ended">
          {groups.ended.map((item) => (
            <EndedRow key={item.id} item={item} />
          ))}
        </Group>
      ) : null}
    </div>
  );
}

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`group-${id}`}>
      <h2 id={`group-${id}`} className="mb-3 text-[1.375rem]">
        {title}
      </h2>
      <Sheet>
        <ul className="divide-y divide-rule">{children}</ul>
      </Sheet>
    </section>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <li className="px-4 py-4 sm:px-6">{children}</li>;
}

/** The question an introduction came from, as a reminder under each line. */
function FromQuestion({ item }: { item: IntroductionSummary }) {
  return (
    <p className="pencil mt-1">
      {item.myRole === "asker" ? "From your question " : "From your answer to "}
      <span className="font-serif text-ink-soft">&ldquo;{item.questionText}&rdquo;</span>
    </p>
  );
}

function WaitingRow({ item, now }: { item: IntroductionSummary; now: Date }) {
  if (item.myRole === "answerer") {
    const left = timeLeftWords(item.respondBy ?? respondByFor(item.createdAt), now);
    return (
      <Row>
        <p className="font-medium">{nameToStart(item.otherFirstName)} would like to meet you</p>
        {left ? <p className="mt-0.5 text-ink-soft">You have {left} to say yes or step back.</p> : null}
        <FromQuestion item={item} />
        <div className="mt-3">
          <ButtonLink href={`/chat/${item.id}`} small>
            Read the introduction
          </ButtonLink>
        </div>
      </Row>
    );
  }

  return (
    <Row>
      <p className="font-medium">Waiting for {nameFor(item.otherFirstName)}</p>
      <p className="mt-0.5 text-ink-soft">
        They have until {momentLabel(respondByFor(item.createdAt))} to say yes or step back.
      </p>
      <FromQuestion item={item} />
      <div className="mt-3 flex flex-wrap items-start gap-3">
        <ButtonLink href={`/chat/${item.id}`} variant="line" small>
          Open
        </ButtonLink>
        <ConfirmInPlace label="Withdraw">
          <p className="pencil max-w-[30rem]">
            They will no longer see your profile, and are told only that the introduction was withdrawn.
          </p>
          <ActionForm action={withdrawFromListAction.bind(null, item.id)}>
            <SubmitButton small pendingLabel="Withdrawing">
              Withdraw the introduction
            </SubmitButton>
          </ActionForm>
        </ConfirmInPlace>
      </div>
    </Row>
  );
}

function OpenRow({ item }: { item: IntroductionSummary }) {
  const met = metSentence(item.metByMe, item.metByOther, item.otherFirstName);
  return (
    <Row>
      <p className="font-medium">
        {nameToStart(item.otherFirstName)}
        {item.needsMyResponse ? <span className="ml-2 font-normal text-ink-soft">Your turn to write</span> : null}
      </p>
      <p className="mt-0.5 text-ink-soft">{conversationSummary(item.messageCount, item.lastMessageAt)}</p>
      {met ? <p className="pencil mt-0.5">{met}</p> : null}
      <FromQuestion item={item} />
      <div className="mt-3">
        <ButtonLink href={`/chat/${item.id}`} small>
          Open the conversation
        </ButtonLink>
      </div>
    </Row>
  );
}

function EndedRow({ item }: { item: IntroductionSummary }) {
  return (
    <Row>
      <p className="font-medium">{nameToStart(item.otherFirstName)}</p>
      <p className="mt-0.5 text-ink-soft">{endedSentence(item.status, item.myRole, item.otherFirstName)}</p>
      <p className="pencil mt-0.5">Introduced on {dayLabel(item.createdAt)}.</p>
      <FromQuestion item={item} />
      <div className="mt-2">
        <ButtonLink href={`/chat/${item.id}`} variant="quiet" small>
          See the introduction
        </ButtonLink>
      </div>
    </Row>
  );
}
