"use client";

import { useState } from "react";

import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Marks";
import { MAX_INTRODUCTIONS_PER_QUESTION } from "@/config/rules";
import { simulateMarket, totalRevenue, type MarketInputs, type MarketMonth } from "@/lib/market";

import { counted, grouped, readAll, rupees, typedFrom, whatItTakes, type Field } from "./figures";

/**
 * One city month by month. The arithmetic is src/lib/market.ts; this only
 * lets the founder change its inputs, starting from the values and reasons
 * the Books give, and reads the answer back in sentences and one table.
 */

/** Long enough for a few years; a longer table would say nothing more. */
const LONGEST_RUN_MONTHS = 36;

const FIELDS: readonly Field<keyof MarketInputs>[] = [
  { key: "months", label: "Months to run", kind: "count", min: 1, max: LONGEST_RUN_MONTHS },
  { key: "startAskers", label: "Askers at the start", kind: "count" },
  { key: "startAnswerers", label: "Answerers at the start", kind: "count" },
  { key: "newAskersPerMonth", label: "New askers each month", kind: "count" },
  { key: "newAnswerersPerMonth", label: "New answerers each month", kind: "count" },
  { key: "weeklyAskShare", label: "Askers who ask in a given week, %", kind: "share" },
  {
    key: "introductionsPerQuestion",
    label: "Introductions per question",
    kind: "rate",
    max: MAX_INTRODUCTIONS_PER_QUESTION,
  },
  { key: "yesShare", label: "Introductions answered yes, %", kind: "share" },
  { key: "pairedOffShare", label: "Yeses after which both leave, %", kind: "share" },
  { key: "driftAwayShare", label: "Members who drift away each month, %", kind: "share" },
  { key: "paidShare", label: "Yeses paid for, %", kind: "share" },
  { key: "keptShare", label: "Fees kept after refunds, %", kind: "share" },
  { key: "feeInr", label: "Price, in rupees", kind: "rupees" },
];

export function MarketModel({
  defaults,
  firstYearInr,
}: {
  defaults: { value: MarketInputs; basis: Record<keyof MarketInputs, string> };
  /** What the first-year arithmetic on the Books comes to, for comparison. */
  firstYearInr: number;
}) {
  const [typed, setTyped] = useState(() => typedFrom(FIELDS, defaults.value));
  const { values, unreadable } = readAll(FIELDS, typed);

  return (
    <div>
      <div className="grid gap-5 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <TextField
            key={field.key}
            id={`market-${field.key}`}
            label={field.label}
            hint={defaults.basis[field.key]}
            inputMode="decimal"
            autoComplete="off"
            value={typed[field.key]}
            error={unreadable.includes(field.key) ? whatItTakes(field) : undefined}
            onChange={(event) => {
              const text = event.target.value;
              setTyped((current) => ({ ...current, [field.key]: text }));
            }}
          />
        ))}
      </div>
      <div className="mt-6" aria-live="polite">
        {values === null ? (
          <Notice>Fill in every blank with a number to see the city month by month.</Notice>
        ) : (
          <Modelled months={simulateMarket(values)} firstYearInr={firstYearInr} />
        )}
      </div>
    </div>
  );
}

function perAsker(month: MarketMonth): string {
  return month.answerersPerAsker === null ? "no askers left at all" : `${month.answerersPerAsker} answerers to each asker`;
}

function Modelled({ months, firstYearInr }: { months: MarketMonth[]; firstYearInr: number }) {
  const first = months[0];
  const last = months[months.length - 1];

  return (
    <div className="space-y-3">
      <p>
        Over {counted(months.length, "month")} the city earns {rupees(totalRevenue(months))} in fees.
      </p>
      <p>
        It starts with {perAsker(first)} and ends with {perAsker(last)}, when {grouped(last.waiting)}{" "}
        {last.waiting === 1 ? "answerer is" : "answerers are"} waiting for a place. In the last month the city asks{" "}
        {counted(last.questionsPerWeek, "question")} a week, and each answerer with a place may write{" "}
        {counted(last.allowance, "answer")} a week.
      </p>
      <p className="pencil">
        For comparison, the first-year arithmetic above comes to {rupees(firstYearInr)} on generous volumes. This model
        differs because people who pair off leave from both sides and others drift away, so the asking side has to keep
        being refilled.
      </p>
      {/* Six narrow columns fit a phone; on the very narrowest the table scrolls within itself, never the page. */}
      <div className="overflow-x-auto">
        <table className="w-full text-[0.875rem] sm:text-[0.9375rem]">
          <caption className="sr-only">The city month by month</caption>
          <thead>
            <tr className="border-b border-rule text-right">
              <th scope="col" className="py-2 pr-2 text-left font-medium">
                Month
              </th>
              {["Askers", "Answerers", "Waiting", "Yeses"].map((heading) => (
                <th key={heading} scope="col" className="py-2 pr-2 font-medium">
                  {heading}
                </th>
              ))}
              <th scope="col" className="py-2 font-medium">
                Fees
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule-faint text-right tabular-nums">
            {months.map((month) => (
              <tr key={month.month}>
                <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                  {month.month}
                </th>
                <td className="py-1.5 pr-2">{grouped(month.askers)}</td>
                <td className="py-1.5 pr-2">{grouped(month.answerers)}</td>
                <td className="py-1.5 pr-2">{grouped(month.waiting)}</td>
                <td className="py-1.5 pr-2">{grouped(month.yeses)}</td>
                <td className="py-1.5">{rupees(month.revenueInr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
