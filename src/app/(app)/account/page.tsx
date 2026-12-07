import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { buttonClass } from "@/components/ui/Button";
import { CheckField, TextField, WritingField } from "@/components/ui/Field";
import { Blank, Notice, Simulated } from "@/components/ui/Marks";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import type { MemberStatus } from "@/config/options";
import { EMPLOYER_MAX_CHARS } from "@/config/rules";
import { listInWords } from "@/lib/stub";
import { signOutAction } from "@/server/auth/actions";
import { avoidListSize, questionTheListGuards } from "@/server/avoid";
import { currentConsents, requiredItemsFor } from "@/server/consents";
import { isAcceptingAnswers } from "@/server/eligibility";
import { getOwnProfile, type OwnProfile } from "@/server/members";
import { feeFor, ordersFor, type Fee, type OrderLine } from "@/server/payments";

import {
  ERASED,
  STAYS,
  addressCount,
  clearingRules,
  clearingWaits,
  consentLines,
  feeRule,
  feeStanding,
  missingForResume,
  pauseEffects,
  paymentRow,
  paymentsSummary,
  type ConsentLine,
} from "./account-view";
import {
  addToAvoidListAction,
  clearAvoidListAction,
  consentAction,
  deleteAccountAction,
  membershipAction,
  privacyAction,
} from "./actions";
import { ConfirmFirst } from "./ConfirmFirst";
import { ConfirmPhrase } from "./ConfirmPhrase";
import { accountContext } from "./context";
import { dateLabel } from "./dates";
import { KeepTyped } from "./KeepTyped";

export const metadata: Metadata = { title: "Your account" };

/**
 * The member's account: who should never see them, what they agreed to,
 * pausing, payments, their data, deleting it all, and signing out. One sheet,
 * one section after another, because each is short and a member looking for
 * one of them should find it by scrolling.
 */
export default function AccountPage() {
  return (
    <>
      <PageTitle title="Your account">
        Who should never see you, what you agreed to, your payments and your data. Only you can see this page.
      </PageTitle>
      <Suspense fallback={<SheetSkeleton lines={12} />}>
        <Account />
      </Suspense>
    </>
  );
}

