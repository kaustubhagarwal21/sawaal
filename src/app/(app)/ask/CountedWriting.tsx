"use client";

import { useState, type ReactNode } from "react";

import { WritingField } from "@/components/ui/Field";
import { tidy } from "@/lib/text-checks";

import { counterText } from "./writing";

/**
 * A box to write a few lines in, with a running count under it. The count is
 * of the words as the server will measure them (spaces tidied), so it never
 * disagrees with the sentence that comes back.
 *
 * The box is controlled, so what she typed stays put if the form comes back
 * with a problem to fix.
 */
export function CountedWriting({
  id,
  name,
  label,
  hint,
  min,
  max,
  rows = 3,
  defaultValue = "",
}: {
  id: string;
  name: string;
  label: string;
  hint?: ReactNode;
  min?: number;
  max: number;
  rows?: number;
  defaultValue?: string;
}) {
  const [text, setText] = useState(defaultValue);
  return (
    <div>
      <WritingField
        id={id}
        name={name}
        label={label}
        hint={hint}
        rows={rows}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <p className="pencil mt-1">{counterText(tidy(text).length, { min, max })}</p>
    </div>
  );
}
