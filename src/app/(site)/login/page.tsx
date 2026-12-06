import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { TextField } from "@/components/ui/Field";
import { Notice, Simulated } from "@/components/ui/Marks";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { APP_NAME } from "@/config/brand";
import { DEMO_MODE, DEMO_PASSWORD, FOUNDER_KEY, demoEmail } from "@/config/demo";
import { EVALUATORS } from "@/demo/personas";
import { signInAction, signInAsPersonaAction, signOutAction } from "@/server/auth/actions";
import { visitorContext } from "@/server/context";

import { KeepEntries } from "../join/KeepEntries";

export const metadata: Metadata = { title: "Sign in" };

/**
 * Signing in. In the demonstration the demo accounts come first, each with
 * one tap to sign in and a sentence on what it shows, because the people
 * reviewing the prototype are asked to try it as these accounts. Their shared
 * password is printed here too, for anyone who would rather type it.
 */
export default function LoginPage() {
  return (
    <div>
      <PageTitle title="Sign in">
        {DEMO_MODE
          ? "This is a demonstration: step into one of the invented accounts below with one tap, or sign in with an email address and password."
          : "With the email address and password you joined with."}
      </PageTitle>
      <Suspense fallback={null}>
        <SignedInAs />
      </Suspense>
      {DEMO_MODE ? <DemoAccounts /> : null}
      <PasswordForm />
    </div>
  );
}

/** For someone who is signed in already: who they are, the way back, and signing out. */
async function SignedInAs() {
  const { user } = await visitorContext();
  if (!user) return null;
  const founder = user.role === "founder";

  return (
    <div className="mb-8">
      <Notice>
        <p>
          You are signed in as <strong className="font-semibold text-ink">{founder ? "the founder" : user.displayName}</strong>
          {user.isDemo ? ", an invented demo account" : ""}.{" "}
          <Link href={founder ? "/founder" : "/home"} className="link">
            Carry on as {founder ? "the founder" : user.displayName}
          </Link>
          {DEMO_MODE ? ", or choose someone else below." : "."}
        </p>
        <form action={signOutAction} className="mt-2">
          <SubmitButton variant="quiet" pendingLabel="Signing out">
            Sign out
          </SubmitButton>
        </form>
      </Notice>
    </div>
  );
}

/** DEMO ONLY. One door for each account a reviewer is asked to try, and the shared password. */
function DemoAccounts() {
  return (
    <section aria-labelledby="sign-in-as" className="mb-10">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="sign-in-as" className="text-[1.5rem]">
          Sign in as someone
        </h2>
        <Simulated>Demo accounts</Simulated>
      </div>
      <p className="mb-3 max-w-[36rem] text-ink-soft">
        Each is an invented person, set at a different moment so that you can see one part of {APP_NAME} without waiting
        for anyone.
      </p>
      <Sheet>
        <ul className="divide-y divide-rule">
          {EVALUATORS.map((persona) => (
            <Door
              key={persona.key}
              persona={persona.key}
              name={persona.firstName}
              label="Demo persona"
              button={`Sign in as ${persona.firstName}`}
            >
              {persona.shows}
            </Door>
          ))}
          <Door persona={FOUNDER_KEY} name="The founder" label="Demo account" button="Sign in as the founder">
            Runs it. What the pilot costs and earns, the reports waiting to be reviewed, and the consent log.
          </Door>
        </ul>
        <p className="pencil border-t border-rule px-4 py-3 sm:px-6">
          <Simulated>Demo</Simulated> To type it in instead, use the form below with the address under a name and the
          password <strong className="select-all font-semibold text-ink">{DEMO_PASSWORD}</strong>, which every demo
          account shares. For example{" "}
          <strong className="select-all font-semibold text-ink [overflow-wrap:anywhere]">{demoEmail("ananya")}</strong>.
        </p>
      </Sheet>
    </section>
  );
}

/** One account to step into: who it is, what it shows, and one tap to sign in as it. */
function Door({
  persona,
  name,
  label,
  button,
  children,
}: {
  persona: string;
  name: string;
  label: string;
  button: string;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
      <div className="min-w-0 max-w-[26rem]">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-ink">{name}</span>
          <Simulated>{label}</Simulated>
        </p>
        <p className="mt-1 text-ink-soft">{children}</p>
        <p className="pencil mt-1 [overflow-wrap:anywhere]">{demoEmail(persona)}</p>
      </div>
      <form action={signInAsPersonaAction} className="shrink-0">
        <input type="hidden" name="persona" value={persona} />
        <SubmitButton variant="line" pendingLabel="Signing in" className="w-full sm:w-auto">
          {button}
        </SubmitButton>
      </form>
    </li>
  );
}

function PasswordForm() {
  return (
    <section aria-labelledby="with-password">
      <h2 id="with-password" className="mb-3 text-[1.5rem]">
        {DEMO_MODE ? "Or sign in with a password" : "Your email and password"}
      </h2>
      <Sheet className="px-4 py-5 sm:px-6">
        <ActionForm action={signInAction} className="space-y-5">
          <KeepEntries className="space-y-5">
            <TextField id="email" label="Email address" type="email" autoComplete="email" required />
            <TextField id="password" label="Password" type="password" autoComplete="current-password" required />
          </KeepEntries>
          <SubmitButton pendingLabel="Signing in">Sign in</SubmitButton>
        </ActionForm>
        <p className="mt-5 text-ink-soft">
          New here?{" "}
          <Link href="/join" className="link">
            Join {APP_NAME}
          </Link>
          .
        </p>
      </Sheet>
    </section>
  );
}
