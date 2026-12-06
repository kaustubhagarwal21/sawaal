"use client";

import { useState } from "react";

import { CheckField } from "@/components/ui/Field";

/**
 * Exactly what the people who answer will be told about her, before she
 * posts. Both versions of the sentence (with and without her languages) are
 * worked out on the server by the same function that writes it for them, so
 * the preview cannot differ from what they see.
 */
export function StubPreview({
  plain,
  withLanguages,
  hasLanguages,
}: {
  plain: string;
  withLanguages: string;
  hasLanguages: boolean;
}) {
  const [showLanguages, setShowLanguages] = useState(false);
  return (
    <section aria-labelledby="stub-heading" className="space-y-3">
      <h2 id="stub-heading" className="text-[1.375rem]">
        What they will know about you
      </h2>
      <p className="written text-[1.25rem] leading-8">{showLanguages ? withLanguages : plain}</p>
      <p className="pencil">
        That sentence is all the people who answer are told about you. No name, no photo, no college, no employer.
        They see your profile only if you introduce yourself to them.
      </p>
      {hasLanguages ? (
        <CheckField
          id="showLanguagesInStub"
          name="showLanguagesInStub"
          checked={showLanguages}
          onChange={(event) => setShowLanguages(event.target.checked)}
        >
          Add the languages I speak
        </CheckField>
      ) : null}
    </section>
  );
}
