"use client";

import { useState } from "react";

import { WritingField } from "@/components/ui/Field";

/**
 * One of the three lines about yourself: ruled paper to write on, with a
 * count of the characters used against the limit. The browser stops typing
 * at the limit, and the server checks it again.
 */
export function LineWithCount({
  id,
  label,
  defaultValue,
  max,
}: {
  id: string;
  label: string;
  defaultValue: string;
  max: number;
}) {
  const [used, setUsed] = useState(defaultValue.length);
  return (
    <div>
      <WritingField
        id={id}
        label={label}
        rows={2}
        defaultValue={defaultValue}
        maxLength={max}
        required
        onChange={(event) => setUsed(event.target.value.length)}
      />
      <p className="pencil mt-1 text-right">
        {used} of {max} characters
      </p>
    </div>
  );
}
