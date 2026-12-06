import Link from "next/link";
import type { ReactNode } from "react";

import { ButtonLink } from "@/components/ui/Button";
import { Blank, Notice } from "@/components/ui/Marks";
import { Sheet, Written } from "@/components/ui/Paper";
import { DEMO_MODE } from "@/config/demo";
import { CITIES, cityName } from "@/config/options";
import {
  ANSWERS_PER_QUESTION,
  CITY_OPENS_AT_ASKERS,
  FAIR_DRAW_HOURS,
  FAIR_DRAW_LOOKBACK_DAYS,
  FAIR_DRAW_SIZE,
  REPORT_PERIODS_DAYS,
  WEEK_DAYS,
} from "@/config/rules";
import { cannotAnswerMessage, myAnswers, type MyAnswer } from "@/server/answers";
import { memberContext } from "@/server/context";
import { openQuestionsFor, type OpenQuestion } from "@/server/eligibility";
import { myIntroductions } from "@/server/introductions";
import { answersLeftThisWeek, cityNumbers, waitingPosition, type CityNumbers } from "@/server/places";

import {
  closesOn,
  introductionAwaitingMe,
  noun,
  oldestCountedAnswerStopsCounting,
  RECENT_DAYS,
  splitRecent,
  whyNoQuestions,
  type NoQuestionsReason,
} from "./answer-logic";
import { formatDayAndTime } from "./format";
import { MyAnswerRow } from "./MyAnswerRow";

/**
 * The answering half of a member's home screen. `/home` renders it inside
 * <Suspense> for any member who may answer.
 *
 * A member still waiting for a place is told where he stands and, honestly,
 * that there is nothing to do yet. A member with a place sees how many
 * answers he has left this week, the questions he may answer, and what has
 * happened to the answers he has written. A paused member sees only his
 * answers.
 *
 * About the person who asked a question it shows the stub and nothing else,
 * and about his answers it never shows whether one was kept or passed.
 */
export async function AnswererHome() {
  const { db, member, now } = await memberContext();
  if (!member.canAnswer) return null;
  const city = cityName(member.city);

  if (member.status !== "active") {
    // Only a paused member gets here (memberContext turns the others away),
    // and home already says the profile is paused. He is offered no
    // questions, but his answers stay listed: a follow-up still takes a reply.
    const answers = await myAnswers(db, member.userId, now);
    return (
      <Answering>
        <p className="text-ink-soft">No questions are shown to you while your profile is paused.</p>
        {answers.length > 0 ? (
          <>
            <h3 className="mb-3 mt-8 text-[1.1875rem]">Your answers</h3>
            <YourAnswers answers={answers} now={now} />
          </>
        ) : null}
      </Answering>
    );
  }

  if (member.admittedAt === null) {
    const [position, numbers] = await Promise.all([
      waitingPosition(db, member.userId),
      cityNumbers(db, member.city, now),
    ]);
    const cityOpen = CITIES.some((entry) => entry.id === member.city && entry.open);
    return <WaitingForAPlace position={position} numbers={numbers} city={city} cityOpen={cityOpen} />;
  }

  const [numbers, answersLeft, questions, answers, introductions] = await Promise.all([
    cityNumbers(db, member.city, now),
    answersLeftThisWeek(db, member.userId, member.city, now),
    openQuestionsFor(db, member.userId, now),
    myAnswers(db, member.userId, now),
    myIntroductions(db, member.userId, now),
  ]);

  // Only the time he has to respond is used from his introductions; the
  // introductions page is where he meets the person.
  const awaiting = introductionAwaitingMe(introductions);
  const lockedOutUntil = member.lockedOutUntil !== null && member.lockedOutUntil > now ? member.lockedOutUntil : null;

  return (
    <Answering>
      {lockedOutUntil !== null || awaiting !== null ? (
        <div className="mb-5 space-y-3">
          {lockedOutUntil !== null ? (
            <Notice problem>
              {cannotAnswerMessage("locked_out")} You can answer again from {formatDayAndTime(lockedOutUntil)}.
            </Notice>
          ) : null}
          {awaiting !== null ? (
            <Notice>
              {cannotAnswerMessage("owes_response")}
              {awaiting.respondBy !== null ? ` You have until ${formatDayAndTime(awaiting.respondBy)}.` : null}{" "}
              <Link href="/introductions" className="link">
                See the introduction
              </Link>
            </Notice>
          ) : null}
        </div>
      ) : null}

      <p>
        You have <Blank>{answersLeft}</Blank> {noun(answersLeft, "answer")} left this week.
      </p>
      <p className="pencil mt-1">
        Every answerer in {city} gets the same allowance, <Blank>{numbers.allowance}</Blank> this week, worked out from
        how many questions were asked in the last {WEEK_DAYS} days.
      </p>

      <h3 className="mb-3 mt-8 text-[1.1875rem]">Questions open to you</h3>
      {questions.length > 0 ? (
        <OpenQuestions questions={questions} />
      ) : (
        <NoQuestions
          reason={whyNoQuestions({ lockedOutUntil, owesResponse: awaiting !== null, answersLeft }, now)}
          stopsCountingAt={oldestCountedAnswerStopsCounting(answers, now)}
        />
      )}

      <h3 className="mb-3 mt-8 text-[1.1875rem]">Your answers</h3>
      <YourAnswers answers={answers} now={now} />

      <p className="mt-6">
        <Link href="/readout" className="link">
          Your Readout
        </Link>{" "}
        shows what happened to your answers over the last {REPORT_PERIODS_DAYS.join(" and ")} days.
      </p>
    </Answering>
  );
}

