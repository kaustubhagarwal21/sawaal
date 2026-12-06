"use client";

import { useState } from "react";

import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Marks";
import { CITY_OPENS_AT_ASKERS } from "@/config/rules";
import { REACH_DEFAULTS, reachFunnel, type ReachInputs, type ReachResult } from "@/lib/reach";

import { grouped, readAll, typedFrom, whatItTakes, type Field } from "./figures";

/**
 * How many of a million cold addresses would become members in one city.
 * The arithmetic is src/lib/reach.ts; this only lets the founder change its
 * inputs and reads the answer back in sentences and one table.
 */

const FIELDS: readonly Field<keyof ReachInputs>[] = [
  { key: "addresses", label: "Addresses the invitation is sent to", kind: "count" },
  { key: "stillValid", label: "Addresses that still work, %", kind: "share" },
  { key: "clicked", label: "Delivered emails that are clicked, %", kind: "share" },
  { key: "joined", label: "Clicks that become an account, %", kind: "share" },
  { key: "finished", label: "New accounts that finish joining, %", kind: "share" },
  { key: "inCity", label: "Members who live in the launch city, %", kind: "share" },
  { key: "askers", label: "Of those, members on the asking side, %", kind: "share" },
];

export function ReachCalculator() {
  const [typed, setTyped] = useState(() => typedFrom(FIELDS, REACH_DEFAULTS.value));
  const { values, unreadable } = readAll(FIELDS, typed);

  return (
    <div>
      <div className="grid gap-5 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <TextField
            key={field.key}
            id={`reach-${field.key}`}
            label={field.label}
            hint={REACH_DEFAULTS.basis[field.key]}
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
          <Notice>Fill in every blank with a number to see the result.</Notice>
        ) : (
          <Reached addresses={values.addresses} reach={reachFunnel(values)} />
        )}
      </div>
    </div>
  );
}

function Reached({ addresses, reach }: { addresses: number; reach: ReachResult }) {
  const opens = reach.askers >= CITY_OPENS_AT_ASKERS;
  const rows: [string, number][] = [
    ["Addresses written to", addresses],
    ["Still working", reach.delivered],
    ["Clicked", reach.clicked],
    ["Created an account", reach.joined],
    ["Finished joining", reach.finished],
    ["Living in the launch city", reach.inCity],
    ["On the asking side", reach.askers],
    ["Answering", reach.answerers],
  ];

  return (
    <div className="space-y-3">
      <p>
        Of {grouped(addresses)} addresses, about {grouped(reach.delivered)} still work and {grouped(reach.clicked)} of
        those emails are clicked. {grouped(reach.joined)} people create an account and {grouped(reach.finished)} finish
        joining.
      </p>
      <p>
        {grouped(reach.inCity)} of them live in the launch city: {grouped(reach.askers)} on the asking side and{" "}
        {grouped(reach.answerers)} answering
        {reach.answerersPerAsker === null ? "" : `, about ${reach.answerersPerAsker} answerers to each asker`}.
      </p>
      <p>
        {opens ? "That is enough" : "That is not enough"} to open a city, which needs {CITY_OPENS_AT_ASKERS} verified
        askers.
      </p>
      <table className="w-full text-[0.9375rem]">
        <caption className="sr-only">One invitation email, stage by stage</caption>
        <thead>
          <tr className="border-b border-rule text-left">
            <th scope="col" className="py-2 pr-4 font-medium">
              Stage
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              People
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule-faint">
          {rows.map(([stage, people]) => (
            <tr key={stage}>
              <th scope="row" className="py-1.5 pr-4 text-left font-normal">
                {stage}
              </th>
              <td className="py-1.5 text-right tabular-nums">{grouped(people)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
