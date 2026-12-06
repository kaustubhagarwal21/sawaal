import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { CheckField, SelectField, TextField } from "@/components/ui/Field";
import { Notice, Simulated, Stamp } from "@/components/ui/Marks";
import { PageTitle, Sheet, Written } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { INTENTS, INTENT_LABELS, LANGUAGES } from "@/config/options";
import { ABOUT_MAX_CHARS, ROLE_TITLE_MAX_CHARS } from "@/config/rules";
import { memberContext } from "@/server/context";
import { getOwnProfile, type OwnProfile } from "@/server/members";
import { getProfileFor, type FullProfile } from "@/server/profiles";
import { stubPreview } from "@/server/questions";

import { KeepTyped } from "../account/KeepTyped";
import { ProfileCard } from "../person/ProfileCard";

import { saveProfileAction } from "./actions";
import { LineWithCount } from "./LineWithCount";
import {
  ABOUT_LINES,
  checkedFacts,
  introOnly,
  joinedFacts,
  photoWords,
  previewWords,
  previewsFor,
  simulatedCheckWords,
  whyChecked,
  type Fact,
  type PreviewKind,
} from "./profile-view";

export const metadata: Metadata = { title: "Your profile" };

/**
 * A member's own profile: what was checked, what they wrote and can change,
 * and, stage by stage, exactly what other people see of it.
 *
 * The previews are drawn by the same component and from the same server
 * answer as the real thing (`ProfileCard` and `getProfileFor`), so they cannot
 * drift from what others are actually shown.
 */
export default function ProfilePage() {
  return (
    <>
      <PageTitle title="Your profile">
        Nobody can look you up. Your profile opens only to people you answer or introduce yourself to, and this page
        shows exactly what they see.
      </PageTitle>
      <Suspense fallback={<SheetSkeleton lines={10} />}>
        <Profile />
      </Suspense>
    </>
  );
}

async function Profile() {
  const { db, member, now } = await memberContext();
  const [own, view] = await Promise.all([
    getOwnProfile(db, member.userId, now),
    getProfileFor(db, member.userId, member.userId, now),
  ]);
  // Every member has both. Anyone else was sent elsewhere by memberContext.
  if (!own || !view || view.access === "intro") notFound();
  const full = view.profile;

  // Only a question carries a stub, so only someone who asks has one to preview.
  const stubs = own.canAsk
    ? await Promise.all([stubPreview(db, own.userId, false, now), stubPreview(db, own.userId, true, now)])
    : null;

  return (
    <>
      <nav aria-label="Your pages" className="mb-5">
        <ul className="flex flex-wrap gap-x-5 text-[0.9375rem]">
          <li>
            <Link href="/account" className="link inline-flex min-h-11 items-center">
              Your account
            </Link>
          </li>
          <li>
            <Link href="/outbox" className="link inline-flex min-h-11 items-center">
              Your notices
            </Link>
          </li>
          <li>
            <a href="#what-others-see" className="link inline-flex min-h-11 items-center">
              What others see
            </a>
          </li>
        </ul>
      </nav>

      {own.status === "paused" ? (
        <div className="mb-5">
          <Notice>
            Your profile is paused, so nobody can see it at the moment. You can resume it from{" "}
            <Link href="/account#pausing" className="link">
              your account
            </Link>
            .
          </Notice>
        </div>
      ) : null}

      <Facts own={own} firstName={full.firstName} />
      <ProfileForm own={own} />
      <Previews
        kinds={previewsFor(own)}
        full={full}
        plainStub={stubs?.[0] ?? null}
        stubWithLanguages={stubs?.[1] ?? null}
      />
    </>
  );
}

// -------------------------------------------------------------------- facts

