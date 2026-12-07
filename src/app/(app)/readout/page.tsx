import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ButtonLink } from "@/components/ui/Button";
import { Blank, Notice } from "@/components/ui/Marks";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { cityName } from "@/config/options";
import { TAG_SUPPRESSION_MIN } from "@/config/rules";
import { myAnswers } from "@/server/answers";
import { memberContext } from "@/server/context";
import { getReadout, type Readout } from "@/server/readout";

import { noun } from "../answer/answer-logic";

import { luckLine, periodSummaries, tagLines, type LuckLine, type PeriodSummary, type TagLine } from "./readout-logic";

export const metadata: Metadata = { title: "Readout" };

/**
 * The Readout: an answerer's private account of what happened to his answers.
 *
 * On most apps a man who hears nothing cannot tell bad luck from a bad sign.
 * Here he sees his own numbers for each period, how often chance alone leaves
 * someone with no introduction, and how readers described his answers once
 * enough of them have. There is no score, no rank and nothing about anyone
 * else's answers.
 */
export default function ReadoutPage() {
  return (
    <>
      <PageTitle title="Your Readout">
        What happened to your answers, counted from the record. Nobody else can see this page.
      </PageTitle>
      <Suspense fallback={<SheetSkeleton />}>
        <ReadoutSheets />
      </Suspense>
    </>
  );
}

async function ReadoutSheets() {
  const { db, member, now } = await memberContext();
  const readout = await getReadout(db, member.userId, now);
  if (readout === null) {
    return (
      <div className="space-y-4">
        <Notice>
          There is no Readout for you at the moment. It reports on the answers written by members who answer questions.
        </Notice>
        <ButtonLink href="/home" variant="line">
          Back to home
        </ButtonLink>
      </div>
    );
  }

  const answers = await myAnswers(db, member.userId, now);
  const periods = periodSummaries(readout, answers, now);
  const luck = luckLine(readout.luck);

  return (
    <div className="space-y-6">
      <Standing place={readout.place} allowance={readout.allowance} />
      {periods.map((period) => (
        <PeriodSheet key={period.days} period={period} />
      ))}
      {luck !== null ? <LuckSheet luck={luck} city={cityName(member.city)} /> : null}
      <TagsSheet tags={tagLines(readout.tags)} />
      <p className="pencil">
        This is not a score, and it is never shown to anyone else. The city&apos;s own numbers, including a typical
        answerer&apos;s month, are on the{" "}
        <Link href="/board" className="link">
          Board
        </Link>
        .
      </p>
    </div>
  );
}

/** Where he stands this week: his place, or his allowance. */
function Standing({ place, allowance }: Pick<Readout, "place" | "allowance">) {
  if (!place.admitted) {
    return (
      <p>
        {place.position !== null ? (
          <>
            You are waiting for a place: number <Blank>{place.position}</Blank> in the queue.
          </>
        ) : (
          <>You are waiting for a place.</>
        )}{" "}
        This page fills in once you start answering.
      </p>
    );
  }
  return (
    <p>
      This week&apos;s allowance is <Blank>{allowance.perWeek}</Blank> {noun(allowance.perWeek, "answer")}, and you
      have used <Blank>{allowance.usedThisWeek}</Blank>.
    </p>
  );
}

function PeriodSheet({ period }: { period: PeriodSummary }) {
  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <h2 className="text-[1.25rem]">The last {period.days} days</h2>
      <p className="mt-2">
        You wrote <Blank>{period.written}</Blank> {noun(period.written, "answer")}.
      </p>
      {period.takenBack > 0 ? (
        <p className="mt-1">
          You took <Blank>{period.takenBack}</Blank> of them back.
        </p>
      ) : null}
      {period.written > period.takenBack ? (
        <p className="mt-1">
          {period.takenBack > 0 ? "Of the rest" : "Of those"}, <Blank>{period.read}</Blank>{" "}
          {noun(period.read, "has", "have")} been read, <Blank>{period.notReadInTime}</Blank>{" "}
          {noun(period.notReadInTime, "was", "were")} not read in time and <Blank>{period.waiting}</Blank>{" "}
          {noun(period.waiting, "is", "are")} still waiting to be read.
        </p>
      ) : null}
      <p className="mt-1">
        <Blank>{period.introductions}</Blank> {noun(period.introductions, "introduction was", "introductions were")}{" "}
        made to you in these days.
      </p>
    </Sheet>
  );
}

/** How often chance alone leaves someone with no introduction, at the city's own rate. */
function LuckSheet({ luck, city }: { luck: LuckLine; city: string }) {
  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <h2 className="text-[1.25rem]">Luck, in numbers</h2>
      {luck.kind === "none_in_city" ? (
        <p className="mt-2">
          In the last {luck.days} days no answer in {city} led to an introduction.
        </p>
      ) : (
        <p className="mt-2">
          Across {city} in the last {luck.days} days, about <Blank>{luck.rate}</Blank> answers led to an introduction.
          At that rate, <Blank>{luck.share}</Blank>
          {luck.everyone ? "" : " people"} who wrote <Blank>{luck.answers}</Blank> {noun(luck.answers, "answer")}, as
          you did, would have had none, by chance alone.
        </p>
      )}
    </Sheet>
  );
}

/** Readers' one-tap tags, added up, or why nothing shows yet. Tags are readers' marks, so they are in red pen. */
function TagsSheet({ tags }: { tags: TagLine[] | null }) {
  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <h2 className="text-[1.25rem]">How readers described your answers</h2>
      {tags === null ? (
        <p className="mt-2">
          Nothing shows here until {TAG_SUPPRESSION_MIN} different readers have tagged your answers. With fewer, you
          could work out which reader said what, so their tags stay private until then. After that they are added{" "}
          {TAG_SUPPRESSION_MIN} readers at a time, for the same reason.
        </p>
      ) : tags.length === 0 ? (
        <p className="mt-2">No tags yet.</p>
      ) : (
        <>
          <p className="pencil mt-1">
            A reader can mark an answer with one-tap tags. These are added up {TAG_SUPPRESSION_MIN} readers at a time:
            the newest tags appear only once {TAG_SUPPRESSION_MIN} different readers have tagged since the last ones
            did, so that no one reader&apos;s tags can be picked out.
          </p>
          <ul className="mt-3 space-y-1">
            {tags.map((tag) => (
              <li key={tag.tag}>
                <span className="font-serif italic text-mark">{tag.label}</span> on <Blank>{tag.count}</Blank>{" "}
                {noun(tag.count, "answer")}
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}
