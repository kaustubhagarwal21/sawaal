import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { ButtonLink } from "@/components/ui/Button";
import { Notice, Simulated } from "@/components/ui/Marks";
import { PageTitle, Sheet, Written } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DEMO_MODE } from "@/config/demo";
import { cityName } from "@/config/options";
import { DEMO_STEP_HOURS, FAIR_DRAW_HOURS, FAIR_DRAW_SIZE, QUESTION_OPEN_DAYS } from "@/config/rules";
import { addDays } from "@/lib/time";
import { MONTH } from "@/server/board";
import { memberContext } from "@/server/context";
import { getProfileFor } from "@/server/profiles";
import { canPostQuestion, getQuestionForAsker, stubPreview, type QuestionForAsker } from "@/server/questions";

import { plural } from "../../ask/writing";
import { formatDay } from "../dates";
import { typicalHoursToFirstAnswer } from "../first-answer";
import {
  filtersInWords,
  firstAnswerSentence,
  introductionRuleParts,
  introductionsLeft,
  questionSettled,
  questionStatusLine,
  undecidedCount,
} from "../question-view";

import { closeQuestionAction, passTheRestAction } from "./actions";
import { AnswerRow, type IntroPreview } from "./AnswerRow";

export const metadata: Metadata = { title: "Your question" };

/** The asker reads the answers to her question and decides on each, in her own time. */
export default function QuestionPage(props: PageProps<"/question/[id]">) {
  return (
    <>
      <PageTitle title="Your question">
        Read the answers in any order and in your own time. Nobody who answered knows who asked.
      </PageTitle>
      <Suspense fallback={<SheetSkeleton lines={8} />}>
        <QuestionSheet params={props.params} />
      </Suspense>
    </>
  );
}

async function QuestionSheet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, member, now } = await memberContext();
  // Null both when there is no such question and when it is someone else's, so the page cannot tell them apart.
  const question = await getQuestionForAsker(db, member.userId, id, now);
  if (question === null) notFound();

  const hasAnswers = question.answers.length > 0;
  const [stub, self, mayAskAgain, typicalHours] = await Promise.all([
    // As its answerers were told: her age band as it was when she posted it.
    stubPreview(db, member.userId, question.filters.showLanguagesInStub, question.openedAt),
    getProfileFor(db, member.userId, member.userId, now),
    canPostQuestion(db, member.userId, now),
    hasAnswers ? Promise.resolve(null) : typicalHoursToFirstAnswer(db, member.city, now),
  ]);

  const preview: IntroPreview | null = self
    ? {
        firstName: self.profile.firstName,
        age: self.profile.age,
        cityName: self.profile.cityName,
        hasPhoto: self.profile.hasPhoto,
        lines: [self.profile.aboutWeekend, self.profile.aboutSurprise, self.profile.aboutLookingFor].filter(
          (line) => line.trim() !== "",
        ),
      }
    : null;
  const left = introductionsLeft(question);
  const undecided = undecidedCount(question.answers);
  // In pieces, so that the words naming the terms can lead to them: nothing else on her screens does.
  const rule = introductionRuleParts(question.introductionsUsed, question.introductionsAllowed);

  return (
    <>
      <Sheet>
        <div className="border-b border-rule px-4 py-4 sm:px-6">
          <Written className="text-[1.3125rem] leading-8">{question.text}</Written>
          <p className="pencil mt-2">{questionStatusLine(question, now)}</p>
          <p className="pencil mt-1">{filtersInWords(question.filters)}</p>
          {stub ? <p className="pencil mt-1">What they were told about you: {stub}</p> : null}
          {DEMO_MODE && question.cardId === null ? (
            <p className="mt-3">
              <Simulated>
                In this demonstration, answers to a question in your own words are taken from answers written for the
                closest question in the library, or are general answers when none is close.
              </Simulated>
            </p>
          ) : null}
        </div>

        {hasAnswers ? (
          <>
            <p className="pencil border-b border-rule px-4 py-3 sm:px-6">
              {rule.before}
              {rule.terms === null ? null : (
                <Link href="/legal/terms" className="link">
                  {rule.terms}
                </Link>
              )}
              {rule.after}
            </p>
            <ol className="divide-y divide-rule">
              {question.answers.map((answer) => (
                <AnswerRow key={answer.answerId} answer={answer} introductionsLeft={left} preview={preview} now={now} />
              ))}
            </ol>
          </>
        ) : (
          <NoAnswersYet
            acceptingAnswers={question.acceptingAnswers}
            firstAnswer={firstAnswerSentence(typicalHours, cityName(member.city), MONTH)}
          />
        )}

        <Footer question={question} undecided={undecided} mayAskAgain={mayAskAgain} />
      </Sheet>

      {DEMO_MODE && hasAnswers ? (
        <p className="pencil mt-3">
          Everyone who answers in this demonstration is an invented demo persona, and their identity checks are
          simulated.
        </p>
      ) : null}
    </>
  );
}