function Answering({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="answering-title">
      <h2 id="answering-title" className="mb-3 text-[1.5rem]">
        Answering
      </h2>
      {children}
    </section>
  );
}

/** A member who has no place yet: where he stands, how places come about, and that there is nothing to do yet. */
function WaitingForAPlace({
  position,
  numbers,
  city,
  cityOpen,
}: {
  position: number | null;
  numbers: CityNumbers;
  city: string;
  cityOpen: boolean;
}) {
  return (
    <Answering>
      <Sheet className="space-y-3 px-4 py-5 sm:px-6">
        <p className="font-serif text-[1.25rem] leading-8">
          {position !== null ? (
            <>
              You are number <Blank>{position}</Blank> in the queue for a place in {city}.
            </>
          ) : (
            <>You are waiting for a place in {city}.</>
          )}
        </p>
        {cityOpen ? null : (
          <p>
            {city} has not opened yet: a city opens once {CITY_OPENS_AT_ASKERS} askers there have verified, so that
            there is reading to go round from the first day.
          </p>
        )}
        <p>
          Places follow questions: each question asked opens {ANSWERS_PER_QUESTION} places, and nobody is given a place
          that no question has opened. That way nobody is promised reading that does not exist. As new questions are
          asked, places go to the people at the front of the queue, in the order they joined.
        </p>
        <p>
          In the last {WEEK_DAYS} days <Blank>{numbers.questionsThisWeek}</Blank>{" "}
          {noun(numbers.questionsThisWeek, "question was", "questions were")} asked in {city}, which made room for{" "}
          <Blank>{numbers.capacity}</Blank> {noun(numbers.capacity, "answerer")}. <Blank>{numbers.admittedAnswerers}</Blank>{" "}
          {noun(numbers.admittedAnswerers, "has", "have")} a place and <Blank>{numbers.waitingAnswerers}</Blank>{" "}
          {noun(numbers.waitingAnswerers, "is", "are")} waiting.
        </p>
        <p className="text-ink-soft">
          There is nothing for you to do here yet. Meanwhile you can finish{" "}
          <Link href="/profile" className="link">
            your profile
          </Link>
          , and the{" "}
          <Link href="/board" className="link">
            Board
          </Link>{" "}
          shows the city&apos;s numbers week by week.
        </p>
      </Sheet>
    </Answering>
  );
}

/** How many open questions are listed before the rest are folded away: enough to choose from, short enough for a phone. */
export const OPEN_QUESTIONS_SHOWN = 6;

/**
 * The open questions in the order they are offered: the fewest answers so
 * far first, so that every question fills, and among those the one closing
 * soonest. The first few are listed; the rest wait behind "Show all".
 */
