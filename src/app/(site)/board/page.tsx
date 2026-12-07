import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Blank, Highlight, Simulated } from "@/components/ui/Marks";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { DEMO_MODE } from "@/config/demo";
import { cityName } from "@/config/options";
import {
  ALLOWANCE_MAX,
  ALLOWANCE_MIN,
  ANSWERS_PER_QUESTION,
  INTRODUCTION_FEE_INR,
  PUBLIC_COUNT_STEP,
  PUBLIC_MONEY_STEP_INR,
  REPORT_PERIODS_DAYS,
  WEEK_DAYS,
} from "@/config/rules";
import { roughValue } from "@/lib/rough";
import { askersForWhatIf, startingRatio } from "@/lib/what-if";
import { getBoard, type Board, type BoardMoney, type PeriodStats, type TypicalAnswerer } from "@/server/board";
import { boardContext } from "@/server/context";
import type { CityNumbers } from "@/server/places";

import {
  BOARD_CITY,
  NOTHING_YET,
  count,
  hoursInWords,
  medianCount,
  percentInWords,
  perAnswerInWords,
  periodIsEmpty,
  plural,
  ratioInWords,
  roughInWords,
  roughRupeesInWords,
  rupeesInWords,
  sentenceStart,
} from "./figures";
import { WhatIf } from "./WhatIf";

export const metadata: Metadata = { title: "The numbers" };

const CITY = cityName(BOARD_CITY);
const [SHORT_DAYS, LONG_DAYS] = REPORT_PERIODS_DAYS;

/**
 * The Board: the city's real numbers, public before anyone signs up.
 *
 * Someone deciding whether to join should see how lopsided the city is, how
 * many answers are read and how long that takes, and what the man in the
 * middle actually gets, before giving an email address. Every figure is
 * counted from the database for a stated past period (src/server/board.ts);
 * the only arithmetic on the page is the what-if at the end, and it says so.
 */
export default function BoardPage() {
  return (
    <>
      <PageTitle title="The numbers">
        What happened in {CITY} in the last {SHORT_DAYS} and {LONG_DAYS} days, counted from the record. These are
        counts of the past, not promises.
      </PageTitle>
      {DEMO_MODE ? (
        <p className="mb-6 max-w-[38rem] text-ink-soft">
          <Simulated>Invented city</Simulated> This deployment is a demonstration, so the city and everyone in it are
          invented. The figures are still counted from its records, the same way a live city&apos;s would be.
        </p>
      ) : null}

      <Suspense fallback={<SheetSkeleton lines={8} />}>
        <BoardSheets />
      </Suspense>

      <p className="mt-10 max-w-[38rem]">
        Why the rules are what they are, and what would prove them wrong:{" "}
        <Link href="/why" className="link">
          why it works this way
        </Link>
        . What is kept about members, and for how long:{" "}
        <Link href="/legal/privacy" className="link">
          privacy
        </Link>
        .
      </p>
    </>
  );
}

async function BoardSheets() {
  const { db, now } = await boardContext();
  const board = await getBoard(db, BOARD_CITY, now);
  const { week, month } = board.periods;

  return (
    <div className="space-y-6">
      <Ratio board={board} />
      <Turns numbers={board.numbers} />
      <Answers week={week} month={month} />
      <TypicalMonth typical={board.typicalAnswerer} days={month.days} />
      <Money money={board.money} days={month.days} />
      <Sheet className="px-4 py-5 sm:px-6">
        <h2 className="text-[1.25rem]">What if the city were different</h2>
        <p className="mt-1 text-ink-soft">
          Move the two numbers to see what the same rules would give the people who answer.
        </p>
        <div className="mt-5">
          <WhatIf
            cityName={board.cityName}
            askers={askersForWhatIf(roughValue(board.numbers.askers))}
            askersAreTheCity={board.numbers.askers > 0}
            cityRatioInWords={ratioInWords(board.answerersPerAsker)}
            startRatio={startingRatio(board.answerersPerAsker)}
            introductionsPerAnswer={month.introductionsPerAnswer}
            rateDays={month.days}
          />
        </div>
      </Sheet>
    </div>
  );
}