const SECTIONS = [
  { id: "privacy", title: "Who should never see you" },
  { id: "avoid-list", title: "Your avoid list" },
  { id: "consents", title: "What you agreed to" },
  { id: "pausing", title: "Pausing" },
  { id: "payments", title: "Payments" },
  { id: "your-data", title: "Your data" },
  { id: "deleting", title: "Deleting your account" },
  { id: "signing-out", title: "Signing out" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"] | "this-account";

async function Account() {
  const { db, user, member, now } = await accountContext();
  if (!member || member.status === "onboarding") return <NotJoinedYet />;

  const [profile, avoidCount, consents, orders, guarded] = await Promise.all([
    getOwnProfile(db, user.id, now),
    avoidListSize(db, user.id),
    currentConsents(db, user.id),
    ordersFor(db, user.id),
    questionTheListGuards(db, user.id, now),
  ]);
  if (!profile) return <NotJoinedYet />;
  // Only someone who answers can ever be asked to pay.
  const fee = profile.canAnswer ? await feeFor(db, user.id, now) : null;
  // The question page offers closing only while the question is still taking answers.
  const waits = guarded
    ? {
        until: guarded.until,
        closable: isAcceptingAnswers({ status: "open", openedAt: guarded.openedAt }, guarded.answers, now),
        questionId: guarded.questionId,
      }
    : null;

  const consentList = consentLines(consents, {
    verification: profile.verification,
    collegeKnown: profile.college !== null,
    required: requiredItemsFor(profile.verification),
  });

  return (
    <>
      <StatusNotice status={profile.status} />
      <Contents />
      <Sheet>
        <div className="divide-y divide-rule">
          <ThisAccount profile={profile} />
          <NeverSee profile={profile} />
          <AvoidList count={avoidCount} waits={waits} roles={profile} />
          <Consents lines={consentList} />
          <Pausing profile={profile} missing={missingForResume(consentList)} />
          <Payments orders={orders} fee={fee} canAnswer={profile.canAnswer} />
          <YourData />
          <Deleting />
          <SigningOut />
        </div>
      </Sheet>
    </>
  );
}

function Section({ id, title, children }: { id: SectionId; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="px-4 py-6 sm:px-6">
      <h2 id={id} className="text-[1.375rem]">
        {title}
      </h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

function titleOf(id: (typeof SECTIONS)[number]["id"]): string {
  return SECTIONS.find((section) => section.id === id)?.title ?? "";
}

/**
 * A list of the sections, because on a phone the last of them is a long way
 * down. It stays folded, so that it costs one line until it is wanted.
 */
function Contents() {
  return (
    <nav aria-label="On this page" className="mb-4">
      <details>
        <summary className="min-h-11 cursor-pointer py-2.5 text-[0.9375rem] font-medium">Go to a section</summary>
        <ul className="grid gap-x-6 text-[0.9375rem] sm:grid-cols-2">
          {SECTIONS.map((section) => (
            <li key={section.id}>
              <a href={`#${section.id}`} className="link inline-flex min-h-11 items-center">
                {section.title}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </nav>
  );
}

function StatusNotice({ status }: { status: MemberStatus }) {
  if (status === "suspended") {
    return (
      <div className="mb-4">
        <Notice problem>
          Your membership is suspended after a review of a complaint about you. Nobody can see you, and you can see
          nobody. Your data, your{" "}
          <Link href="/outbox" className="link">
            notices
          </Link>{" "}
          and this page are still yours. If you think this is a mistake, write to the{" "}
          <Link href="/legal/grievance" className="link">
            Grievance Officer
          </Link>
          .
        </Notice>
      </div>
    );
  }
  if (status === "paused") {
    return (
      <div className="mb-4">
        <Notice>
          Your profile is paused: nobody can see it, and you cannot ask or answer.{" "}
          <a href="#pausing" className="link">
            Resume it
          </a>{" "}
          when you are ready.
        </Notice>
      </div>
    );
  }
  return null;
}

function ThisAccount({ profile }: { profile: OwnProfile }) {
  return (
    <Section id="this-account" title="This account">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>
          Signed in as <strong className="font-semibold [overflow-wrap:anywhere]">{profile.email}</strong>
        </span>
        {profile.isDemo ? <Simulated>Demo persona</Simulated> : null}
      </p>
      <p>
        Your member code is <strong className="font-semibold">{profile.memberCode}</strong>. Quote it if you write to the{" "}
        <Link href="/legal/grievance" className="link">
          Grievance Officer
        </Link>{" "}
        about your account.
      </p>
      <p className="pencil">A member since {dateLabel(profile.joinedAt)}.</p>
      <ul className="flex flex-wrap gap-x-5">
        {/* A suspended member's profile is shown to nobody, and its page would only send them back here. */}
        {profile.status === "suspended" ? null : (
          <li>
            <Link href="/profile" className="link inline-flex min-h-11 items-center">
              Your profile
            </Link>
          </li>
        )}
        <li>
          <Link href="/outbox" className="link inline-flex min-h-11 items-center">
            Your notices
          </Link>
        </li>
      </ul>
    </Section>
  );
}

function NeverSee({ profile }: { profile: OwnProfile }) {
  return (
    <Section id="privacy" title={titleOf("privacy")}>
      <p className="text-ink-soft">
        A group of graduates is full of people who know each other. Choose who you never want to meet here. Each
        choice works both ways: they are never shown your questions or answers, and you are never shown theirs.
      </p>
      <ActionForm action={privacyAction} className="space-y-5">
        <KeepTyped className="space-y-5">
          <fieldset className="space-y-4">
            <legend className="mb-3 text-[0.9375rem] font-medium">Keep me apart from</legend>
            <CheckField
              id="hideFromCollege"
              value="yes"
              defaultChecked={profile.hideFromCollege}
              hint={
                profile.college
                  ? `${profile.college}, in any year.`
                  : "No college is held for you, so this has nothing to compare."
              }
            >
              People from my college
            </CheckField>
            <CheckField
              id="hideFromEmployer"
              value="yes"
              defaultChecked={profile.hideFromEmployer}
              hint="Needs where you work, below."
            >
              People from where I work
            </CheckField>
            <CheckField
              id="hideFromHomeState"
              value="yes"
              defaultChecked={profile.hideFromHomeState}
              hint={`People whose home state is ${profile.homeState}.`}
            >
              People from my home state
            </CheckField>
          </fieldset>
          <TextField
            id="employer"
            label="Where you work"
            hint="Used only to keep colleagues apart. It is never shown to anyone, and never appears on your profile."
            defaultValue={profile.employer ?? ""}
            maxLength={EMPLOYER_MAX_CHARS}
            autoComplete="organization"
          />
        </KeepTyped>
        <p className="pencil">
          A change applies to questions posted from now on. Questions already open stay as they were, so that changing
          a tick can never be used to work out who asked one.
        </p>
        <SubmitButton variant="line" pendingLabel="Saving">
          Save these choices
        </SubmitButton>
      </ActionForm>
    </Section>
  );
}

/** While the avoid list guards an open question of the member's own: until when, whether closing is offered, and where. */
type ClearingWaits = { until: Date; closable: boolean; questionId: string };

function AvoidList({
  count,
  waits,
  roles,
}: {
  count: number;
  waits: ClearingWaits | null;
  roles: { canAsk: boolean; canAnswer: boolean };
}) {
  return (
    <Section id="avoid-list" title={titleOf("avoid-list")}>
      <p>
        Your list holds <Blank>{count}</Blank> {count === 1 ? "address" : "addresses"}.
      </p>
      <p className="text-ink-soft">
        Email addresses of people who must never see you or be shown your questions: an ex, a relative, a manager. It
        works both ways, and they are not told.
      </p>
      <p className="text-ink-soft">
        What is stored is a scrambled form of each address (a hash), never the address itself. That is why the list
        cannot be shown back to you, even here, and why it can only be added to or cleared.
      </p>
      <p className="pencil">
        It matches the address a person joined with, so someone who joins with a different one is not caught. Like the
        choices above, an address added now applies to questions posted from now on.
      </p>
      <ActionForm action={addToAvoidListAction} className="space-y-4">
        <KeepTyped>
          {/* A new list size means the addresses went in, so the box starts empty again. */}
          <WritingField
            key={count}
            id="addresses"
            label="Add addresses"
            hint="One to a line."
            rows={3}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </KeepTyped>
        <SubmitButton variant="line" pendingLabel="Adding">
          Add to my list
        </SubmitButton>
      </ActionForm>
      {count === 0 ? null : waits ? (
        // Said before anything is pressed, in place of a button the server would refuse.
        <div>
          <p className="pencil">{clearingWaits(waits.until, waits.closable)}</p>
          <Link href={`/question/${waits.questionId}`} className="link inline-flex min-h-11 items-center">
            Your question
          </Link>
        </div>
      ) : (
        <ConfirmFirst label="Clear my list" variant="quiet">
          <p className="pencil">
            All {addressCount(count)} will be removed at once. The list cannot be shown back, so any you still want
            would have to be typed again.
          </p>
          {clearingRules(roles).map((rule) => (
            <p key={rule} className="pencil">
              {rule}
            </p>
          ))}
          <ActionForm action={clearAvoidListAction}>
            <SubmitButton variant="line" pendingLabel="Clearing">
              Clear the list
            </SubmitButton>
          </ActionForm>
        </ConfirmFirst>
      )}
    </Section>
  );
}

function Consents({ lines }: { lines: ConsentLine[] }) {
  return (
    <Section id="consents" title={titleOf("consents")}>
      <p className="text-ink-soft">
        Each permission was asked for on its own, and each can be taken back. Every yes and every no is recorded with
        its date, so the record of what you agreed to stays even when your answer changes.
      </p>
      <p className="pencil flex flex-wrap items-center gap-x-2 gap-y-1">
        <Simulated />
        <span>In this demo the eLitmus records are stand-ins, and no email is ever sent.</span>
      </p>
      <ul className="divide-y divide-rule border-y border-rule">
        {lines.map((line) => (
          <ConsentRow key={line.item} line={line} />
        ))}
      </ul>
    </Section>
  );
}

function ConsentRow({ line }: { line: ConsentLine }) {
  const { offer } = line;
  return (
    <li className="py-4">
      <p className="font-medium">{line.label}</p>
      <p className="pencil mt-0.5">{line.explanation}</p>
      <p className="mt-2">{line.answer}</p>
      {line.consequence ? <p className="pencil mt-1">{line.consequence}</p> : null}
      {offer ? (
        <ActionForm action={consentAction} className="mt-3">
          <input type="hidden" name="item" value={line.item} />
          {/* Withdrawing a consent the profile depends on pauses it, and a withdrawn college cannot be given again, so either takes one more tap. */}
          {offer.choice === "withdraw" && line.confirmFirst ? (
            <ConfirmFirst label={offer.label}>
              <SubmitButton variant="line" name="choice" value="withdraw" pendingLabel="Withdrawing">
                Yes, withdraw it
              </SubmitButton>
            </ConfirmFirst>
          ) : (
            <SubmitButton variant="line" name="choice" value={offer.choice} pendingLabel="Saving">
              {offer.label}
            </SubmitButton>
          )}
        </ActionForm>
      ) : null}
    </li>
  );
}

function Pausing({ profile, missing }: { profile: OwnProfile; missing: string[] }) {
  if (profile.status === "suspended") {
    return (
      <Section id="pausing" title={titleOf("pausing")}>
        <p>Your membership is suspended, so it cannot be paused or resumed from here.</p>
      </Section>
    );
  }

  const paused = profile.status === "paused";
  return (
    <Section id="pausing" title={titleOf("pausing")}>
      {paused ? (
        <>
          <p>Your profile is paused. Resuming makes it live again at once.</p>
          {missing.length > 0 ? (
            <p className="pencil">
              To resume, first give again: {listInWords(missing.map((label) => `“${label}”`))}, above.
            </p>
          ) : null}
        </>
      ) : (
        <>
          <p>
            Your profile is live. Pausing hides you without deleting anything, and you can resume whenever you like.
            While you are paused:
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-ink-soft">
            {pauseEffects(profile).map((effect) => (
              <li key={effect}>{effect}</li>
            ))}
          </ul>
        </>
      )}
      <ActionForm action={membershipAction}>
        <SubmitButton
          variant="line"
          name="choice"
          value={paused ? "resume" : "pause"}
          pendingLabel={paused ? "Resuming" : "Pausing"}
        >
          {paused ? "Resume my profile" : "Pause my profile"}
        </SubmitButton>
      </ActionForm>
    </Section>
  );
}

function Payments({ orders, fee, canAnswer }: { orders: OrderLine[]; fee: Fee | null; canAnswer: boolean }) {
  const rows = orders.map(paymentRow);
  return (
    <Section id="payments" title={titleOf("payments")}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Simulated>Test mode</Simulated>
        <span className="pencil">No payment provider is connected. Every payment here is a test, and no money moved.</span>
      </p>
      {canAnswer || rows.length > 0 ? <p className="text-ink-soft">{feeRule()}</p> : null}
      {fee ? <p>{feeStanding(fee)}</p> : null}
      {canAnswer ? null : <p className="text-ink-soft">Asking, reading answers and introducing yourself cost nothing.</p>}
      <p className="font-medium">{paymentsSummary(orders)}</p>
      {rows.length > 0 ? (
        <ul className="divide-y divide-rule border-y border-rule">
          {rows.map((row) => (
            <li key={row.key} className="py-3">
              <p>
                <span className="font-medium">{row.amount}</span> <span className="text-ink-soft">{row.paid}</span>
              </p>
              <p className="pencil mt-0.5">{row.outcome}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

function YourData() {
  return (
    <Section id="your-data" title={titleOf("your-data")}>
      <p className="text-ink-soft">
        Everything held about you, in one file a program can read (JSON): your account and profile, your questions and
        answers, the messages you sent, and your consents, payments and notices.
      </p>
      <p className="pencil">
        Other people&apos;s words are left out, and so is anything about them beyond a first name you have already been
        shown.
      </p>
      {/* A file to save, not a page to visit, so a plain link rather than the app's own navigation. */}
      <a href="/api/me/export" download className={buttonClass("line")}>
        Download my data
      </a>
    </Section>
  );
}

function Deleting() {
  return (
    <Section id="deleting" title={titleOf("deleting")}>
      <p>Deleting is immediate, and it cannot be undone. If you want a copy of your data, download it first.</p>
      <h3 className="pt-1 text-[1.0625rem]">What is erased</h3>
      <ul className="list-disc space-y-1.5 pl-5 text-ink-soft">
        {ERASED.map((what) => (
          <li key={what}>{what}</li>
        ))}
      </ul>
      <h3 className="pt-1 text-[1.0625rem]">What stays, and why</h3>
      <ul className="list-disc space-y-1.5 pl-5">
        {STAYS.map((stays) => (
          <li key={stays.what}>
            <span className="text-ink-soft">{stays.what}</span> <span className="pencil">Why: {stays.why}</span>
          </li>
        ))}
      </ul>
      <p className="pencil">
        Deleting cannot reach anything another person has already copied or screenshotted. The{" "}
        <Link href="/legal/privacy" className="link">
          privacy page
        </Link>{" "}
        says more about what stays after an account is deleted.
      </p>
      <ActionForm action={deleteAccountAction}>
        <ConfirmPhrase />
      </ActionForm>
    </Section>
  );
}

function SigningOut() {
  return (
    <Section id="signing-out" title={titleOf("signing-out")}>
      <p className="text-ink-soft">Signing out ends your session on this device. Nothing else changes.</p>
      <form action={signOutAction}>
        <SubmitButton variant="line" pendingLabel="Signing out">
          Sign out
        </SubmitButton>
      </form>
    </Section>
  );
}

/** Someone who has an account but has not finished joining: nothing to set yet, but their data and the way out are theirs. */
function NotJoinedYet() {
  return (
    <>
      <div className="mb-4">
        <Notice>
          You have not finished joining, so there is no profile here yet.{" "}
          <Link href="/join" className="link">
            Carry on joining
          </Link>
          .
        </Notice>
      </div>
      <Sheet>
        <div className="divide-y divide-rule">
          <YourData />
          <Deleting />
          <SigningOut />
        </div>
      </Sheet>
    </>
  );
}
