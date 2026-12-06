import Link from "next/link";

import { ButtonLink } from "@/components/ui/Button";
import { Blank, Highlight, Notice } from "@/components/ui/Marks";
import { PageTitle, Sheet, Written } from "@/components/ui/Paper";
import { ANSWERS_PER_QUESTION } from "@/config/rules";
import type { MemberContext } from "@/server/context";
import { myIntroductions } from "@/server/introductions";
import { canPostQuestion, myQuestions, type MyQuestion } from "@/server/questions";
import { whoCanSeeMe } from "@/server/visibility";

import { formatDay } from "../question/dates";

import {
  askerIntroductionCounts,
  currentQuestionSummary,
  earlierQuestionLine,
  introductionsSentence,
  seenByCount,
  seenByNoun,
  seenBySentence,
  splitQuestions,
} from "./home-view";
import { NoticesLine } from "./NoticesLine";

/**
 * The home screen of someone who asks. It opens on how many people can see
 * her, because the answer for a new member (nobody) is the product's first
 * promise. Then her question, or the way to ask one; then introductions
 * under way; then her earlier questions.
 */
export async function AskerHome({ context, unreadNotices }: { context: MemberContext; unreadNotices: number }) {
  const { db, member, now } = context;
  const [seenBy, questions, mayAsk, introductions] = await Promise.all([
    whoCanSeeMe(db, member.userId, now),
    myQuestions(db, member.userId, now),
    canPostQuestion(db, member.userId, now),
    myIntroductions(db, member.userId, now),
  ]);

  const seen = seenByCount(seenBy);
  const { current, earlier } = splitQuestions(questions);
  const introductionsLine = introductionsSentence(askerIntroductionCounts(introductions));

  const seenByLine = (
    <>
      Seen by <Blank>{seen}</Blank> {seenByNoun(seen)}
    </>
  );

  return (
    <>
      <PageTitle
        title={
          <Link href="/seen-by" className="no-underline hover:underline">
            {seen === 0 ? <Highlight>{seenByLine}</Highlight> : seenByLine}
          </Link>
        }
      >
        {seenBySentence(seen)}
      </PageTitle>

      <NoticesLine count={unreadNotices} />

      <section aria-labelledby="question-heading" className="mb-8">
        <h2 id="question-heading" className="mb-3 text-[1.375rem]">
          {current ? "Your question" : earlier.length === 0 ? "Your first question" : "Your next question"}
        </h2>
        {current ? (
          <CurrentQuestion question={current} />
        ) : mayAsk.ok ? (
          <Invitation />
        ) : (
          <Notice>{mayAsk.message}</Notice>
        )}
      </section>

      {introductionsLine ? (
        <section aria-labelledby="introductions-heading" className="mb-8">
          <h2 id="introductions-heading" className="mb-2 text-[1.375rem]">
            Introductions
          </h2>
          <p>{introductionsLine}</p>
          <p className="mt-1">
            <Link href="/introductions" className="link">
              See your introductions
            </Link>
          </p>
        </section>
      ) : null}

      {earlier.length > 0 ? (
        <section aria-labelledby="earlier-heading" className="mb-8">
          <h2 id="earlier-heading" className="mb-3 text-[1.375rem]">
            Earlier questions
          </h2>
          <Sheet>
            <ul className="divide-y divide-rule">
              {earlier.map((question) => (
                <li key={question.questionId}>
                  <Link href={`/question/${question.questionId}`} className="block px-4 py-3 no-underline sm:px-6">
                    <Written className="text-[1.0625rem] leading-7">{question.text}</Written>
                    <p className="pencil mt-1">{earlierQuestionLine(question)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </Sheet>
        </section>
      ) : null}
    </>
  );
}

function CurrentQuestion({ question }: { question: MyQuestion }) {
  const summary = currentQuestionSummary(question);
  return (
    <Sheet className="px-4 py-4 sm:px-6">
      <p className="pencil">Asked on {formatDay(question.openedAt)}</p>
      <Written className="mt-1 text-[1.25rem] leading-8">{question.text}</Written>
      <p className="mt-3">{summary.counts}</p>
      <p className="pencil">{summary.status}</p>
      <ButtonLink href={`/question/${question.questionId}`} className="mt-4">
        {summary.action}
      </ButtonLink>
    </Sheet>
  );
}

function Invitation() {
  return (
    <Sheet className="px-4 py-4 sm:px-6">
      <p className="text-ink-soft">
        Choose one from the library or write your own. Up to {ANSWERS_PER_QUESTION} people answer it without learning
        who you are, and you decide who, if anyone, gets to meet you.
      </p>
      <ButtonLink href="/ask" className="mt-4">
        Ask a question
      </ButtonLink>
    </Sheet>
  );
}
