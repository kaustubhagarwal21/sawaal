import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { Blank, Highlight, MarginNote, Notice, Simulated } from "@/components/ui/Marks";
import { MarginRow, PageTitle, Sheet, Written } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { DEMO_MODE } from "@/config/demo";
import { cityName } from "@/config/options";
import {
  EMPLOYERS_LEFT_OUT,
  GO_NO_GO_MEASURE,
  MARKET_DEFAULTS,
  PILOT_CITY,
  PILOT_COST_INR,
  PILOT_COSTS,
  PILOT_DAYS,
  REVENUE_FACTORS,
  REVENUE_PLAINLY,
  ROUTES_TO_MONEY,
  SCENARIO_NAMES,
  STOP_RULE_MEASURE,
  grouped,
  hypothesisFor,
  inr,
  lakh,
  percent,
  revenueFor,
  thresholdInWords,
  type RevenueFactor,
  type Scenario,
} from "@/content/books";
import { getBooks, type FunnelStep, type LedgerPeriod, type Money, type PilotMeasure } from "@/server/books";
import { founderContext } from "@/server/context";

import { MarketModel } from "./MarketModel";
import { ReachCalculator } from "./ReachCalculator";

export const metadata: Metadata = { title: "The Books" };

/**
 * The Books: the founder reading his own work.
 *
 * From the top: the one number that decides the pilot, the measures it is
 * judged on (a red mark in the margin only where one is on the wrong side
 * of its line), how far people got, the money, what the pilot costs and can
 * earn, and two calculators for the arithmetic behind the plan.
 */
export default function BooksPage() {
  return (
    <>
      <PageTitle title="The Books">What the pilot costs, what it earns, and the one number that would end it.</PageTitle>
      <Suspense fallback={<SheetSkeleton lines={8} />}>
        <TheBooks />
      </Suspense>
    </>
  );
}

async function TheBooks() {
  const { db, user, now } = await founderContext();
  const books = await getBooks(db, user.id, PILOT_CITY, now);
  if (!books.ok) return <Notice problem>{books.message}</Notice>;

  const goNoGo = books.measures.find((measure) => measure.id === GO_NO_GO_MEASURE);
  const stopRule = books.measures.find((measure) => measure.id === STOP_RULE_MEASURE);
  const others = books.measures.filter((measure) => measure !== goNoGo && measure !== stopRule);

  return (
    <div className="space-y-12">
      <div className="space-y-4">
        <p className="pencil max-w-[36rem]">
          {DEMO_MODE
            ? `Counted from the database for ${cityName(books.city)}, as it stands at the demo's time. The members behind every figure here are invented demo personas, so the figures show how the Books work, not how a pilot went.`
            : `Counted from the database for ${cityName(books.city)}, as it stands now.`}
        </p>
        <Sheet>
          {goNoGo ? <GoNoGo measure={goNoGo} /> : null}
          {stopRule ? <StopRule measure={stopRule} /> : null}
        </Sheet>
      </div>
      <Measures measures={others} />
      <Funnel steps={books.funnel} />
      <Ledger recent={books.ledger.recent} allTime={books.ledger.allTime} />
      <Costs />
      <Earnings />
      <section aria-labelledby="reach" className="space-y-3">
        <SectionHeading id="reach" title="How many people one email reaches">
          From a list of a million to the people who would be in one city. Change any value; the reason for each
          starting value is under it.
        </SectionHeading>
        <Sheet className="px-4 py-5 sm:px-6">
          <ReachCalculator />
        </Sheet>
      </section>
      <section aria-labelledby="city-model" className="space-y-3">
        <SectionHeading id="city-model" title="The city, month by month">
          People who pair off leave from both sides, so a city drifts towards more answerers for each asker unless new
          askers keep arriving. Change any value to see what that does to waits and to money.
        </SectionHeading>
        <Sheet className="px-4 py-5 sm:px-6">
          <MarketModel defaults={MARKET_DEFAULTS} firstYearInr={revenueFor("firstYear")} />
        </Sheet>
      </section>
    </div>
  );
}