/** The ratio first and largest: the fact that decides how much attention the larger side can expect. */
function Ratio({ board }: { board: Board }) {
  const { askers, admittedAnswerers, waitingAnswerers } = board.numbers;

  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <h2 className="text-[1.25rem]">Answerers for every asker</h2>
      {board.answerersPerAsker === null ? (
        <p className="mt-2">
          Nothing yet: nobody in {board.cityName} can ask a question at the moment, so there is no ratio to show.
        </p>
      ) : (
        <>
          <p className="mt-4 font-serif text-[3rem] leading-none sm:text-[3.5rem]">
            <Highlight>{ratioInWords(board.answerersPerAsker)}</Highlight>
          </p>
          <p className="mt-3">
            Counting everyone in {board.cityName} who answers, whether they have a place or are waiting for one.
          </p>
        </>
      )}
      <p className="pencil mt-2 max-w-[36rem]">
        Other dating products keep this number to themselves. It decides how much attention anyone on the larger side
        can expect, so it comes first here.
      </p>
      <ul className="mt-4 space-y-1">
        <li>
          <Blank>{roughInWords(askers, "no")}</Blank> askers
        </li>
        <li>
          <Blank>{roughInWords(admittedAnswerers, "no")}</Blank> answerers with a place
        </li>
        <li>
          <Blank>{roughInWords(waitingAnswerers, "no")}</Blank> answerers waiting for a place
        </li>
      </ul>
      <p className="pencil mt-2 max-w-[36rem]">
        People are counted to the nearest {PUBLIC_COUNT_STEP}, and the ratio is worked out from those counts, so that
        nobody can watch this page to see one person join, pause or leave.
      </p>
    </Sheet>
  );
}

/** How the week's questions become everyone's equal turn. */
function Turns({ numbers }: { numbers: CityNumbers }) {
  const { questionsThisWeek, capacity, admittedAnswerers, allowance } = numbers;

  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <h2 className="text-[1.25rem]">This week&apos;s turns</h2>
      {questionsThisWeek === 0 ? (
        <p className="mt-2">
          No questions were asked in the last {WEEK_DAYS} days, so nothing has made room for answers this week.
        </p>
      ) : (
        <p className="mt-2">
          In the last {WEEK_DAYS} days, <Blank>{count(questionsThisWeek)}</Blank>{" "}
          {plural(questionsThisWeek, "question was", "questions were")} asked. Each takes up to {ANSWERS_PER_QUESTION}{" "}
          answers, so together they make room for <Blank>{count(capacity)}</Blank> answers this week.
        </p>
      )}
      {admittedAnswerers === 0 ? (
        <p className="mt-2">Nobody has a place to answer yet, so there is no allowance to share out.</p>
      ) : questionsThisWeek === 0 ? (
        <p className="mt-2">
          Each answerer with a place (<Blank>{roughInWords(admittedAnswerers)}</Blank> of them) keeps the smallest
          allowance, <Blank>{allowance}</Blank> {plural(allowance, "answer")}, for when a question comes.
        </p>
      ) : (
        <p className="mt-2">
          Shared equally among the answerers with a place (<Blank>{roughInWords(admittedAnswerers)}</Blank> of them),
          and rounded up, that gives each of them <Blank>{allowance}</Blank> {plural(allowance, "answer")} this week.
          It is never fewer than {ALLOWANCE_MIN} or more than {ALLOWANCE_MAX}.
        </p>
      )}
      <p className="pencil mt-2">
        Nothing can be bought that changes it: there are no boosts, no paid priority and no subscriptions.
      </p>
    </Sheet>
  );
}

/**
 * One row of the table: what it counts, and how to say it for one period.
 * Questions are exact; the counts of what people did are rough (see figures.ts).
 */
const ANSWER_ROWS: { label: string; value: (period: PeriodStats) => string }[] = [
  { label: "Questions asked", value: (period) => count(period.questions) },
  { label: "Answers written", value: (period) => roughInWords(period.answers) },
  { label: "Share of answers read", value: (period) => percentInWords(period.shareRead) },
  { label: "Typical wait for a read", value: (period) => hoursInWords(period.medianHoursToRead) },
  { label: "Introductions", value: (period) => roughInWords(period.introductions) },
  { label: "Introductions said yes to", value: (period) => roughInWords(period.saidYes) },
  { label: "First meetings", value: (period) => roughInWords(period.firstMeetings) },
  { label: "Answers leading to an introduction", value: (period) => perAnswerInWords(period.introductionsPerAnswer) },
];

