import Link from "next/link";
import { Suspense } from "react";

import { Blank, MarginNote, Notice, Simulated, Stamp, Tick } from "@/components/ui/Marks";
import { MarginRow, Sheet, Written } from "@/components/ui/Paper";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { APP_NAME, TAGLINE, TAGLINE_ENGLISH } from "@/config/brand";
import { DEMO_MODE } from "@/config/demo";
import { ANSWERS_PER_QUESTION } from "@/config/rules";
import { signInAsPersonaAction } from "@/server/auth/actions";
import { getCurrentUser } from "@/server/auth/current-user";

import { DELETED_FLAG } from "../(app)/account/delete-phrase";
import { BoardStrip } from "./board/BoardStrip";

/**
 * The front page. It opens on the sentence every new member reads first,
 * because that sentence is the product: nobody is listed.
 */
export default function LandingPage(props: PageProps<"/">) {
  return (
    <div>
      <Suspense fallback={null}>
        <AccountDeleted searchParams={props.searchParams} />
      </Suspense>
      <h1 className="text-[2.75rem] leading-[1.05] sm:text-[3.75rem]">
        Seen by <Blank>0</Blank> people
      </h1>
      <p className="mt-5 max-w-[34rem] text-[1.125rem] text-ink-soft">
        That is the first screen of every new member. On {APP_NAME} nobody is listed. There is no feed, no search and
        nothing to swipe. She asks one question, a few verified people answer without knowing who asked, and she
        chooses who gets to meet her.
      </p>
      <p className="mt-3 font-serif text-[1.0625rem] italic text-ink-soft" lang="hi-Latn">
        {TAGLINE} <span className="not-italic text-graphite">({TAGLINE_ENGLISH})</span>
      </p>

      {DEMO_MODE ? <Doors /> : null}

      <BoardStrip />

      <h2 className="mb-3 mt-12 text-[1.5rem]">What each of them sees</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Sheet className="px-4 py-4">
          <p className="pencil">What he is shown before he answers</p>
          <Written className="mt-2">A woman, 24-27, in Bengaluru.</Written>
          <p className="pencil mt-3">
            No name, no photo, no employer, no college. He writes to the question, not to a face.
          </p>
        </Sheet>
        <Sheet className="px-4 py-4">
          <p className="pencil">What she is shown</p>
          <Written className="mt-2">Up to {ANSWERS_PER_QUESTION} answers, words first.</Written>
          <p className="pencil mt-3">
            Then, if she likes, the full profile of anyone who wrote to her. Nothing expires on her.
          </p>
        </Sheet>
      </div>

      <Sheet className="mt-4">
        <div className="border-b border-rule px-4 py-4 sm:px-6">
          <p className="pencil mb-1">Her question</p>
          <Written className="text-[1.25rem] leading-8">
            What is the kindest thing someone did for you in your first month in this city?
          </Written>
        </div>
        <ol className="divide-y divide-rule">
          <MarginRow
            as="li"
            margin={
              <>
                <Tick />
                <MarginNote>specific</MarginNote>
              </>
            }
          >
            <p className="text-[0.9375rem] font-medium">
              Karthik, 27 <Stamp>degree checked</Stamp>
            </p>
            <Written ruled className="mt-1 pr-4">
              My PG owner in BTM saw me eating biscuits for dinner three nights running and started leaving a plate of
              rice and rasam outside my door. She never mentioned it. I still take her Mysore pak on Ugadi.
            </Written>
          </MarginRow>
          <MarginRow as="li">
            <p className="text-[0.9375rem] font-medium">
              Arjun, 29 <Simulated>pasted in</Simulated>
            </p>
            <Written ruled className="mt-1 pr-4">
              Moving to a new city is always challenging, but the people here are very helpful and welcoming. I
              believe kindness is very important in life.
            </Written>
          </MarginRow>
        </ol>
        <p className="pencil border-t border-rule px-4 py-3 sm:px-6">
          The red marks are hers. He is only ever told that his answer was read.
        </p>
      </Sheet>

      <h2 className="mb-3 mt-12 text-[1.5rem]">The four steps</h2>
      <ol className="space-y-4">
        <Step number={1} title="She asks one question.">
          From a short library of questions that are hard to answer with a platitude, or in her own words. She sets who
          may answer. Caste, religion and salary can never be filters: the product has nowhere to store them.
        </Step>
        <Step number={2} title="A few verified people answer, unseen.">
          Every answerer in the city gets the same number of answers a week, worked out from how many questions were
          actually asked. Nothing can be bought that changes who is read.
        </Step>
        <Step number={3} title="She reads, and decides.">
          Keep, pass, or ask one follow-up. There is no timer on her. He sees only that his answer was read.
        </Step>
        <Step number={4} title="She introduces herself to the ones she chooses.">
          Only then can he see her, a little at first and the rest when he says yes. She can take it back at any time.
        </Step>
      </ol>

      <p className="mt-10 max-w-[36rem]">
        The city&apos;s real numbers are public before anyone signs up, including how many answerers there are for
        every asker and how long a typical answer waits to be read:{" "}
        <Link href="/board" className="link">
          see the numbers
        </Link>
        . Every decision behind the product, the evidence for it and what would prove it wrong is written down:{" "}
        <Link href="/why" className="link">
          why it works this way
        </Link>
        .
      </p>
    </div>
  );
}

