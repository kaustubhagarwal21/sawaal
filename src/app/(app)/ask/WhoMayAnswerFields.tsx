"use client";

import { startTransition, useEffect, useRef, useState } from "react";

import { CheckField, TextField } from "@/components/ui/Field";

import { eligibleCountAction } from "./actions";

/** How long to wait after the last change before asking how many people fit, so a quick run of changes asks once. */
const COUNT_DELAY_MS = 400;

type Choices = {
  minAge: string;
  maxAge: string;
  intents: string[];
  requireSharedLanguage: boolean;
  requireSameHomeState: boolean;
};

function wholeNumberOrNull(text: string): number | null {
  const value = Number(text);
  return text.trim() === "" || !Number.isInteger(value) ? null : value;
}

/**
 * Who may answer her question: an age range, what they are looking for, and
 * two optional conditions. Under them, a sentence saying roughly how many
 * people fit, brought up to date a moment after each change. The sentence
 * comes from the server already put into words; the exact number never
 * reaches the browser.
 */
export function WhoMayAnswerFields({
  defaultMinAge,
  defaultMaxAge,
  youngest,
  intentOptions,
  languagesInWords,
  homeState,
  initialSentence,
}: {
  defaultMinAge: number;
  defaultMaxAge: number;
  /** The youngest age anyone may choose. */
  youngest: number;
  intentOptions: readonly { value: string; label: string }[];
  /** Her own languages, for example "English or Hindi". Empty if she has listed none. */
  languagesInWords: string;
  homeState: string;
  initialSentence: string | null;
}) {
  const [choices, setChoices] = useState<Choices>({
    minAge: String(defaultMinAge),
    maxAge: String(defaultMaxAge),
    intents: [],
    requireSharedLanguage: false,
    requireSameHomeState: false,
  });
  const [sentence, setSentence] = useState(initialSentence);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function change(next: Choices) {
    setChoices(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // Only the answer to the latest question is shown, in case an earlier one comes back late.
      latest.current += 1;
      const asked = latest.current;
      startTransition(async () => {
        const counted = await eligibleCountAction({
          minAge: wholeNumberOrNull(next.minAge),
          maxAge: wholeNumberOrNull(next.maxAge),
          intents: next.intents,
          requireSharedLanguage: next.requireSharedLanguage,
          requireSameHomeState: next.requireSameHomeState,
        });
        if (asked === latest.current) setSentence(counted);
      });
    }, COUNT_DELAY_MS);
  }

  function toggleIntent(value: string, on: boolean) {
    const intents = on ? [...choices.intents, value] : choices.intents.filter((intent) => intent !== value);
    change({ ...choices, intents });
  }

  return (
    <fieldset className="space-y-5">
      <legend className="mb-1 font-serif text-[1.375rem] leading-tight">Who may answer</legend>

      <div className="grid grid-cols-2 gap-4">
        <TextField
          id="minAge"
          name="minAge"
          label="Youngest"
          type="number"
          inputMode="numeric"
          min={youngest}
          value={choices.minAge}
          onChange={(event) => change({ ...choices, minAge: event.target.value })}
        />
        <TextField
          id="maxAge"
          name="maxAge"
          label="Oldest"
          type="number"
          inputMode="numeric"
          min={youngest}
          value={choices.maxAge}
          onChange={(event) => change({ ...choices, maxAge: event.target.value })}
        />
      </div>

      <fieldset className="space-y-3">
        <legend className="text-[0.9375rem] font-medium">Looking for</legend>
        <p className="pencil -mt-2">Leave all of these unticked to welcome anyone.</p>
        {intentOptions.map((option) => (
          <CheckField
            key={option.value}
            id={`intent-${option.value}`}
            name="intents"
            value={option.value}
            checked={choices.intents.includes(option.value)}
            onChange={(event) => toggleIntent(option.value, event.target.checked)}
          >
            {option.label}
          </CheckField>
        ))}
      </fieldset>

      {languagesInWords ? (
        <CheckField
          id="requireSharedLanguage"
          name="requireSharedLanguage"
          checked={choices.requireSharedLanguage}
          onChange={(event) => change({ ...choices, requireSharedLanguage: event.target.checked })}
        >
          Speaks one of my languages ({languagesInWords})
        </CheckField>
      ) : null}
      <CheckField
        id="requireSameHomeState"
        name="requireSameHomeState"
        checked={choices.requireSameHomeState}
        onChange={(event) => change({ ...choices, requireSameHomeState: event.target.checked })}
      >
        From my home state ({homeState})
      </CheckField>

      <p className="text-[0.9375rem]" aria-live="polite">
        {sentence ?? "Once both ages make a range, you will see roughly how many people fit."}
      </p>
    </fieldset>
  );
}
