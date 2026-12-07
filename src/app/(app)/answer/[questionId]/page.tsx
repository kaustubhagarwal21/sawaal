import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { ButtonLink } from "@/components/ui/Button";
import { Blank, Notice } from "@/components/ui/Marks";
import { PageTitle, Sheet, Written } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import {
  ANSWER_MAX_CHARS,
  ANSWER_MIN_CHARS,
  ANSWERS_PER_QUESTION,
  FIRST_INTRODUCTION_FREE,
  INTRODUCTION_FEE_INR,
  NO_RESPONSE_LOCKOUT_DAYS,
  REFUND_IF_SILENT_DAYS,
  RESPONSE_WINDOW_HOURS,
  UNREAD_RETURN_DAYS,
} from "@/config/rules";
import { cannotAnswerMessage, myAnswers, type MyAnswer } from "@/server/answers";
import { memberContext } from "@/server/context";
import { isId, openQuestionsFor, whyCannotAnswer, type CannotAnswer, type OpenQuestion } from "@/server/eligibility";

import { sendAnswerAction } from "../actions";
import { closesOn } from "../answer-logic";
import { CountedWriting } from "../CountedWriting";
import { formatDayAndTime } from "../format";
import { myAnswerIdFor } from "../my-answer";
import { MyAnswerRow } from "../MyAnswerRow";

export const metadata: Metadata = { title: "Your answer" };

/**
 * Answering one question.
 *
 * Three things can be on this page: the box to write in, his answer if he
 * has already sent one (with whatever has happened to it since, which is why
 * notices about an answer link here), or the server's reason he may not
 * answer, with nothing to fill in.
 */
export default function AnswerPage(props: PageProps<"/answer/[questionId]">) {
  return (
    <>
      <PageTitle title="Your answer">
        Words first. The person who asked reads your answer before they see anything of you beyond your first name and
        age.
      </PageTitle>
      <Suspense fallback={<SheetSkeleton />}>
        <AnswerSheet params={props.params} />
      </Suspense>
    </>
  );
}

async function AnswerSheet({ params }: { params: PageProps<"/answer/[questionId]">["params"] }) {
  const { db, member, now } = await memberContext();
  const { questionId } = await params;
  if (!isId(questionId)) notFound();

  // One answer per question: once he has sent his, he sees it, read-only.
  const answerId = await myAnswerIdFor(db, member.userId, questionId);
  if (answerId !== null) {
    const mine = (await myAnswers(db, member.userId, now)).find((answer) => answer.answerId === answerId);
    if (mine) return <AlreadyAnswered answer={mine} now={now} />;
  }

  const refusal = await whyCannotAnswer(db, member.userId, questionId, now);
  if (refusal !== null) return <Refusal code={refusal} lockedOutUntil={member.lockedOutUntil} now={now} />;

  // The same rule seen from his side, which also carries the question's words
  // and the stub. The two can disagree only if the question filled up or
  // closed in the moment between them.
  const question = (await openQuestionsFor(db, member.userId, now)).find((open) => open.questionId === questionId);
  if (!question) return <Refusal code="question_closed" lockedOutUntil={null} now={now} />;

  return <WriteAnswer question={question} />;
}

/** The question, the stub, what sending does, and the box. */
function WriteAnswer({ question }: { question: OpenQuestion }) {
  return (
    <Sheet>
      <div className="border-b border-rule px-4 py-4 sm:px-6">
        <p className="pencil mb-1">The question</p>
        <Written className="text-[1.25rem] leading-8">{question.text}</Written>
        <p className="pencil mt-3">All you are told about the person who asked: {question.stub}</p>
        <p className="pencil mt-1">
          <Blank>{question.placesLeft}</Blank> of {ANSWERS_PER_QUESTION} places left. Open until{" "}
          {formatDayAndTime(closesOn(question.openedAt))}.
        </p>
      </div>

      <div className="border-b border-rule px-4 py-4 sm:px-6">
        <h2 className="text-[1.1875rem]">What sending does</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[0.9375rem] text-ink-soft">
          <li>The person who asked sees your answer with your first name and age, and may open your full profile.</li>
          <li>You are told when it has been read, and nothing more: what a reader decides is never shown.</li>
          <li>
            If nobody reads it within {UNREAD_RETURN_DAYS} days, it is marked not read in time and no longer counts
            against your weekly allowance.
          </li>
          <li>
            If the person who asked introduces themselves, you promise to say yes or step back within{" "}
            {RESPONSE_WINDOW_HOURS} hours. Until you do, you cannot send another answer, and letting the time run out
            pauses answering for {NO_RESPONSE_LOCKOUT_DAYS} days.
          </li>
          <li>
            Answering is free. A yes to an introduction costs Rs {INTRODUCTION_FEE_INR}
            {FIRST_INTRODUCTION_FREE ? " (your first one is free)" : ""}, refunded in the cases listed in{" "}
            <Link href="/legal/terms" className="link">
              the terms
            </Link>
            , for example if they send nothing within {REFUND_IF_SILENT_DAYS} days of your yes.
          </li>
          <li>You can send one answer to a question, and it cannot be changed after sending.</li>
        </ul>
      </div>

      <ActionForm action={sendAnswerAction.bind(null, question.questionId)} className="space-y-4 px-4 py-5 sm:px-6">
        <CountedWriting
          id="answer"
          name="answer"
          label="Your answer"
          hint={question.hint ?? "Something only you could say: a real person, a day, a detail."}
          min={ANSWER_MIN_CHARS}
          max={ANSWER_MAX_CHARS}
          rows={6}
          notePaste
        />
        <SubmitButton pendingLabel="Sending">Send my answer</SubmitButton>
      </ActionForm>
    </Sheet>
  );
}

/** His answer to this question, as it stands now. */
function AlreadyAnswered({ answer, now }: { answer: MyAnswer; now: Date }) {
  return (
    <Sheet>
      <div className="border-b border-rule px-4 py-4 sm:px-6">
        <p className="pencil mb-1">The question</p>
        <Written className="text-[1.25rem] leading-8">{answer.questionText}</Written>
      </div>
      <MyAnswerRow as="div" answer={answer} now={now} showQuestion={false} />
      <p className="pencil border-t border-rule px-4 py-3 sm:px-6">
        You can send one answer to a question, and it cannot be changed after sending.
      </p>
    </Sheet>
  );
}

/** The server's reason he may not answer, as it wrote it, and where to go instead. */
function Refusal({ code, lockedOutUntil, now }: { code: CannotAnswer; lockedOutUntil: Date | null; now: Date }) {
  const until = code === "locked_out" && lockedOutUntil !== null && lockedOutUntil > now ? lockedOutUntil : null;
  return (
    <div className="space-y-4">
      <Notice problem={code === "locked_out"}>
        {cannotAnswerMessage(code)}
        {until !== null ? ` You can answer again from ${formatDayAndTime(until)}.` : null}
      </Notice>
      {code === "owes_response" ? (
        <ButtonLink href="/introductions">See the introduction</ButtonLink>
      ) : (
        <ButtonLink href="/home" variant="line">
          Back to home
        </ButtonLink>
      )}
    </div>
  );
}
