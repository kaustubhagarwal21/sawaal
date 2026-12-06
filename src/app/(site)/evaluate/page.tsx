import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { ButtonLink, type ButtonVariant } from "@/components/ui/Button";
import { Notice, Simulated } from "@/components/ui/Marks";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { APP_NAME } from "@/config/brand";
import { DEMO_MODE, FOUNDER_KEY } from "@/config/demo";
import {
  ANSWERS_PER_QUESTION,
  DEMO_STEP_HOURS,
  FIRST_INTRODUCTION_FREE,
  INTRODUCTION_FEE_INR,
  MAX_INTRODUCTIONS_PER_QUESTION,
  RESPONSE_WINDOW_HOURS,
} from "@/config/rules";
import { EVALUATORS, type EvaluatorPersona } from "@/demo/personas";
import { listInWords } from "@/lib/stub";
import { signInAsPersonaAction } from "@/server/auth/actions";

export const metadata: Metadata = { title: "A five-minute route" };

/** The three accounts offered after the main route, in the order they are worth opening. */
const MORE_TO_SEE = ["meera", "imran", "vikram"];

const moreToSee = MORE_TO_SEE.map((key) => EVALUATORS.find((persona) => persona.key === key)).filter(
  (persona): persona is EvaluatorPersona => persona !== undefined,
);

/**
 * A guide for one reviewer trying the demonstration alone: the whole loop,
 * from both sides, in the order it happens, with a one-tap sign-in wherever
 * a step needs a different person. It also says plainly what is simulated.
 */
