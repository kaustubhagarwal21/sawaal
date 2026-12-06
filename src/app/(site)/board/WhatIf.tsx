"use client";

import { useState, type ReactNode } from "react";

import { Blank } from "@/components/ui/Marks";
import { oneIn } from "@/lib/odds";
import {
  HORIZON_WEEKS,
  QUESTIONS_RANGE,
  RATIO_RANGE,
  answerersInTen,
  answersAWeek,
  introductionEvery,
  whatIf,
} from "@/lib/what-if";

const ONE_PLACE = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const WHOLE = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/**
 * The Board's two sliders, and what the rules would give answerers if the
 * city's numbers were different. It holds only the two slider values; every
 * figure comes from whatIf() in src/lib/what-if.ts, which uses the same
 * allowance rules as the server.
 */
export function WhatIf({
  cityName,
  askers,
  askersAreTheCity,
  cityRatioInWords,
  startRatio,
  introductionsPerAnswer,
  rateDays,
}: {
  cityName: string;
  /** How many askers the sums are done for. */
  askers: number;
  /** True when that is the city's own number of askers, false when it is the size a city opens at. */
  askersAreTheCity: boolean;
  /** The city's real ratio as the Board shows it, for the note under the slider. */
  cityRatioInWords: string;
  startRatio: number;
  /** The city's present rate, over the last `rateDays` days. Null when nothing has been written. */
  introductionsPerAnswer: number | null;
  rateDays: number;
}) {
  const [ratio, setRatio] = useState(startRatio);
  const [questions, setQuestions] = useState<number>(QUESTIONS_RANGE.start);
  const result = whatIf({
    askers,
    answerersPerAsker: ratio,
    questionsPerAskerPerMonth: questions,
    introductionsPerAnswer,
  });

  const rate = introductionsPerAnswer !== null && introductionsPerAnswer > 0 ? oneIn(introductionsPerAnswer) : null;
  const questionsPerWeek = Number.isInteger(result.questionsPerWeek)
    ? WHOLE.format(result.questionsPerWeek)
    : `about ${WHOLE.format(result.questionsPerWeek)}`;
  const questionsFill = result.withAPlace * result.allowance >= result.capacity;

  return (
    <div>
      <div className="space-y-5">
        <Slider
          id="what-if-ratio"
          label="Answerers for every asker"
          value={ratio}
          valueText={ONE_PLACE.format(ratio)}
          spokenValue={`${ONE_PLACE.format(ratio)} answerers for every asker`}
          range={RATIO_RANGE}
          onChange={setRatio}
          note={`${cityName} today: ${cityRatioInWords}.`}
        />
        <Slider
          id="what-if-questions"
          label="Questions each asker posts a month"
          value={questions}
          valueText={WHOLE.format(questions)}
          spokenValue={`${WHOLE.format(questions)} ${questions === 1 ? "question" : "questions"} a month`}
          range={QUESTIONS_RANGE}
          onChange={setQuestions}
          note="A month here is four weeks, as on the rest of this page."
        />
      </div>

      <div aria-live="polite" className="mt-6 space-y-3 border-t border-rule pt-5">
        <p className="pencil">
          Worked out for {WHOLE.format(result.askers)} askers,{" "}
          {askersAreTheCity ? `${cityName}'s number today` : "the number a city needs before it opens"}: that makes{" "}
          {WHOLE.format(result.answerers)} answerers and {questionsPerWeek} questions a week, with room for{" "}
          {WHOLE.format(result.capacity)} answers.
        </p>
        <p>
          The weekly allowance would be <Blank>{result.allowance}</Blank> {result.allowance === 1 ? "answer" : "answers"}{" "}
          for every answerer with a place.
        </p>
        <p>
          {result.waiting > 0 ? (
            <>
              There would be room to read <Emphasis>{answerersInTen(result.shareReadable)}</Emphasis> in a week. The
              other <Blank>{WHOLE.format(result.waiting)}</Blank> would be waiting for a place.
            </>
          ) : questionsFill ? (
            <>
              There would be room to read <Emphasis>every answerer</Emphasis> in a week.
            </>
          ) : (
            <>
              There would be room to read <Emphasis>every answerer</Emphasis> in a week, and room to spare: even with
              everyone using every turn, some questions would not fill.
            </>
          )}
        </p>
        {rate !== null && result.weeksBetweenIntroductions !== null && result.shareWithNoIntroduction !== null ? (
          <>
            <p>
              At {cityName}&apos;s present rate, where <Emphasis>{rate}</Emphasis> answers leads to an introduction,
              an answerer with a place writing {answersAWeek(result.answersPerWeek)} could expect{" "}
              <Emphasis>{introductionEvery(result.weeksBetweenIntroductions)}</Emphasis>.
            </p>
            <p>
              After {HORIZON_WEEKS} weeks, <Emphasis>{answerersInTen(result.shareWithNoIntroduction)}</Emphasis>{" "}
              would still have had no introduction{result.waiting > 0 ? ", counting those waiting for a place" : ""}.
            </p>
          </>
        ) : (
          <p>
            {cityName} has had no introductions in the last {rateDays} days, so there is no rate yet to work out how
            long introductions would take.
          </p>
        )}
      </div>

      <p className="pencil mt-5">
        This is arithmetic on the rules, not a forecast. It assumes that everyone with a place uses every turn and that
        answers lead to introductions as often as they do today. People are not averages, and a real city would move
        both.
      </p>
    </div>
  );
}

/** A figure that moves with the sliders, inside a sentence. */
function Emphasis({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-ink">{children}</strong>;
}

/** A plain range input with its label, its value in figures and a note, big enough for a thumb. */
function Slider({
  id,
  label,
  value,
  valueText,
  spokenValue,
  range,
  onChange,
  note,
}: {
  id: string;
  label: string;
  value: number;
  valueText: string;
  /** What a screen reader says for the value, in words. */
  spokenValue: string;
  range: { min: number; max: number; step: number };
  onChange: (value: number) => void;
  note: string;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-[0.9375rem] font-medium">
          {label}
        </label>
        <output htmlFor={id} className="font-serif text-[1.375rem] leading-none text-ink tabular-nums">
          {valueText}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        aria-valuetext={spokenValue}
        aria-describedby={`${id}-note`}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 block h-11 w-full cursor-pointer accent-[var(--color-ink)]"
      />
      <p id={`${id}-note`} className="pencil">
        {note}
      </p>
    </div>
  );
}
