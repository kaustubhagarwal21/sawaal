import Link from "next/link";

import { ActionForm } from "@/components/ui/ActionForm";
import { Blank, MarginNote, Tick } from "@/components/ui/Marks";
import { MarginRow, Written } from "@/components/ui/Paper";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ANSWER_MAX_CHARS, UNREAD_RETURN_DAYS } from "@/config/rules";
import type { MyAnswer } from "@/server/answers";

import { replyToFollowupAction } from "./actions";
import { answerStatus, followupOutcome, hoursLeft, noun, type AnswerStatus } from "./answer-logic";
import { CountedWriting } from "./CountedWriting";
import { formatDay, formatDayAndTime } from "./format";

/**
 * One of his own answers, in the one state he is told about.
 *
 * Everything shown comes from `myAnswers`, which carries nothing about the
 * person who asked and no trace of keep or pass. The red tick in the margin
 * is the reader's mark: it appears once the answer has been read.
 */
export function MyAnswerRow({
  answer,
  now,
  showQuestion = true,
  as = "li",
}: {
  answer: MyAnswer;
  now: Date;
  /** Off when the question is already shown above the answer. */
  showQuestion?: boolean;
  as?: "li" | "div";
}) {
  const status = answerStatus(answer, now);

  return (
    <MarginRow as={as} margin={<ReaderMark status={status} />}>
      {showQuestion ? <Written className="pr-3 text-[1rem] leading-6">{answer.questionText}</Written> : null}
      <p className={showQuestion ? "pencil mt-2" : "pencil"}>You wrote on {formatDay(answer.createdAt)}:</p>
      <Written ruled className="mt-1 pr-3">
        {answer.text}
      </Written>
      <div className="mt-3 pb-2 pr-3">
        <StatusLine status={status} now={now} answer={answer} />
      </div>
    </MarginRow>
  );
}

function ReaderMark({ status }: { status: AnswerStatus }) {
  if (status.kind === "introduced") return <Tick label="Read" />;
  if (status.kind === "read" || status.kind === "followup_waiting") {
    return (
      <>
        <Tick label="Read" />
        <MarginNote>read</MarginNote>
      </>
    );
  }
  return null;
}

function StatusLine({ status, now, answer }: { status: AnswerStatus; now: Date; answer: MyAnswer }) {
  switch (status.kind) {
    case "waiting":
      return (
        <>
          <p className="font-medium">Waiting to be read.</p>
          <p className="pencil mt-0.5">
            You will be told when it has been read.
            {status.notReadInTimeAt
              ? ` If nobody has read it by ${formatDay(status.notReadInTimeAt)}, it is marked not read in time.`
              : null}
          </p>
        </>
      );

    case "read":
      return (
        <>
          <p className="font-medium">Read.</p>
          <p className="pencil mt-0.5">That is all you are told: what a reader decides is never shown.</p>
          <FollowupHistory answer={answer} now={now} />
        </>
      );

    case "not_read_in_time":
      return (
        <>
          <p className="font-medium">Not read in time.</p>
          <p className="pencil mt-0.5">
            It was not read within {UNREAD_RETURN_DAYS} days. That says nothing about the answer, and it no longer
            counts against your weekly allowance.
          </p>
        </>
      );

    case "followup_waiting":
      return <FollowupWaiting answer={answer} dueAt={status.dueAt} now={now} />;

    case "introduced":
      return (
        <>
          <p className="font-medium">The person who asked introduced themselves.</p>
          <p className="mt-0.5">
            <Link href="/introductions" className="link">
              Go to your introductions
            </Link>
          </p>
          <FollowupHistory answer={answer} now={now} />
        </>
      );

    // The same words whoever asked: they speak of this answer only.
    case "taken_back":
      return (
        <>
          <p className="font-medium">You stopped showing your profile through this answer.</p>
          <p className="pencil mt-0.5">
            The person who asked can no longer open your profile through it or introduce themselves to you through it.
            Taking it back does not return it to your weekly allowance.
          </p>
          <FollowupHistory answer={answer} now={now} takenBack />
        </>
      );
  }
}

/** A follow-up that is waiting for his reply: the follow-up question, the time left, and the reply box. */
function FollowupWaiting({ answer, dueAt, now }: { answer: MyAnswer; dueAt: Date; now: Date }) {
  const hours = hoursLeft(dueAt, now);
  return (
    <>
      <p className="font-medium">Read, and the person who asked has one follow-up question for you:</p>
      <Written className="mt-1">{answer.followup?.text}</Written>
      <p className="pencil mt-1">
        {hours === 0 ? (
          <>You have less than an hour left to reply</>
        ) : (
          <>
            You have <Blank>{hours}</Blank> {noun(hours, "hour")} left to reply
          </>
        )}
        , until {formatDayAndTime(dueAt)}. Replying does not use one of your answers.
      </p>
      <ActionForm action={replyToFollowupAction.bind(null, answer.answerId)} className="mt-3 space-y-3">
        <CountedWriting id={`reply-${answer.answerId}`} name="reply" label="Your reply" max={ANSWER_MAX_CHARS} rows={3} />
        <SubmitButton pendingLabel="Sending">Send my reply</SubmitButton>
      </ActionForm>
    </>
  );
}

/**
 * A follow-up that is no longer waiting for him: the question, and his reply
 * if he sent one or a plain note if the time ran out. (After an introduction
 * the two can talk directly, so a follow-up still open then needs no box. One
 * on an answer he took back no longer waits for him, and says so.)
 */
function FollowupHistory({ answer, now, takenBack = false }: { answer: MyAnswer; now: Date; takenBack?: boolean }) {
  const followup = answer.followup;
  if (followup === null) return null;
  const outcome = followupOutcome(followup, now);
  return (
    <div className="mt-3 border-t border-rule-faint pt-2">
      <p className="pencil">The follow-up question you were asked:</p>
      <Written className="mt-0.5">{followup.text}</Written>
      {outcome === "replied" ? (
        <>
          <p className="pencil mt-2">Your reply:</p>
          <Written className="mt-0.5">{followup.reply}</Written>
        </>
      ) : null}
      {outcome === "ran_out" ? <p className="pencil mt-1">The time to reply ran out.</p> : null}
      {outcome === "open" && takenBack ? (
        <p className="pencil mt-1">It no longer waits for your reply, because you took the answer back.</p>
      ) : null}
    </div>
  );
}