function FactList({ facts, stamped }: { facts: Fact[]; stamped: boolean }) {
  return (
    <dl className="mt-3 divide-y divide-rule border-y border-rule">
      {facts.map((fact) => (
        <div key={fact.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
          <dt className="pencil">{fact.label}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            {fact.value}
            {stamped ? <Stamp>checked</Stamp> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Facts({ own, firstName }: { own: OwnProfile; firstName: string }) {
  const checked = checkedFacts({ ...own, firstName });
  const simulated = simulatedCheckWords(own.verification);
  return (
    <Sheet className="mb-6 px-4 py-5 sm:px-6">
      <h2 id="checked" className="text-[1.375rem]">
        What was checked
      </h2>
      {checked.length > 0 ? <FactList facts={checked} stamped /> : null}
      <p className="pencil mt-3">
        {whyChecked(own.verification)}
        {checked.length > 0 ? (
          <>
            {" "}
            If {checked.length === 1 ? "it" : "one"} is wrong, write to the{" "}
            <Link href="/legal/grievance" className="link">
              Grievance Officer
            </Link>
            .
          </>
        ) : null}
      </p>
      {simulated ? (
        <p className="pencil mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Simulated>Simulated check</Simulated>
          <span>{simulated}</span>
        </p>
      ) : null}

      <h3 className="mt-7 text-[1.125rem]">What you told us when joining</h3>
      <FactList facts={joinedFacts(own)} stamped={false} />
      <p className="pencil mt-3">
        These decide whose questions you are shown and who may answer yours. This prototype has no way to change them
        after joining.
      </p>
    </Sheet>
  );
}

// --------------------------------------------------------------------- form

function ProfileForm({ own }: { own: OwnProfile }) {
  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <h2 id="change" className="text-[1.375rem]">
        What you wrote
      </h2>
      <p className="mt-1 text-ink-soft">
        What someone reads when they open your profile, after your words have caught their eye.
      </p>
      <ActionForm action={saveProfileAction} className="mt-5 space-y-6">
        <KeepTyped className="space-y-6">
          <p className="pencil">
            No phone numbers, email addresses, payment ids or links: people reach you only when you choose them.
          </p>
          {ABOUT_LINES.map((line) => (
            // Keyed by the saved words, so that after a save the box starts again from what was stored.
            <LineWithCount
              key={`${line.field}:${own[line.field]}`}
              id={line.field}
              label={line.label}
              defaultValue={own[line.field]}
              max={ABOUT_MAX_CHARS}
            />
          ))}
          <TextField
            id="roleTitle"
            label="What you do"
            hint="Your role in your own words, such as Backend engineer. Not your employer's name. It is shown after a yes."
            defaultValue={own.roleTitle ?? ""}
            maxLength={ROLE_TITLE_MAX_CHARS}
          />
          <fieldset>
            <legend className="text-[0.9375rem] font-medium">Languages you speak</legend>
            <p className="pencil mt-0.5">
              Tick every language you could hold a conversation in. They are shown after a yes.
            </p>
            <div className="mt-1.5 grid grid-cols-2 gap-x-4 sm:grid-cols-3">
              {LANGUAGES.map((language) => (
                <label key={language} className="flex min-h-11 cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    name="languages"
                    value={language}
                    defaultChecked={own.languages.includes(language)}
                    className="h-5 w-5 shrink-0 accent-[var(--color-ink)]"
                  />
                  {language}
                </label>
              ))}
            </div>
          </fieldset>
          <SelectField id="intent" label="The kind of relationship you want" defaultValue={own.intent}>
            {INTENTS.map((intent) => (
              <option key={intent} value={intent}>
                {INTENT_LABELS[intent]}
              </option>
            ))}
          </SelectField>
          {own.college ? (
            <CheckField
              id="showCollege"
              value="yes"
              defaultChecked={own.showCollege}
              hint="Left unticked, your college stays off your profile. It still keeps people from your college away if you chose that."
            >
              Show my college, {own.college}, on my profile
            </CheckField>
          ) : null}
        </KeepTyped>
        <SubmitButton pendingLabel="Saving">Save my profile</SubmitButton>
      </ActionForm>
    </Sheet>
  );
}

// ----------------------------------------------------------------- previews

function Previews({
  kinds,
  full,
  plainStub,
  stubWithLanguages,
}: {
  kinds: PreviewKind[];
  full: FullProfile;
  plainStub: string | null;
  stubWithLanguages: string | null;
}) {
  return (
    <section aria-labelledby="what-others-see" className="mt-10">
      <h2 id="what-others-see" className="text-[1.5rem]">
        What others see
      </h2>
      <p className="mt-1 text-ink-soft">
        Each stage below is drawn exactly as the other person is shown it, and opens only through something you do.
      </p>
      <p className="pencil mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Simulated>Monogram in this demo</Simulated>
        <span>{photoWords(full.hasPhoto)}</span>
      </p>
      <div className="mt-6 space-y-8">
        {kinds.map((kind) => (
          <Stage key={kind} kind={kind} hasPhoto={full.hasPhoto}>
            <StageBody kind={kind} full={full} plainStub={plainStub} stubWithLanguages={stubWithLanguages} />
          </Stage>
        ))}
      </div>
    </section>
  );
}

function Stage({ kind, hasPhoto, children }: { kind: PreviewKind; hasPhoto: boolean; children: ReactNode }) {
  const { title, sentence } = previewWords(kind, hasPhoto);
  const id = `stage-${kind}`;
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="text-[1.1875rem]">
        {title}
      </h3>
      <p className="pencil mt-0.5">{sentence}</p>
      <Sheet className="mt-3">{children}</Sheet>
    </section>
  );
}

function StageBody({
  kind,
  full,
  plainStub,
  stubWithLanguages,
}: {
  kind: PreviewKind;
  full: FullProfile;
  plainStub: string | null;
  stubWithLanguages: string | null;
}) {
  switch (kind) {
    case "stub":
      return (
        <div className="px-4 py-4 sm:px-6">
          <Written className="text-[1.25rem] leading-8">{plainStub ?? ""}</Written>
          {stubWithLanguages && stubWithLanguages !== plainStub ? (
            <p className="pencil mt-2">
              If you tick &ldquo;Add the languages I speak&rdquo; when you ask: {stubWithLanguages}
            </p>
          ) : null}
        </div>
      );
    case "introduced":
      return <ProfileCard view={{ access: "intro", profile: introOnly(full) }} />;
    case "after_yes":
    case "opened":
      return <ProfileCard view={{ access: "full", profile: full }} />;
    case "beside_answer":
      return (
        <div className="px-4 py-4 sm:px-6">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] font-medium">
            <span>
              {full.firstName}, {full.age}
            </span>
            {full.verified ? <Stamp>verified</Stamp> : null}
          </p>
          <p className="pencil mt-1">Your answer, in your own words, comes here.</p>
        </div>
      );
  }
}
