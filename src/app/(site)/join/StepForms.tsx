import Link from "next/link";
import type { ReactNode } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { CheckField, SelectField, TextField, WritingField } from "@/components/ui/Field";
import { Highlight, Notice, Simulated } from "@/components/ui/Marks";
import { Sheet } from "@/components/ui/Paper";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DEMO_MODE } from "@/config/demo";
import {
  CITIES,
  GENDERS,
  HOME_STATES,
  INTENTS,
  INTENT_LABELS,
  LANGUAGES,
  SEEKING,
  type Gender,
  type Seeking,
} from "@/config/options";
import { ABOUT_MAX_CHARS, MIN_AGE } from "@/config/rules";
import { signUpAction } from "@/server/auth/actions";

import { aboutYouAction, declarationAction, invitedAction, privacyAction, profileAction } from "./actions";
import { CountedLine } from "./CountedLine";
import { DemoRecord, ElitmusCheck, type ImportItem } from "./ElitmusCheck";
import { KeepEntries } from "./KeepEntries";
import { JOIN_STEPS, type JoinStep } from "./steps";

/**
 * The form of each joining step, in the order they are taken. Each step is
 * one form on one sheet; the page decides which one to show (see steps.ts).
 */

/** The wording of one consent as the ledger records it, shown beside its tick box. */
export type ConsentWording = { label: string; explanation: string };

function StepSheet({ step, lead, children }: { step: JoinStep; lead: ReactNode; children: ReactNode }) {
  const index = JOIN_STEPS.findIndex((candidate) => candidate.id === step);
  return (
    <Sheet className="px-4 py-5 sm:px-6">
      <p className="pencil">
        Step {index + 1} of {JOIN_STEPS.length}
      </p>
      <h2 className="text-[1.375rem]">{JOIN_STEPS[index].title}</h2>
      <p className="mt-1 max-w-[36rem] text-ink-soft">{lead}</p>
      <div className="mt-5">{children}</div>
    </Sheet>
  );
}

// ------------------------------------------------------------ 1. account

export function AccountStep() {
  return (
    <StepSheet
      step="account"
      lead="You give a few facts about yourself, show that you are who you say you are, write three short lines and choose who should never see you. Nobody is shown your profile until you choose them."
    >
      {DEMO_MODE ? (
        <div className="mb-5">
          <Notice>
            This is a demonstration, open to anyone with the link, and everyone you meet in it is invented.{" "}
            <Highlight>Please do not enter your real details.</Highlight> An invented name and an address such as
            yourname@example.com work. The{" "}
            <Link href="/legal/privacy" className="link">
              privacy page
            </Link>{" "}
            says the same.
          </Notice>
        </div>
      ) : null}

      <ActionForm action={signUpAction} className="space-y-5">
        <KeepEntries className="space-y-5">
          <TextField
            id="firstName"
            label="First name"
            hint="Only a first name is ever shown, and only to people you choose."
            autoComplete="given-name"
            required
          />
          <TextField id="email" label="Email address" type="email" autoComplete="email" required />
          <TextField id="password" label="Password" type="password" autoComplete="new-password" required />
        </KeepEntries>
        <SubmitButton pendingLabel="Creating your account">Create my account</SubmitButton>
      </ActionForm>

      <p className="pencil mt-5">
        Already have an account?{" "}
        <Link href="/login" className="link">
          Sign in
        </Link>
        .
      </p>
    </StepSheet>
  );
}

// -------------------------------------------------------------- 2. about

const GENDER_WORDS: Record<Gender, string> = { woman: "Woman", man: "Man", nonbinary: "Non-binary" };
const SEEKING_WORDS: Record<Seeking, string> = { women: "Women", men: "Men", everyone: "Everyone" };

/** "Bengaluru is open", or "Bengaluru and Pune are open" once there are more. */
function openCitiesSentence(): string {
  const names = CITIES.filter((city) => city.open).map((city) => city.name);
  return `${names.join(" and ")} ${names.length === 1 ? "is" : "are"} open now.`;
}

