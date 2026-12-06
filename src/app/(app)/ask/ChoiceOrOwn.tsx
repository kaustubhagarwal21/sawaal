"use client";

import { useState, type ReactNode } from "react";

import { CountedWriting } from "./CountedWriting";
import { OWN_CHOICE } from "./writing";

export type Choice = { value: string; label: string };

/**
 * Pick one of a few ready-made questions, or write your own. Used for her
 * question on the ask screen and for a follow-up on the question screen.
 *
 * Each choice is a whole tappable line. The box for her own words appears
 * only once she picks that choice. The selection is kept in state, so it
 * survives a form coming back with a problem to fix.
 */
export function ChoiceOrOwn({
  idPrefix,
  name,
  legend,
  smallLegend = false,
  options,
  moreOptions = [],
  moreLabel = "",
  ownLabel,
  ownHint,
  textName,
  textLabel,
  min,
  max,
}: {
  /** Keeps ids unique when several of these are on one page. */
  idPrefix: string;
  /** The name the chosen value is sent under. */
  name: string;
  legend: ReactNode;
  /** A plain label-sized legend, for use inside a row rather than as a section of its own. */
  smallLegend?: boolean;
  options: readonly Choice[];
  /** Further choices, folded away under `moreLabel` so the first few stand out. */
  moreOptions?: readonly Choice[];
  moreLabel?: string;
  ownLabel: string;
  ownHint?: ReactNode;
  /** The name her own words are sent under. */
  textName: string;
  textLabel: string;
  min?: number;
  max: number;
}) {
  const [chosen, setChosen] = useState("");

  function line(choice: Choice) {
    return (
      <label key={choice.value} htmlFor={`${idPrefix}-${choice.value}`} className="flex cursor-pointer items-start gap-3 py-2">
        <input
          id={`${idPrefix}-${choice.value}`}
          type="radio"
          name={name}
          value={choice.value}
          checked={chosen === choice.value}
          onChange={() => setChosen(choice.value)}
          className="mt-1.5 h-5 w-5 shrink-0 accent-[var(--color-ink)]"
        />
        <span className="written">{choice.label}</span>
      </label>
    );
  }

  return (
    <fieldset>
      <legend
        className={smallLegend ? "mb-1 text-[0.9375rem] font-medium" : "mb-2 font-serif text-[1.375rem] leading-tight"}
      >
        {legend}
      </legend>
      <div className="divide-y divide-rule-faint">
        {options.map(line)}
        {moreOptions.length > 0 ? (
          <details className="py-2">
            <summary className="link cursor-pointer py-2 text-[0.9375rem]">{moreLabel}</summary>
            <div className="divide-y divide-rule-faint">{moreOptions.map(line)}</div>
          </details>
        ) : null}
        <div className="py-2">
          <label htmlFor={`${idPrefix}-${OWN_CHOICE}`} className="flex cursor-pointer items-start gap-3">
            <input
              id={`${idPrefix}-${OWN_CHOICE}`}
              type="radio"
              name={name}
              value={OWN_CHOICE}
              checked={chosen === OWN_CHOICE}
              onChange={() => setChosen(OWN_CHOICE)}
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-ink)]"
            />
            <span className="font-medium">{ownLabel}</span>
          </label>
          {ownHint ? <p className="pencil ml-8 mt-0.5">{ownHint}</p> : null}
          {chosen === OWN_CHOICE ? (
            <div className="ml-8 mt-3">
              <CountedWriting id={`${idPrefix}-text`} name={textName} label={textLabel} min={min} max={max} />
            </div>
          ) : null}
        </div>
      </div>
    </fieldset>
  );
}
