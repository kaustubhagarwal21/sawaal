import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { PageTitle } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { APP_NAME } from "@/config/brand";
import type { SessionUser } from "@/server/auth/sessions";
import { CONSENT_ITEMS, type ConsentItemId } from "@/server/consents";
import { visitorContext } from "@/server/context";
import { findMember, type MemberRow } from "@/server/facts";

import type { ImportItem } from "./ElitmusCheck";
import { privacyChoicesSent } from "./progress";
import {
  AboutStep,
  AccountStep,
  DeclarationStep,
  PrivacyStep,
  ProfileStep,
  VerifyStep,
  type ConsentWording,
} from "./StepForms";
import { JOIN_STEPS, latestAdultBirthYear, whereInJoining, type JoinStep } from "./steps";

export const metadata: Metadata = { title: "Join" };

/** The fields of an eLitmus record that can be brought across, one tick box each. */
const IMPORT_ITEMS: ImportItem[] = CONSENT_ITEMS.filter((item) => item.id.startsWith("import:")).map((item) => ({
  id: item.id,
  label: item.label,
  explanation: item.explanation,
  required: item.required,
}));

/**
 * Joining, one step at a time on one page. Which step to show is worked out
 * again from what exists on every load (see steps.ts), so a refresh, or a
 * visit a week later, carries on from the right place.
 */
export default function JoinPage() {
  return (
    <div>
      <PageTitle title={`Join ${APP_NAME}`}>
        There are {JOIN_STEPS.length} steps, each a single form. You can stop after any of them and carry on later from
        where you left off.
      </PageTitle>
      <Suspense fallback={<SheetSkeleton lines={8} />}>
        <CurrentStep />
      </Suspense>
    </div>
  );
}

async function CurrentStep() {
  const { db, user, now } = await visitorContext();
  const member = user ? await findMember(db, user.id) : null;
  const step = whereInJoining({
    account: user ? { role: user.role } : null,
    member,
    privacyChoicesSent: user && member ? await privacyChoicesSent(db, user.id) : false,
  });
  if (step === "founder") redirect("/founder");
  if (step === "finished") redirect("/home");

  return (
    <div className="space-y-6">
      <StepList current={step} />
      {formFor(step, user, member, now)}
    </div>
  );
}

/** The numbered steps, with the present one marked. */
function StepList({ current }: { current: JoinStep }) {
  const currentIndex = JOIN_STEPS.findIndex((step) => step.id === current);
  return (
    <ol aria-label="Steps of joining" className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
      {JOIN_STEPS.map((step, index) => {
        const isCurrent = index === currentIndex;
        return (
          <li
            key={step.id}
            aria-current={isCurrent ? "step" : undefined}
            className={`flex gap-1.5 text-[0.9375rem] leading-6 ${isCurrent ? "font-semibold text-ink" : "text-graphite"}`}
          >
            <span className="font-serif tabular-nums">{index + 1}.</span>
            <span className={isCurrent ? "underline decoration-2 underline-offset-4" : undefined}>
              {step.title}
              {index < currentIndex ? <span className="pencil"> (done)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The form for the step. The step already says what exists; the checks on
 * user and member only let the types follow (no account means the first
 * step, and no member row means the second).
 */
function formFor(step: JoinStep, user: SessionUser | null, member: MemberRow | null, now: Date): ReactNode {
  if (!user || step === "account") return <AccountStep />;
  if (!member || step === "about") {
    return <AboutStep latestBirthYear={latestAdultBirthYear(now)} consent={wording("process:gender_and_seeking")} />;
  }

  switch (step) {
    case "verify":
      return <VerifyStep accountEmail={user.email} importItems={IMPORT_ITEMS} />;
    case "profile":
      return (
        <ProfileStep
          draft={{
            aboutWeekend: member.aboutWeekend,
            aboutSurprise: member.aboutSurprise,
            aboutLookingFor: member.aboutLookingFor,
            roleTitle: member.roleTitle,
            college: member.college,
            showCollege: member.showCollege,
          }}
        />
      );
    case "privacy":
      return (
        <PrivacyStep
          draft={{
            college: member.college,
            employer: member.employer,
            homeState: member.homeState,
            hideFromCollege: member.hideFromCollege,
            hideFromEmployer: member.hideFromEmployer,
            hideFromHomeState: member.hideFromHomeState,
          }}
        />
      );
    case "declaration":
      return <DeclarationStep declaration={wording("declare:single")} news={wording("email:product_news")} />;
  }
}

/** The wording of a consent exactly as the ledger has it, so what is shown is what is recorded. */
function wording(id: ConsentItemId): ConsentWording {
  const item = CONSENT_ITEMS.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`No consent item ${id}.`);
  return { label: item.label, explanation: item.explanation };
}
