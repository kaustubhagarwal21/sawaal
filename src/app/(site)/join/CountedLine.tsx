"use client";

import { useState } from "react";

import { WritingField } from "@/components/ui/Field";
import { ABOUT_MAX_CHARS } from "@/config/rules";

/**
 * One of the three lines about yourself: ruled paper to write on, with a
 * count of the characters used against the limit. The browser stops typing
 * at the limit, and the server checks it again.
 */
export function CountedLine({
  id,
  label,
  hint,
  defaultValue,
}: {
  id: string;
  label: string;
  hint?: string;
  defaultValue: string;
}) {
  const [used, setUsed] = useState(defaultValue.length);
  return (
    <div>
      <WritingField
        id={id}
        label={label}
        hint={hint}
        rows={2}
        defaultValue={defaultValue}
        maxLength={ABOUT_MAX_CHARS}
        required
        onChange={(event) => setUsed(event.target.value.length)}
      />
      <p className="pencil mt-1 text-right">
        {used} of {ABOUT_MAX_CHARS} characters
      </p>
    </div>
  );
}