/**
 * Deleting an account ends on this page, signed out, with a flag in the
 * address (see `AFTER_DELETION`). The flag says nothing about who it was, so
 * the page only confirms that it is done. Someone signed in who opens the
 * same address is told nothing: it cannot be about them.
 */
async function AccountDeleted({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const flag = (await searchParams)[DELETED_FLAG.name];
  if (flag !== DELETED_FLAG.value) return null;
  if (await getCurrentUser()) return null;

  return (
    <div className="mb-8">
      <Notice>
        Your account has been deleted, and you are signed out. The few records a deletion leaves, each stripped of your
        identity, are listed on the{" "}
        <Link href="/legal/privacy" className="link">
          privacy page
        </Link>
        .
      </Notice>
    </div>
  );
}

/** The three one-click ways in, for someone trying the demo alone. */
function Doors() {
  return (
    <section aria-labelledby="doors" className="mt-9">
      <h2 id="doors" className="mb-3 text-[1.5rem]">
        Try it now, as someone
      </h2>
      <Sheet>
        <ul className="divide-y divide-rule">
          <Door persona="ananya" action="Ask, as Ananya">
            She joined a minute ago and nobody can see her. Post a question and read what comes back.
          </Door>
          <Door persona="rohit" action="Answer, as Rohit">
            He has one answer to give this week and nobody to browse. Write it and see what he is told.
          </Door>
          <Door persona="founder" action="Open the books">
            What the pilot costs, what it earns, and the one number that would end it.
          </Door>
        </ul>
        <p className="pencil border-t border-rule px-4 py-3 sm:px-6">
          These are invented demo personas, and the rest of the city is invented too.{" "}
          <Link href="/evaluate" className="link">
            A five-minute route through the demo
          </Link>{" "}
          and{" "}
          <Link href="/login" className="link">
            more ways to sign in
          </Link>
          .
        </p>
      </Sheet>
    </section>
  );
}

function Door({ persona, action, children }: { persona: string; action: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
      <p className="max-w-[24rem] text-ink-soft">{children}</p>
      <form action={signInAsPersonaAction} className="shrink-0">
        <input type="hidden" name="persona" value={persona} />
        <SubmitButton pendingLabel="Signing in" className="w-full sm:w-auto">
          {action}
        </SubmitButton>
      </form>
    </li>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2">
      <span className="font-serif text-[1.5rem] leading-7 text-ink" aria-hidden="true">
        {number}
      </span>
      <div>
        <h3 className="text-[1.1875rem] leading-7">{title}</h3>
        <p className="mt-1 max-w-[34rem] text-ink-soft">{children}</p>
      </div>
    </li>
  );
}
