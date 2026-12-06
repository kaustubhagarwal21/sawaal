"use client";

import { useActionState } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { CheckField, TextField } from "@/components/ui/Field";
import { Blank, Notice, Simulated } from "@/components/ui/Marks";
import { SubmitButton } from "@/components/ui/SubmitButton";

import type { DemoRecordState, FoundRecord } from "./action-states";
import { demoRecordAction, importAction, lookUpAction } from "./actions";
import { KeepEntries } from "./KeepEntries";

/** One field of the record that can be brought across, as its tick box shows it. */
export type ImportItem = { id: string; label: string; explanation: string; required: boolean };

/**
 * SIMULATED. The eLitmus path of checking who you are, in two parts: find the
 * record from the candidate id and its registered email, then tick what to
 * bring across and type the one-time code. No real record is read: the
 * records are a stand-in table, and the code is shown on the screen because
 * no email is sent.
 */
export function ElitmusCheck({ accountEmail, items }: { accountEmail: string; items: ImportItem[] }) {
  const [found, lookUp] = useActionState(lookUpAction, null);

  return (
    <div className="space-y-6">
      <form action={lookUp} className="space-y-5">
        {found && !found.ok ? <Notice problem>{found.message}</Notice> : null}
        <KeepEntries className="space-y-5">
          <TextField
            id="candidateId"
            label="Candidate id"
            hint="From your eLitmus account."
            inputMode="numeric"
            autoComplete="off"
            required
          />
          <TextField
            id="registeredEmail"
            name="email"
            label="Email registered with eLitmus"
            hint="It may differ from the one you signed up with here."
            type="email"
            autoComplete="email"
            defaultValue={accountEmail}
            required
          />
        </KeepEntries>
        <SubmitButton variant="line" pendingLabel="Looking up">
          Look up my record
        </SubmitButton>
      </form>

      {found?.ok ? <ImportRecord key={found.candidateId} record={found} items={items} /> : null}
    </div>
  );
}

/** What was found, the one-time code, and a tick for each field that can be brought across. */
function ImportRecord({ record, items }: { record: FoundRecord; items: ImportItem[] }) {
  return (
    <ActionForm action={importAction} className="space-y-5 border-t border-rule pt-5">
      <input type="hidden" name="candidateId" value={record.candidateId} />
      <input type="hidden" name="email" value={record.email} />

      <div>
        <p className="font-medium">We found this record</p>
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          <dt className="pencil leading-6">Name</dt>
          <dd>{record.fullName}</dd>
          <dt className="pencil leading-6">Degree</dt>
          <dd>{record.degree}</dd>
          <dt className="pencil leading-6">Graduated</dt>
          <dd>{record.gradYear}</dd>
          <dt className="pencil leading-6">College</dt>
          <dd>{record.college}</dd>
        </dl>
      </div>

      <Notice>
        <Simulated>Simulated</Simulated> eLitmus would now email a one-time code to that address. No email is sent in this
        demonstration, so here it is: <Blank>{record.code}</Blank>
      </Notice>

      <KeepEntries className="space-y-5">
        <TextField id="code" label="One-time code" inputMode="numeric" autoComplete="one-time-code" required />

        <fieldset className="space-y-4">
          <legend className="text-[0.9375rem] font-medium">What to bring across</legend>
          <p className="pencil">
            Tick each thing to copy to your profile. Nothing you leave unticked is copied. Test scores are never
            imported: there is no field for them.
          </p>
          {items.map((item) => (
            <CheckField
              key={item.id}
              id={item.id.replace(":", "-")}
              name="items"
              value={item.id}
              required={item.required}
              hint={item.explanation}
            >
              {item.label}
            </CheckField>
          ))}
        </fieldset>
      </KeepEntries>

      <SubmitButton pendingLabel="Checking">Verify and bring these across</SubmitButton>
    </ActionForm>
  );
}

/**
 * DEMO ONLY. Nobody trying the demonstration is in the stand-in eLitmus
 * records, so this makes them one, and shows the id and email to type in.
 */
export function DemoRecord() {
  const [record, makeRecord] = useActionState<DemoRecordState>(demoRecordAction, null);

  return (
    <div className="space-y-3 border border-dashed border-graphite px-3 py-3 text-[0.9375rem]">
      <p className="text-ink-soft">
        <Simulated>Demo</Simulated> You will not be in the stand-in eLitmus records, so make yourself a demo record, then
        type its candidate id and email below.
      </p>
      {record?.ok ? (
        <p>
          Candidate id <strong className="select-all font-semibold">{record.candidateId}</strong>, email{" "}
          <strong className="select-all font-semibold [overflow-wrap:anywhere]">{record.email}</strong>
        </p>
      ) : (
        <form action={makeRecord}>
          <SubmitButton variant="line" pendingLabel="Making a record">
            Give me a demo record
          </SubmitButton>
        </form>
      )}
      {record && !record.ok ? <Notice problem>{record.message}</Notice> : null}
    </div>
  );
}