/** The week and the month side by side. */
function Answers({ week, month }: { week: PeriodStats; month: PeriodStats }) {
  const periods = [week, month];

  if (periods.every(periodIsEmpty)) {
    return (
      <Sheet className="px-4 py-5 sm:px-6">
        <h2 className="text-[1.25rem]">What happened to answers</h2>
        <p className="mt-2">Nothing yet: no questions, answers or introductions in the last {month.days} days.</p>
      </Sheet>
    );
  }

  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <h2 className="text-[1.25rem]">What happened to answers</h2>
      <table className="mt-3 w-full text-left">
        <caption className="sr-only">
          Questions, answers and introductions in {CITY}, in the last {week.days} days and the last {month.days} days
        </caption>
        <thead>
          <tr className="border-b border-rule">
            <th scope="col" className="py-2 pr-3 font-normal">
              <span className="sr-only">Figure</span>
            </th>
            {periods.map((period) => (
              <th key={period.days} scope="col" className="py-2 pl-3 text-right text-[0.875rem] font-medium">
                Last {period.days} days
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-rule-faint">
          {ANSWER_ROWS.map((row) => (
            <tr key={row.label}>
              <th scope="row" className="py-2 pr-3 font-normal">
                {row.label}
              </th>
              {periods.map((period) => (
                <td key={period.days} className="py-2 pl-3 text-right tabular-nums">
                  {periodIsEmpty(period) ? NOTHING_YET : row.value(period)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pencil mt-3 max-w-[36rem]">
        Each figure counts what began in the period, so the last {week.days} days are part of the last {month.days}.
        The typical wait is the median: half of the answers that were read were read sooner, and half later. A first
        meeting is counted when either of the two says they met.
      </p>
      <p className="pencil mt-2 max-w-[36rem]">
        Questions are counted up to now. Everything else is counted up to the end of yesterday, India time, and rounded
        to the nearest {PUBLIC_COUNT_STEP}, with anything from 1 to {PUBLIC_COUNT_STEP - 1} shown as fewer than{" "}
        {PUBLIC_COUNT_STEP}. An exact count that anyone can look at again and again would show the moment one person
        read an answer or said yes.
      </p>
    </Sheet>
  );
}

/** The answerer in the middle, because the middle is where a newcomer is most likely to land. */
function TypicalMonth({ typical, days }: { typical: TypicalAnswerer; days: number }) {
  const share = typical.shareWithAnIntroduction;

  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <h2 className="text-[1.25rem]">A typical answerer&apos;s month</h2>
      {typical.answersWritten === null ? (
        <p className="mt-2">
          Nothing yet: nobody in {CITY} has a place to answer, so there is no typical month to describe.
        </p>
      ) : (
        <>
          <p className="mt-2">
            The answerer in the middle of {CITY} wrote {medianCount(typical.answersWritten, "answer")} in the {days}{" "}
            days to the end of yesterday, had {medianCount(typical.answersRead ?? 0, "answer")} read and received{" "}
            {medianCount(typical.introductions ?? 0, "introduction")}.
          </p>
          {share === null ? null : share <= 0 ? (
            <p className="mt-2">No answerer with a place had an introduction in that time.</p>
          ) : share >= 1 ? (
            <p className="mt-2">Every answerer with a place had at least one introduction in that time.</p>
          ) : (
            <p className="mt-2">
              <Blank>{percentInWords(share)}</Blank> of answerers with a place had at least one introduction in that
              time.
            </p>
          )}
        </>
      )}
      <p className="pencil mt-2 max-w-[36rem]">
        This is the median, the person in the middle, not the luckiest one: it is the month a newcomer is most likely
        to have. Everyone with a place is counted, including those who wrote nothing.
      </p>
    </Sheet>
  );
}

/** Money taken, and given back, for the longer period. */
function Money({ money, days }: { money: BoardMoney; days: number }) {
  const saidYes = money.introductionsFree + money.introductionsPaid;

  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-[1.25rem]">Money in the last {days} days</h2>
        <Simulated>Test payments</Simulated>
      </div>
      {saidYes === 0 && money.paidInr === 0 ? (
        <p className="mt-2">Nothing yet: no introduction was said yes to, and nothing was charged.</p>
      ) : (
        <>
          <p className="mt-2">
            <Blank>{sentenceStart(roughInWords(saidYes, "no"))}</Blank> introductions were said yes to.{" "}
            <Blank>{sentenceStart(roughInWords(money.introductionsFree))}</Blank> cost nothing (a first introduction, or
            the yearly waiver), and <Blank>{roughInWords(money.introductionsPaid)}</Blank> were paid for.
          </p>
          <p className="mt-2">
            <Blank>{sentenceStart(roughRupeesInWords(money.paidInr))}</Blank> was taken and{" "}
            <Blank>{roughRupeesInWords(money.refundedInr)}</Blank> refunded, so{" "}
            <Blank>{roughRupeesInWords(money.keptInr)}</Blank> was kept.
          </p>
        </>
      )}
      <p className="pencil mt-2 max-w-[36rem]">
        The only charge is {rupeesInWords(INTRODUCTION_FEE_INR)}, when an answerer says yes to an introduction. No
        payment provider is connected: these are entries in a test ledger, and no money moved.
      </p>
      <p className="pencil mt-2 max-w-[36rem]">
        Counted up to the end of yesterday, India time. Introductions are rounded to the nearest {PUBLIC_COUNT_STEP}{" "}
        and money to the nearest {rupeesInWords(PUBLIC_MONEY_STEP_INR)}, so that no single fee, or its refund, can be
        picked out.
      </p>
    </Sheet>
  );
}