export function splitOpenQuestions(questions: readonly OpenQuestion[]): { shown: OpenQuestion[]; folded: OpenQuestion[] } {
  const ordered = [...questions].sort(
    (a, b) => a.answersSoFar - b.answersSoFar || closesOn(a.openedAt).getTime() - closesOn(b.openedAt).getTime(),
  );
  return { shown: ordered.slice(0, OPEN_QUESTIONS_SHOWN), folded: ordered.slice(OPEN_QUESTIONS_SHOWN) };
}

/** The questions he may answer now: the first few, then all the others behind a disclosure. */
function OpenQuestions({ questions }: { questions: OpenQuestion[] }) {
  const { shown, folded } = splitOpenQuestions(questions);
  return (
    <>
      <QuestionList questions={shown} />
      {folded.length > 0 ? (
        <details className="mt-3">
          <summary className="link min-h-11 cursor-pointer py-2.5 text-[0.9375rem]">
            Show all {questions.length} open questions
          </summary>
          <QuestionList questions={folded} />
        </details>
      ) : null}
    </>
  );
}

/** Each question with its stub, the places left and when it closes. */
function QuestionList({ questions }: { questions: OpenQuestion[] }) {
  return (
    <Sheet>
      <ul className="divide-y divide-rule">
        {questions.map((question) => (
          <li key={question.questionId} className="px-4 py-4 sm:px-6">
            <Written className="text-[1.125rem]">{question.text}</Written>
            <p className="pencil mt-1">Who asked: {question.stub}</p>
            <p className="pencil mt-1">
              <Blank>{question.placesLeft}</Blank> of {ANSWERS_PER_QUESTION} places left. Open until{" "}
              {formatDayAndTime(closesOn(question.openedAt))}.
            </p>
            <ButtonLink href={`/answer/${question.questionId}`} variant="line" className="mt-3">
              Answer this question
            </ButtonLink>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** The honest reason the list is empty, and when that changes if it is known. */
function NoQuestions({ reason, stopsCountingAt }: { reason: NoQuestionsReason; stopsCountingAt: Date | null }) {
  return (
    <Sheet className="space-y-2 px-4 py-4 sm:px-6">
      {reason.kind === "locked_out" ? (
        <p>Questions will show here again from {formatDayAndTime(reason.until)}.</p>
      ) : null}
      {reason.kind === "owes_response" ? (
        <p>Questions will show here again once you have said yes or stepped back.</p>
      ) : null}
      {reason.kind === "no_allowance" ? (
        <p>
          {cannotAnswerMessage("no_allowance")}
          {stopsCountingAt !== null
            ? ` The oldest of this week's answers stops counting on ${formatDayAndTime(stopsCountingAt)}.`
            : null}
        </p>
      ) : null}
      {reason.kind === "none_open" ? (
        <>
          <p>No question is open to you right now.</p>
          <p className="pencil">
            A new question goes first, for {FAIR_DRAW_HOURS} hours, to the {FAIR_DRAW_SIZE} people who fit it and have
            been read least in the last {FAIR_DRAW_LOOKBACK_DAYS} days. After that anyone who fits may answer, until it
            has {ANSWERS_PER_QUESTION} answers. The person who asked also chooses who may answer, for example by age.
          </p>
          {DEMO_MODE ? (
            <p className="pencil">In this demo, “Let an evening pass” in the demo bar moves time forward.</p>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}

/** His answers from the last few weeks, newest first, each in its one state. */
function YourAnswers({ answers, now }: { answers: MyAnswer[]; now: Date }) {
  if (answers.length === 0) return <p className="text-ink-soft">You have not written an answer yet.</p>;

  const { recent, olderCount } = splitRecent(answers, now);
  return (
    <>
      {recent.length > 0 ? (
        <Sheet>
          <ol className="divide-y divide-rule">
            {recent.map((answer) => (
              <MyAnswerRow key={answer.answerId} answer={answer} now={now} />
            ))}
          </ol>
        </Sheet>
      ) : (
        <p className="text-ink-soft">You have not written an answer in the last {RECENT_DAYS} days.</p>
      )}
      {olderCount > 0 ? (
        <p className="pencil mt-2">
          {olderCount} older {noun(olderCount, "answer is", "answers are")} not listed here.
        </p>
      ) : null}
    </>
  );
}