/** A section's heading and the sentence under it. */
function SectionHeading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <header>
      <h2 id={id} className="text-[1.5rem]">
        {title}
      </h2>
      {children ? <p className="pencil mt-1 max-w-[36rem]">{children}</p> : null}
    </header>
  );
}

/** Red pen in the margin, and only on the wrong side of a line: "under" a floor, "over" a ceiling. */
function wrongSideMark(measure: PilotMeasure): ReactNode {
  if (measure.onRightSide !== false) return null;
  return <MarginNote>{measure.side === "at_least" ? "under" : "over"}</MarginNote>;
}

function valueText(measure: PilotMeasure): string {
  if (measure.value === null) return "";
  return measure.kind === "count" ? grouped(measure.value) : percent(measure.value);
}

/** The one number that decides the pilot, set largest on the page. */
function GoNoGo({ measure }: { measure: PilotMeasure }) {
  const hypothesis = hypothesisFor(measure.id);
  return (
    <MarginRow className="py-3 pr-4" margin={wrongSideMark(measure)}>
      <p className="pencil">The go or no-go number</p>
      <p className="mt-2 font-serif text-[3.5rem] leading-none sm:text-[4.25rem]">
        <Highlight>{valueText(measure)}</Highlight>
      </p>
      <p className="mt-3 font-medium">{measure.name}</p>
      <p className="text-ink-soft">
        It needs to be {thresholdInWords(measure)} of the pilot. {measure.counts}
      </p>
      <Written className="mt-2">{hypothesis.believed}</Written>
      <p className="pencil mt-1">Kill line: {hypothesis.killLine}</p>
    </MarginRow>
  );
}

/** The rule that closes the city if too few askers have verified by the stop day. */
function StopRule({ measure }: { measure: PilotMeasure }) {
  const hypothesis = hypothesisFor(measure.id);
  return (
    <MarginRow className="border-t border-rule py-3 pr-4" margin={wrongSideMark(measure)}>
      <p className="pencil">The stop rule for the city</p>
      <p className="mt-1">
        <span className="font-serif text-[2rem] leading-none">{valueText(measure)}</span>{" "}
        <span className="font-medium">{inSentence(measure.name)}</span>. It needs to be {thresholdInWords(measure)}.
      </p>
      <p className="pencil mt-0.5">{measure.counts}</p>
      <Written className="mt-2">{hypothesis.believed}</Written>
      <p className="mt-1 font-medium">{hypothesis.killLine}</p>
    </MarginRow>
  );
}

function Measures({ measures }: { measures: PilotMeasure[] }) {
  return (
    <section aria-labelledby="measures" className="space-y-3">
      <SectionHeading id="measures" title="What the pilot is judged on">
        Each measure tests one belief, in blue ink. Red in the margin means a measure is on the wrong side of its line
        today.
      </SectionHeading>
      <Sheet>
        <ul className="divide-y divide-rule">
          {measures.map((measure) => (
            <MarginRow key={measure.id} as="li" className="py-2 pr-4" margin={wrongSideMark(measure)}>
              <p className="font-medium">{measure.name}</p>
              <p className="mt-1">
                {measure.value === null ? (
                  <>Nothing to count yet.</>
                ) : (
                  <>
                    Now <Blank>{valueText(measure)}</Blank>.
                  </>
                )}{" "}
                It needs to be {thresholdInWords(measure)}.
              </p>
              <p className="pencil mt-0.5">{measure.counts}</p>
              <Written className="mt-2">{hypothesisFor(measure.id).believed}</Written>
              <p className="pencil mt-1">Kill line: {hypothesisFor(measure.id).killLine}</p>
            </MarginRow>
          ))}
        </ul>
      </Sheet>
    </section>
  );
}

