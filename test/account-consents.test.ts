import { describe, expect, it } from "vitest";

import { consentLines, missingForResume } from "@/app/(app)/account/account-view";
import { CONSENT_ITEMS, currentConsents, recordConsent, requiredItemsFor, withdrawConsent } from "@/server/consents";
import { resumeMembership } from "@/server/members";

import { NOW, makeAsker } from "./factories";
import { createTestDb } from "./test-db";

/**
 * The consents section read from the real ledger: what the member sees after
 * withdrawing an item their profile depends on, and after giving it again.
 */

const LABEL = CONSENT_ITEMS.find((item) => item.id === "process:gender_and_seeking")?.label;

async function memberWithEveryConsent() {
  const db = await createTestDb();
  const member = await makeAsker(db, { college: "RV College of Engineering" });
  for (const item of CONSENT_ITEMS) await recordConsent(db, member.id, item.id, true, NOW);
  return { db, member };
}

function linesFor(consents: Awaited<ReturnType<typeof currentConsents>>) {
  return consentLines(consents, { verification: "elitmus", collegeKnown: true, required: requiredItemsFor("elitmus") });
}

describe("the consents section, from the ledger", () => {
  it("offers a withdrawn binding consent to be given again, and names it as what the paused profile waits for", async () => {
    const { db, member } = await memberWithEveryConsent();
    const { paused } = await withdrawConsent(db, member.id, "process:gender_and_seeking", NOW);
    expect(paused).toBe(true);

    const lines = linesFor(await currentConsents(db, member.id));
    const line = lines.find((candidate) => candidate.item === "process:gender_and_seeking");
    expect(line?.answer).toBe("No, since 20 Nov 2026");
    expect(line?.offer).toEqual({ choice: "give", label: "Give it again" });
    expect(missingForResume(lines)).toEqual([LABEL]);

    // Still paused, so resuming is refused until the consent is given again.
    expect((await resumeMembership(db, member.id, NOW)).ok).toBe(false);
  });

  it("lets the profile resume once the consent is given again", async () => {
    const { db, member } = await memberWithEveryConsent();
    await withdrawConsent(db, member.id, "process:gender_and_seeking", NOW);
    await recordConsent(db, member.id, "process:gender_and_seeking", true, NOW);

    const lines = linesFor(await currentConsents(db, member.id));
    expect(missingForResume(lines)).toEqual([]);
    expect(lines.every((line) => line.offer?.choice === "withdraw")).toBe(true);
    expect((await resumeMembership(db, member.id, NOW)).ok).toBe(true);
  });
});
