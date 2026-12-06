"use client";

import { useState, type ClipboardEvent } from "react";

import { WritingField } from "@/components/ui/Field";
import { Simulated } from "@/components/ui/Marks";

import { countWriting, stillPasted } from "./writing-count";

/**
 * A writing box with a live count, for an answer or a reply to a follow-up.
 *
 * With `notePaste` it also notices a paste. Pasting is never blocked (that is
 * easy to get round and would punish an honest draft written elsewhere); the
 * person who reads the answer sees a small "pasted in" label instead, and the
 * writer is told so here before he sends it. The hidden `pasted` field carries
 * the fact to the server.
 *
 * The box is controlled, so a refusal from the server leaves his words in place.
 */
export function CountedWriting({
  id,
  name,
  label,
  hint,
  max,
  min,
  rows = 4,
  notePaste = false,
}: {
  id: string;
  name: string;
  label: string;
  hint?: string;
  max: number;
  /** Leave out when the only lower limit is "not empty". */
  min?: number;
  rows?: number;
  notePaste?: boolean;
}) {
  const [text, setText] = useState("");
  const [pasted, setPasted] = useState(false);
  const count = countWriting(text, max, min);

  const describedBy = [hint ? `${id}-hint` : "", `${id}-count`, notePaste ? `${id}-paste` : ""]
    .filter(Boolean)
    .join(" ");
  const markPasted = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (event.clipboardData.getData("text").length > 0) setPasted(true);
  };

  return (
    <div>
      <WritingField
        id={id}
        name={name}
        label={label}
        hint={hint}
        rows={rows}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          setPasted((was) => stillPasted(was, next));
        }}
        onPaste={notePaste ? markPasted : undefined}
        aria-describedby={describedBy}
      />
      <p id={`${id}-count`} className={count.state === "long" ? "mt-1.5 text-[0.875rem] font-medium" : "pencil mt-1.5"}>
        {count.message}
      </p>
      {notePaste ? (
        <>
          <input type="hidden" name="pasted" value={pasted ? "yes" : "no"} />
          <p id={`${id}-paste`} className="pencil mt-1" aria-live="polite">
            {pasted ? (
              <>
                You pasted text in, so the person who reads this will see it marked <Simulated>pasted in</Simulated>.
              </>
            ) : (
              <>
                Pasting is allowed, but pasted text is marked <Simulated>pasted in</Simulated> for the person who reads
                it.
              </>
            )}
          </p>
        </>
      ) : null}
    </div>
  );
}