/** "Members who finished joining" becomes "members who finished joining", to sit inside a sentence. */
function inSentence(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

function Funnel({ steps }: { steps: FunnelStep[] }) {
  const labelOf = new Map(steps.map((step) => [step.id, step.label]));
  return (
    <section aria-labelledby="funnel" className="space-y-3">
      <SectionHeading id="funnel" title="How far people got">
        Every count is for all time, up to now. A share is taken of the step the count is a part of.
      </SectionHeading>
      <Sheet>
        <table className="w-full text-[0.9375rem]">
          <caption className="sr-only">The funnel, step by step</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Step</th>
              <th scope="col">Count</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {steps.map((step) => (
              <tr key={step.id}>
                <th scope="row" className="px-4 py-2 text-left font-normal sm:px-6">
                  {step.label}
                  {step.of !== null && step.share !== null ? (
                    <span className="pencil block">
                      {percent(step.share)} of {inSentence(labelOf.get(step.of) ?? "")}
                    </span>
                  ) : null}
                </th>
                <td className="px-4 py-2 text-right align-top tabular-nums sm:px-6">{grouped(step.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Sheet>
    </section>
  );
}

function MoneyCell({ money, noun }: { money: Money; noun: string }) {
  return (
    <td className="px-2 py-2 text-right align-top tabular-nums sm:px-4">
      {inr(money.inr)}
      <span className="pencil block">
        {grouped(money.count)} {money.count === 1 ? noun : `${noun}s`}
      </span>
    </td>
  );
}

function Ledger({ recent, allTime }: { recent: LedgerPeriod; allTime: LedgerPeriod }) {
  const deleted = allTime.fromDeletedAccounts;
  const yesRows: [string, (period: LedgerPeriod) => number][] = [
    ["Yeses that were a free first", (period) => period.yeses.firstFree],
    ["Yeses on a yearly waiver", (period) => period.yeses.waived],
    ["Yeses paid for", (period) => period.yeses.paid],
  ];
  const cell = "px-2 py-2 text-right align-top tabular-nums sm:px-4";
  const rowHeading = "py-2 pl-4 pr-2 text-left font-normal sm:pl-6";

  return (
    <section aria-labelledby="ledger" className="space-y-3">
      <header>
        <h2 id="ledger" className="text-[1.5rem]">
          The ledger <Simulated>Test-mode money</Simulated>
        </h2>
        <p className="pencil mt-1 max-w-[36rem]">
          No payment provider is connected: every fee is a row in a test ledger. A fee is counted in the period it was
          paid, and a refund in the period it was given back.
        </p>
      </header>
      <Sheet>
        <table className="w-full text-[0.9375rem]">
          <caption className="sr-only">Fees and yeses, recent and for all time</caption>
          <thead>
            <tr className="border-b border-rule">
              <td />
              <th scope="col" className="px-2 py-2 text-right font-medium sm:px-4">
                Last {recent.days} days
              </th>
              <th scope="col" className="px-2 py-2 text-right font-medium sm:px-4">
                All time
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            <tr>
              <th scope="row" className={rowHeading}>
                Fees charged
              </th>
              <MoneyCell money={recent.paid} noun="fee" />
              <MoneyCell money={allTime.paid} noun="fee" />
            </tr>
            <tr>
              <th scope="row" className={rowHeading}>
                Fees refunded
              </th>
              <MoneyCell money={recent.refunded} noun="refund" />
              <MoneyCell money={allTime.refunded} noun="refund" />
            </tr>
            <tr>
              <th scope="row" className={`${rowHeading} font-medium`}>
                Kept
              </th>
              <td className={`${cell} font-medium`}>{inr(recent.keptInr)}</td>
              <td className={`${cell} font-medium`}>{inr(allTime.keptInr)}</td>
            </tr>
            {yesRows.map(([label, countIn]) => (
              <tr key={label}>
                <th scope="row" className={rowHeading}>
                  {label}
                </th>
                <td className={cell}>{grouped(countIn(recent))}</td>
                <td className={cell}>{grouped(countIn(allTime))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {deleted.paid.count > 0 || deleted.refunded.count > 0 ? (
          <p className="pencil border-t border-rule px-4 py-3 sm:px-6">
            Not in the figures above: {grouped(deleted.paid.count)} {deleted.paid.count === 1 ? "fee" : "fees"} of{" "}
            {inr(deleted.paid.inr)}, of which {inr(deleted.refunded.inr)} was refunded, paid by accounts since deleted.
            The record of the money is kept, but it no longer says which city it came from.
          </p>
        ) : null}
      </Sheet>
    </section>
  );
}

function Costs() {
  return (
    <section aria-labelledby="costs" className="space-y-3">
      <SectionHeading id="costs" title="What the pilot costs">
        {PILOT_DAYS} days in one city, paid for by a bootstrapped company. Where no figure was found, the line says it
        is assumed.
      </SectionHeading>
      <Sheet>
        <ul className="divide-y divide-rule">
          {PILOT_COSTS.map((line) => (
            <li key={line.item} className="px-4 py-3 sm:px-6">
              <div className="flex items-baseline justify-between gap-4">
                <p className="font-medium">{line.item}</p>
                <p className="shrink-0 tabular-nums">{inr(line.amountInr)}</p>
              </div>
              <p className="pencil mt-1">{line.basis}</p>
              {line.source !== null ? <p className="pencil mt-0.5">Source: {line.source}.</p> : null}
            </li>
          ))}
          <li className="flex items-baseline justify-between gap-4 px-4 py-3 font-medium sm:px-6">
            <p>The whole pilot</p>
            <p className="shrink-0 tabular-nums">
              {inr(PILOT_COST_INR)} <span className="pencil font-normal">({lakh(PILOT_COST_INR)})</span>
            </p>
          </li>
        </ul>
      </Sheet>
    </section>
  );
}

function factorText(factor: RevenueFactor, scenario: Scenario): string {
  const value = factor.values[scenario];
  switch (factor.kind) {
    case "count":
      return grouped(value);
    case "rate":
      return String(value);
    case "share":
      return percent(value);
    case "rupees":
      return inr(value);
  }
}

function Earnings() {
  const scenarios: Scenario[] = ["pilot", "firstYear"];
  const cell = "px-2 py-2 text-right align-top tabular-nums sm:px-4";
  return (
    <section aria-labelledby="earnings" className="space-y-3">
      <SectionHeading id="earnings" title="What it can earn">
        Every factor but the price is a guess, and each says so. The fees are the factors multiplied together.
      </SectionHeading>
      <p className="font-serif text-[1.0625rem] leading-7">
        {REVENUE_FACTORS.map((factor) => factor.name).join(" × ")} = fees
      </p>
      <Sheet>
        <table className="w-full text-[0.9375rem]">
          <caption className="sr-only">The revenue arithmetic for the pilot and for a first year</caption>
          <thead>
            <tr className="border-b border-rule">
              <th scope="col" className="py-2 pl-4 pr-2 text-left font-medium sm:pl-6">
                Factor
              </th>
              {scenarios.map((scenario) => (
                <th key={scenario} scope="col" className="px-2 py-2 text-right font-medium sm:px-4">
                  {SCENARIO_NAMES[scenario]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {REVENUE_FACTORS.map((factor) => (
              <tr key={factor.id}>
                <th scope="row" className="py-2 pl-4 pr-2 text-left font-normal sm:pl-6">
                  {factor.name}
                  <span className="pencil block">{factor.basis}</span>
                </th>
                {scenarios.map((scenario) => (
                  <td key={scenario} className={cell}>
                    {factorText(factor, scenario)}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row" className="py-2 pl-4 pr-2 text-left font-medium sm:pl-6">
                Fees
              </th>
              {scenarios.map((scenario) => (
                <td key={scenario} className={`${cell} font-medium`}>
                  {inr(revenueFor(scenario))}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </Sheet>
      <div className="max-w-[38rem] space-y-3">
        {REVENUE_PLAINLY.map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
      </div>

      <h3 className="pt-4 text-[1.25rem]">Where money that matters would come from</h3>
      <ul className="max-w-[38rem] space-y-3">
        {ROUTES_TO_MONEY.map((route) => (
          <li key={route.title}>
            <p className="font-medium">{route.title}</p>
            <p className="text-ink-soft">{route.text}</p>
          </li>
        ))}
      </ul>

      <h3 className="pt-4 text-[1.25rem]">{EMPLOYERS_LEFT_OUT.title}</h3>
      <div className="max-w-[38rem] space-y-3">
        <p>{EMPLOYERS_LEFT_OUT.decision}</p>
        <p className="text-ink-soft">{EMPLOYERS_LEFT_OUT.why}</p>
      </div>
    </section>
  );
}