function NoAnswersYet({ acceptingAnswers, firstAnswer }: { acceptingAnswers: boolean; firstAnswer: string | null }) {
  if (!acceptingAnswers) {
    return <p className="px-4 py-5 sm:px-6">No answers came while this question was open.</p>;
  }
  return (
    <div className="space-y-3 px-4 py-5 sm:px-6">
      <p>No answers yet.</p>
      <p className="pencil">
        For its first {FAIR_DRAW_HOURS} hours your question goes to up to {FAIR_DRAW_SIZE} of the people who fit, those
        who have been read least lately, and after that to everyone who fits. {firstAnswer}
      </p>
      {DEMO_MODE ? (
        <p className="pencil">
          In this demonstration, &ldquo;Let an evening pass&rdquo; in the bar at the top moves the clock forward by{" "}
          {DEMO_STEP_HOURS} hours, and the demo personas answer as time passes.
        </p>
      ) : null}
    </div>
  );
}

/** What she can do with the question as a whole, and what is left once nothing waits for her. */
function Footer({
  question,
  undecided,
  mayAskAgain,
}: {
  question: QuestionForAsker;
  undecided: number;
  mayAskAgain: { ok: true } | { ok: false; message: string };
}) {
  const settled = questionSettled(question);

  return (
    <div className="space-y-5 border-t border-rule px-4 py-4 sm:px-6">
      {settled ? <Settled question={question} mayAskAgain={mayAskAgain} /> : null}
      {undecided > 0 ? (
        <ActionForm action={passTheRestAction}>
          <input type="hidden" name="questionId" value={question.questionId} />
          <p className="pencil mb-2">
            {plural(undecided, "answer")} {undecided === 1 ? "is" : "are"} still waiting for your decision. Pass the
            rest in one tap if you like: each writer is told only that their answer was read.
          </p>
          <SubmitButton variant="line" small pendingLabel="Passing">
            Pass the rest
          </SubmitButton>
        </ActionForm>
      ) : null}
      {question.acceptingAnswers ? (
        <ActionForm action={closeQuestionAction}>
          <input type="hidden" name="questionId" value={question.questionId} />
          <p className="pencil mb-2">
            Closing stops new answers.{undecided > 0 ? " The answers already here stay for you to decide on." : ""}
          </p>
          <SubmitButton variant="quiet" small pendingLabel="Closing">
            Close my question
          </SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}

function Settled({
  question,
  mayAskAgain,
}: {
  question: QuestionForAsker;
  mayAskAgain: { ok: true } | { ok: false; message: string };
}) {
  if (question.acceptingAnswers) {
    return (
      <Notice>
        Nothing here is waiting for your decision. More answers may come until{" "}
        {formatDay(addDays(question.openedAt, QUESTION_OPEN_DAYS))}. To ask a new question before then, close this one
        first.
      </Notice>
    );
  }
  if (!mayAskAgain.ok) return <Notice>{mayAskAgain.message}</Notice>;
  return (
    <div className="space-y-3">
      <Notice>
        {question.answers.length > 0 ? "Nothing here is waiting for your decision. " : ""}You can ask your next
        question whenever you like.
      </Notice>
      <ButtonLink href="/ask">Ask a question</ButtonLink>
    </div>
  );
}