export function AboutStep({ latestBirthYear, consent }: { latestBirthYear: number; consent: ConsentWording }) {
  const firstOpenCity = CITIES.find((city) => city.open);

  return (
    <StepSheet step="about" lead="These decide whose questions you are shown and who may answer yours.">
      <ActionForm action={aboutYouAction} className="space-y-6">
        <KeepEntries className="space-y-6">
          <SelectField id="gender" label="Your gender" defaultValue="" required>
            <option value="" disabled>
              Choose one
            </option>
            {GENDERS.map((gender) => (
              <option key={gender} value={gender}>
                {GENDER_WORDS[gender]}
              </option>
            ))}
          </SelectField>

          <SelectField id="seeking" label="Who you would like to meet" defaultValue="" required>
            <option value="" disabled>
              Choose one
            </option>
            {SEEKING.map((seeking) => (
              <option key={seeking} value={seeking}>
                {SEEKING_WORDS[seeking]}
              </option>
            ))}
          </SelectField>

          <TextField
            id="birthYear"
            label="Year of birth"
            hint={`Only the year is kept. Members must be ${MIN_AGE} or over.`}
            type="number"
            inputMode="numeric"
            max={latestBirthYear}
            required
          />

          <SelectField
            id="city"
            label="City you live in"
            hint={`${openCitiesSentence()} In any other city you can still join: you wait until it opens, and the app tells you so.`}
            defaultValue={firstOpenCity?.id ?? ""}
            required
          >
            {CITIES.map((city) => (
              <option key={city.id} value={city.id}>
                {city.open ? city.name : `${city.name} (not open yet)`}
              </option>
            ))}
          </SelectField>

          <SelectField
            id="homeState"
            label="Home state"
            hint="The state you grew up in. It is used for two choices: hearing only from people of the same home state, and keeping away from them."
            defaultValue=""
            required
          >
            <option value="" disabled>
              Choose one
            </option>
            {HOME_STATES.map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </SelectField>

          <fieldset>
            <legend className="text-[0.9375rem] font-medium">Languages you speak</legend>
            <p className="pencil mt-0.5">Tick every language you could hold a conversation in.</p>
            <div className="mt-1.5 grid grid-cols-2 gap-x-4 sm:grid-cols-3">
              {LANGUAGES.map((language) => (
                <label key={language} className="flex min-h-11 cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    name="languages"
                    value={language}
                    className="h-5 w-5 shrink-0 accent-[var(--color-ink)]"
                  />
                  {language}
                </label>
              ))}
            </div>
          </fieldset>

          <SelectField id="intent" label="What you are looking for" defaultValue="" required>
            <option value="" disabled>
              Choose one
            </option>
            {INTENTS.map((intent) => (
              <option key={intent} value={intent}>
                {INTENT_LABELS[intent]}
              </option>
            ))}
          </SelectField>

          <CheckField id="consent" value="yes" required hint={consent.explanation}>
            {consent.label}
          </CheckField>
        </KeepEntries>

        <p className="pencil">Caste, religion and salary are never asked: the product has nowhere to store them.</p>
        <SubmitButton pendingLabel="Saving">Save and go on</SubmitButton>
      </ActionForm>
    </StepSheet>
  );
}

// ------------------------------------------------------------- 3. verify

export function VerifyStep({ accountEmail, importItems }: { accountEmail: string; importItems: ImportItem[] }) {
  return (
    <StepSheet step="verify" lead="Everyone here has been checked, so the people who read you are real. Choose one way.">
      <div className="grid gap-8 sm:grid-cols-2 sm:gap-6">
        <section aria-labelledby="verify-elitmus" className="min-w-0 space-y-4">
          <h3 id="verify-elitmus" className="text-[1.1875rem]">
            I took the eLitmus test
          </h3>
          <p className="pencil">
            Find your eLitmus record, then choose what to bring across to your profile.{" "}
            <Simulated>Simulated</Simulated> The records here are a stand-in: no real eLitmus record is read.
          </p>
          {DEMO_MODE ? <DemoRecord /> : null}
          <ElitmusCheck accountEmail={accountEmail} items={importItems} />
        </section>

        <section
          aria-labelledby="verify-invited"
          className="min-w-0 space-y-4 border-t border-rule pt-6 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0"
        >
          <h3 id="verify-invited" className="text-[1.1875rem]">
            I was invited by a member
          </h3>
          <p className="pencil">
            For people from outside the eLitmus base. A real service would check an identity document against a selfie
            here. Your profile would then say that your identity was checked, with no degree shown.
          </p>
          <p className="pencil">
            <Simulated>Simulated check</Simulated> In this demonstration nothing is checked: the button marks you as
            checked.
          </p>
          <ActionForm action={invitedAction}>
            <SubmitButton variant="line" pendingLabel="Checking">
              Do the identity check
            </SubmitButton>
          </ActionForm>
        </section>
      </div>
    </StepSheet>
  );
}

// ------------------------------------------------------------ 4. profile

const LINES = [
  { field: "aboutWeekend", label: "How you spend a weekend" },
  { field: "aboutSurprise", label: "Something about you that surprises people" },
  { field: "aboutLookingFor", label: "What you are looking for" },
] as const;

export type ProfileDraft = {
  aboutWeekend: string;
  aboutSurprise: string;
  aboutLookingFor: string;
  roleTitle: string | null;
  college: string | null;
  showCollege: boolean;
};

export function ProfileStep({ draft }: { draft: ProfileDraft }) {
  return (
    <StepSheet
      step="profile"
      lead="This is what someone reads when they open your profile, after your words have caught their eye. A sentence or two each, the way you would say it."
    >
      <ActionForm action={profileAction} className="space-y-6">
        <KeepEntries className="space-y-6">
          <p className="pencil">
            No phone numbers, email addresses, payment ids or links: people reach you only when you choose them.
          </p>
          {LINES.map((line) => (
            <CountedLine key={line.field} id={line.field} label={line.label} defaultValue={draft[line.field]} />
          ))}
          <TextField
            id="roleTitle"
            label="What you do"
            hint="Your role in your own words, such as Backend engineer. Not your employer's name."
            defaultValue={draft.roleTitle ?? ""}
            maxLength={ABOUT_MAX_CHARS}
          />
          {draft.college ? (
            <CheckField
              id="showCollege"
              value="yes"
              defaultChecked={draft.showCollege}
              hint="Left unticked, your college stays off your profile."
            >
              Show my college, {draft.college}, on my profile
            </CheckField>
          ) : null}
        </KeepEntries>
        <SubmitButton pendingLabel="Saving">Save and go on</SubmitButton>
      </ActionForm>
    </StepSheet>
  );
}

// ------------------------------------------------------------ 5. privacy

export type PrivacyDraft = {
  college: string | null;
  employer: string | null;
  homeState: string;
  hideFromCollege: boolean;
  hideFromEmployer: boolean;
  hideFromHomeState: boolean;
};

export function PrivacyStep({ draft }: { draft: PrivacyDraft }) {
  return (
    <StepSheet
      step="privacy"
      lead="A group of graduates is full of people who know each other. Choose who you never want to meet here, or leave it all empty."
    >
      <ActionForm action={privacyAction} className="space-y-6">
        <KeepEntries className="space-y-6">
          <fieldset className="space-y-4">
            <legend className="text-[0.9375rem] font-medium">Keep me apart from</legend>
            <p className="pencil">
              Each choice works both ways: they are never shown your questions or answers, and you are never shown
              theirs.
            </p>
            <CheckField
              id="hideFromCollege"
              value="yes"
              defaultChecked={draft.hideFromCollege}
              hint={
                draft.college
                  ? `${draft.college}, in any year.`
                  : "You did not bring a college across, so this has nothing to compare yet."
              }
            >
              People from my college
            </CheckField>
            <CheckField
              id="hideFromEmployer"
              value="yes"
              defaultChecked={draft.hideFromEmployer}
              hint="Needs where you work, below."
            >
              People from where I work
            </CheckField>
            <CheckField
              id="hideFromHomeState"
              value="yes"
              defaultChecked={draft.hideFromHomeState}
              hint={`People whose home state is ${draft.homeState}.`}
            >
              People from my home state
            </CheckField>
          </fieldset>

          <TextField
            id="employer"
            label="Where you work"
            hint="Used only to keep colleagues apart, and never shown to anyone. Leave it empty if you did not tick that box."
            defaultValue={draft.employer ?? ""}
            autoComplete="organization"
          />

          <WritingField
            id="avoid"
            label="People who must never see you"
            hint="Email addresses, one per line: an ex, a relative, a manager. Anyone whose account uses one of them is never shown you or your questions. Only a scrambled form of each address (a hash) is kept, so the list cannot be shown back to you."
            rows={3}
            autoComplete="off"
            spellCheck={false}
          />
        </KeepEntries>
        <SubmitButton pendingLabel="Saving">Save and go on</SubmitButton>
      </ActionForm>
    </StepSheet>
  );
}

// -------------------------------------------------------- 6. declaration

export function DeclarationStep({ declaration, news }: { declaration: ConsentWording; news: ConsentWording }) {
  return (
    <StepSheet
      step="declaration"
      lead="The last step. Nobody can check this, so it is your own signed statement, kept with its date."
    >
      <ActionForm action={declarationAction} className="space-y-6">
        <KeepEntries className="space-y-5">
          <CheckField id="single" value="yes" required hint={declaration.explanation}>
            {declaration.label}
          </CheckField>
          <CheckField id="productNews" value="yes" hint={news.explanation}>
            {news.label} <Simulated>Email is simulated</Simulated>
          </CheckField>
        </KeepEntries>
        <SubmitButton pendingLabel="Finishing">Finish joining</SubmitButton>
      </ActionForm>
    </StepSheet>
  );
}
