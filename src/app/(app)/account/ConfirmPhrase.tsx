"use client";

import { useState } from "react";

import { TextField } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";

import { DELETE_PHRASE, confirmsDeletion } from "./delete-phrase";

/**
 * The typed confirmation in front of deleting an account. The button stays
 * off until the sentence has been typed. The server checks the sentence
 * again, so this only spares a wasted tap.
 *
 * The box is controlled, so what was typed stays put if the server sends
 * the form back with a refusal.
 */
export function ConfirmPhrase() {
  const [typed, setTyped] = useState("");
  return (
    <div className="space-y-4">
      <TextField
        id="confirmation"
        label={`Type “${DELETE_PHRASE}” to confirm`}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      <SubmitButton variant="line" pendingLabel="Deleting" disabled={!confirmsDeletion(typed)}>
        Delete my account
      </SubmitButton>
    </div>
  );
}
