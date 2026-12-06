import type { Metadata } from "next";
import { Suspense } from "react";

import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Marks";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { INTENT_LABELS, INTENTS } from "@/config/options";
import { ANSWERS_PER_QUESTION, MIN_AGE, QUESTION_MAX_CHARS, QUESTION_MIN_CHARS } from "@/config/rules";
import { QUESTION_CARDS, STARTER_CARD_IDS } from "@/content/question-cards";
import { ageFrom } from "@/lib/age";
import { defaultAgeRange } from "@/lib/eligibility";
import { memberContext } from "@/server/context";
import { countEligible } from "@/server/eligibility";
import { canPostQuestion, myQuestions, stubPreview, type MyQuestion } from "@/server/questions";

import { splitQuestions } from "../home/home-view";

import { postQuestionAction } from "./actions";
import { cardsInOrder, eligibleSentence } from "./ask-form";
import { ChoiceOrOwn } from "./ChoiceOrOwn";
import { StayingForm } from "./StayingForm";
import { StubPreview } from "./StubPreview";
import { WhoMayAnswerFields } from "./WhoMayAnswerFields";
import { orList } from "./writing";

export const metadata: Metadata = { title: "Ask a question" };

/** Asking: choose or write one question, say who may answer, see what they will know, post. */
export default function AskPage() {
  return (
    <>
      <PageTitle title="Ask a question">
        Up to {ANSWERS_PER_QUESTION} people answer it without learning who you are. You read the answers in your own
        time, and nobody can see you unless you introduce yourself.
      </PageTitle>
      <Suspense fallback={<SheetSkeleton lines={8} />}>
        <AskForm />
      </Suspense>
    </>
  );
}

async function AskForm() {
  const { db, member, now } = await memberContext();
  const allowed = await canPostQuestion(db, member.userId, now);
  if (!allowed.ok) return <NotYet message={allowed.message} questions={await myQuestions(db, member.userId, now)} />;

  const range = defaultAgeRange(ageFrom(member.birthYear, now));
  const startingFilters = { ...range, intents: [], requireSharedLanguage: false, requireSameHomeState: false };
  const [plainStub, stubWithLanguages, eligible] = await Promise.all([
    stubPreview(db, member.userId, false, now),
    stubPreview(db, member.userId, true, now),
    countEligible(db, member.userId, startingFilters, now),
  ]);
  const { starter, more } = cardsInOrder(QUESTION_CARDS, STARTER_CARD_IDS);
  const asChoice = (card: { id: string; text: string }) => ({ value: card.id, label: card.text });

  return (
    <StayingForm action={postQuestionAction} submitLabel="Post my question" pendingLabel="Posting">
      <Sheet className="mb-6 px-4 py-5 sm:px-6">
        <ChoiceOrOwn
          idPrefix="question"
          name="question"
          legend="Your question"
          options={starter.map(asChoice)}
          moreOptions={more.map(asChoice)}
          moreLabel={`${more.length} more questions from the library`}
          ownLabel="In my own words"
          ownHint={
            <>
              Between {QUESTION_MIN_CHARS} and {QUESTION_MAX_CHARS} characters, with no contact details. Nobody who
              answers sees your name, but a question in your own words can give you away to someone who knows how you
              put things.
            </>
          }
          textName="questionText"
          textLabel="Your question, in your words"
          min={QUESTION_MIN_CHARS}
          max={QUESTION_MAX_CHARS}
        />
      </Sheet>

      <Sheet className="mb-6 px-4 py-5 sm:px-6">
        <WhoMayAnswerFields
          defaultMinAge={range.minAge}
          defaultMaxAge={range.maxAge}
          youngest={MIN_AGE}
          intentOptions={INTENTS.map((intent) => ({ value: intent, label: INTENT_LABELS[intent] }))}
          languagesInWords={orList(member.languages)}
          homeState={member.homeState}
          initialSentence={eligibleSentence(eligible)}
        />
        <p className="pencil mt-5">
          Caste, religion and salary can never be conditions: there is nowhere to store them. Whatever you chose about
          who must never see you (your college, your employer, your home state, the people on your avoid list) always
          applies as well.
        </p>
      </Sheet>

      <Sheet className="px-4 py-5 sm:px-6">
        <StubPreview
          plain={plainStub ?? ""}
          withLanguages={stubWithLanguages ?? ""}
          hasLanguages={member.languages.length > 0}
        />
      </Sheet>

      <p className="pencil mt-6">
        You can close your question at any time, but it cannot be changed once it is posted.
      </p>
    </StayingForm>
  );
}

/** What she sees when she cannot ask right now: the server's reason, and the way to what is in the way. */
function NotYet({ message, questions }: { message: string; questions: readonly MyQuestion[] }) {
  const { current } = splitQuestions(questions);
  return (
    <div className="space-y-4">
      <Notice>{message}</Notice>
      {current ? (
        <ButtonLink href={`/question/${current.questionId}`} variant="line">
          Go to your question
        </ButtonLink>
      ) : (
        <ButtonLink href="/home" variant="line">
          Back to home
        </ButtonLink>
      )}
    </div>
  );
}