export default function EvaluatePage() {
  if (!DEMO_MODE) {
    return (
      <div>
        <PageTitle title="A five-minute route">A guide to the demonstration of {APP_NAME}.</PageTitle>
        <Notice>The demonstration is switched off on this deployment, so there is no route to follow here.</Notice>
        <p className="mt-6">
          <Link href="/" className="link">
            Go to the front page
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <PageTitle title="A five-minute route">
        For one reviewer, alone: the whole loop from both sides, in the order it happens. Where a step needs a
        different person, its button signs you in as them.
      </PageTitle>

      <Sheet>
        <ol className="divide-y divide-rule">
          <Step number={1} title="Start on the front page">
            <p>
              Its first line, Seen by 0 people, is what a new member is told first: nobody is listed, so nobody can see
              her until she chooses someone. Under the three doors, the city&apos;s own numbers are published before
              anyone signs up.
            </p>
            <p className="mt-3">
              <ButtonLink href="/" variant="quiet">
                Open the front page
              </ButtonLink>
            </p>
          </Step>

          <Step number={2} title="Ask, as Ananya">
            <p>
              She has just joined, and nobody can see her. Choose a question from the library, look at the stub, which
              is all that anyone answering will learn about her, and press Post my question.
            </p>
            <SignInAs persona="ananya" variant="ink">
              Sign in as Ananya
            </SignInAs>
          </Step>

          <Step number={3} title="Let an evening pass">
            <p>
              Press Let an evening pass in the demo bar at the top of the screen. The clock moves on {DEMO_STEP_HOURS}{" "}
              hours and the answers arrive, up to {ANSWERS_PER_QUESTION} of them.
            </p>
            <p className="mt-2">
              The mix is deliberate: two answers are generic and one of those is marked pasted in, one runs on too
              long and one is funny, while the rest name a person, a place or a moment. They are there so that you can
              see what the labels and the tags are for.
            </p>
          </Step>

          <Step number={4} title="Introduce herself to one, then open Seen by">
            <p>
              Tag a few answers, open the profile of the writer you like best and press Introduce myself. She can
              introduce herself to at most {MAX_INTRODUCTIONS_PER_QUESTION} people for each question. Then open Seen
              by: it now lists one person, why he can see her and since when.
            </p>
          </Step>

          <Step number={5} title="Withdraw">
            <p>
              On Seen by, press Withdraw the introduction. His view of her profile ends at once, and Seen by is back to
              0.
            </p>
          </Step>

          <Step number={6} title="Answer, as Rohit">
            <p>
              He has a place, one answer left this week and nobody to browse. Choose a question and answer it as he
              would, with something specific from his own life: a place, a person, a number. Press Send my answer, then
              let an evening pass.
            </p>
            <p className="mt-2">
              His answer is marked read, and he is never told whether it was kept or passed. When the person who asked
              introduces herself, a notice at the top of his home screen leads to the introduction, and he has{" "}
              {RESPONSE_WINDOW_HOURS} hours to respond: say yes.{" "}
              {FIRST_INTRODUCTION_FREE
                ? "His first introduction is free."
                : `Saying yes costs Rs ${INTRODUCTION_FEE_INR}, in test money.`}
            </p>
            <p className="pencil mt-2">
              Some of the invented askers introduce themselves to an answer like that and some only read it, as in
              life. If nobody does, his Readout shows what happened, and Imran, below, has an introduction waiting.
            </p>
            <SignInAs persona="rohit">Sign in as Rohit</SignInAs>
          </Step>

          <Step number={7} title="Open the Books, as the founder">
            <p>
              What the pilot costs and earns, the one number that would end it, the reports waiting for review and the
              consent log.
            </p>
            <SignInAs persona={FOUNDER_KEY}>Sign in as the founder</SignInAs>
          </Step>
        </ol>
      </Sheet>

      <section aria-labelledby="more-to-see" className="mt-10">
        <h2 id="more-to-see" className="mb-3 text-[1.5rem]">
          More to see
        </h2>
        <Sheet>
          <ul className="divide-y divide-rule">
            {moreToSee.map((persona) => (
              <li key={persona.key} className="px-4 py-4 sm:px-6">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-ink">{persona.firstName}</span>
                  <Simulated>Demo persona</Simulated>
                </p>
                <p className="mt-1 text-ink-soft">{persona.shows}</p>
                <SignInAs persona={persona.key}>Sign in as {persona.firstName}</SignInAs>
              </li>
            ))}
          </ul>
        </Sheet>
      </section>

      <section aria-labelledby="simulated" className="mt-10">
        <h2 id="simulated" className="mb-3 text-[1.5rem]">
          What is simulated
        </h2>
        <ul className="max-w-[36rem] list-disc space-y-2 pl-5 marker:text-graphite">
          <li>Identity and degree checks. Every verified mark in the demo is a stand-in.</li>
          <li>
            The eLitmus record lookup. A table of invented records stands in for eLitmus&apos;s own, and the one-time
            code is shown on the screen instead of being emailed.
          </li>
          <li>
            Payments. A test ledger records each charge of Rs {INTRODUCTION_FEE_INR} and each refund, and no money
            moves.
          </li>
          <li>Email. Notices are written to an outbox inside the app and never sent.</li>
          <li>
            Every other member. The city and everyone in it are invented, and the people who answer, read and reply
            follow a script.
          </li>
        </ul>
        <p className="mt-4 max-w-[36rem]">
          The demonstration is shared: anyone trying it at the same time moves the same clock. Reset the demo, in the
          demo bar, puts {listInWords(EVALUATORS.map((persona) => persona.firstName))} back as they started. The clock
          itself never moves back.
        </p>
      </section>

      <p className="pencil mt-10 max-w-[36rem]">
        On an iPhone, open {APP_NAME} in Safari and tap Share, then Add to Home Screen, to keep it on your home screen
        like an app.
      </p>
    </div>
  );
}

/** One step of the route: a real sequence, so it carries its number. */
function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 px-4 py-5 sm:px-6">
      <span className="font-serif text-[1.5rem] leading-7 text-ink" aria-hidden="true">
        {number}
      </span>
      <div className="text-ink-soft">
        <h2 className="mb-1 text-[1.1875rem] leading-7 text-ink">{title}</h2>
        {children}
      </div>
    </li>
  );
}

/** One tap to become the person a step needs: the same door as on the front page. */
function SignInAs({
  persona,
  variant = "line",
  children,
}: {
  persona: string;
  variant?: ButtonVariant;
  children: ReactNode;
}) {
  return (
    <form action={signInAsPersonaAction} className="mt-3">
      <input type="hidden" name="persona" value={persona} />
      <SubmitButton variant={variant} pendingLabel="Signing in" className="w-full sm:w-auto">
        {children}
      </SubmitButton>
    </form>
  );
}
