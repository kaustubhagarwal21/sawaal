import { describe, expect, it } from "vitest";

import { setPrivacyChoices } from "@/server/members";

import { NOW, makeAsker } from "../../../../test/factories";
import { createTestDb } from "../../../../test/test-db";
import { privacyChoicesSent } from "./progress";

const NOTHING_TICKED = { hideFromCollege: false, hideFromEmployer: false, hideFromHomeState: false };

describe("telling whether the privacy step has been sent", () => {
  it("is false until the choices are sent", async () => {
    const db = await createTestDb();
    const joiner = await makeAsker(db, { status: "onboarding" });

    expect(await privacyChoicesSent(db, joiner.id)).toBe(false);
  });

  it("is true once they are sent, even with every box left unticked", async () => {
    const db = await createTestDb();
    const joiner = await makeAsker(db, { status: "onboarding" });

    expect((await setPrivacyChoices(db, joiner.id, NOTHING_TICKED, NOW)).ok).toBe(true);

    expect(await privacyChoicesSent(db, joiner.id)).toBe(true);
  });

  it("looks only at the member's own choices", async () => {
    const db = await createTestDb();
    const joiner = await makeAsker(db, { status: "onboarding" });
    const someoneElse = await makeAsker(db, { status: "onboarding" });

    await setPrivacyChoices(db, someoneElse.id, NOTHING_TICKED, NOW);

    expect(await privacyChoicesSent(db, joiner.id)).toBe(false);
  });

  it("does not count a refused attempt, which saves nothing", async () => {
    const db = await createTestDb();
    const joiner = await makeAsker(db, { status: "onboarding", employer: null });

    // Hiding from colleagues needs an employer, so this is refused.
    const refused = await setPrivacyChoices(db, joiner.id, { ...NOTHING_TICKED, hideFromEmployer: true }, NOW);

    expect(refused.ok).toBe(false);
    expect(await privacyChoicesSent(db, joiner.id)).toBe(false);
  });
});
