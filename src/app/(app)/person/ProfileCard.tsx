import type { ReactNode } from "react";

import { Simulated, Stamp } from "@/components/ui/Marks";
import { Written } from "@/components/ui/Paper";
import { listInWords } from "@/lib/stub";
import type { FullProfile, IntroProfile, ProfileView } from "@/server/profiles";

/** The three lines every member writes about themselves, with the prompt each answers. */
const ABOUT_LINES: { key: "aboutWeekend" | "aboutSurprise" | "aboutLookingFor"; prompt: string }[] = [
  { key: "aboutWeekend", prompt: "A weekend, honestly" },
  { key: "aboutSurprise", prompt: "Something that surprises people" },
  { key: "aboutLookingFor", prompt: "What I am looking for" },
];

/**
 * A profile, drawn from exactly what the server returned for this viewer.
 *
 * The server decides how much may be shown (see profileAccess). This only
 * draws it: what a stage hides is simply not here, rather than greyed out,
 * so nothing on screen hints at what is being held back.
 */
export function ProfileCard({ view }: { view: ProfileView }) {
  const { profile } = view;
  return (
    <div>
      <div className="flex items-center gap-4 px-4 py-4 sm:px-6">
        {profile.hasPhoto ? <Photo userId={profile.userId} firstName={profile.firstName} /> : null}
        <div className="min-w-0">
          <p className="font-serif text-[1.5rem] leading-tight">
            {profile.firstName}, {profile.age}
          </p>
          <p className="text-ink-soft">{profile.cityName}</p>
          {profile.verified || profile.isDemo ? (
            <p className="mt-1.5 flex flex-wrap items-center gap-2">
              {profile.verified ? <Stamp>identity checked</Stamp> : null}
              {profile.isDemo ? <Simulated>Demo persona</Simulated> : null}
            </p>
          ) : null}
        </div>
      </div>

      <dl className="divide-y divide-rule border-t border-rule">
        <AboutLines profile={profile} />
        {view.access === "intro" ? null : <FullFacts profile={view.profile} />}
      </dl>
    </div>
  );
}

/**
 * The photo comes through the guarded photo route, which applies the same
 * rule as the profile. It is a plain image on purpose: the framework's image
 * optimiser fetches pictures without the member's session, so it could
 * never load a photo that only this member may see.
 */
function Photo({ userId, firstName }: { userId: string; firstName: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- see the comment above
    <img
      src={`/api/photo/${userId}`}
      alt={`Photo of ${firstName}`}
      width={88}
      height={88}
      className="h-22 w-22 shrink-0 rounded-full border border-rule object-cover"
    />
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="px-4 py-3 sm:px-6">
      <dt className="pencil">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

function AboutLines({ profile }: { profile: IntroProfile }) {
  return (
    <>
      {ABOUT_LINES.map(({ key, prompt }) =>
        profile[key].trim() === "" ? null : (
          <Fact key={key} label={prompt}>
            <Written>{profile[key]}</Written>
          </Fact>
        ),
      )}
    </>
  );
}

function FullFacts({ profile }: { profile: FullProfile }) {
  const studied = [profile.degree, profile.gradYear ? String(profile.gradYear) : null, profile.college]
    .filter((part): part is string => Boolean(part))
    .join(", ");
  return (
    <>
      {profile.roleTitle ? <Fact label="Work">{profile.roleTitle}</Fact> : null}
      {studied ? <Fact label="Studied">{studied}</Fact> : null}
      <Fact label="From">{profile.homeState}</Fact>
      {profile.languages.length > 0 ? <Fact label="Speaks">{listInWords(profile.languages)}</Fact> : null}
      <Fact label="Looking for">{profile.intentLabel}</Fact>
      <Fact label="What was checked">
        {profile.verified ? (
          <>
            <Stamp>checked</Stamp> <span className="ml-1">{profile.verificationLabel}</span>
          </>
        ) : (
          profile.verificationLabel
        )}
      </Fact>
    </>
  );
}
