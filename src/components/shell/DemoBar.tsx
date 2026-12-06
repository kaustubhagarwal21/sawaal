import Link from "next/link";

import { Simulated } from "@/components/ui/Marks";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DEMO_MODE } from "@/config/demo";
import { letAnEveningPassAction, resetDemoAction } from "@/demo/actions";
import { signOutAction } from "@/server/auth/actions";
import { visitorContext } from "@/server/context";

/**
 * A strip across the top of every signed-in screen in demo mode. It says who
 * the visitor is signed in as (a demo persona is an invented person, and the
 * strip says so) and offers the things only a demo has: switching to another
 * persona, signing out in one tap, and the demo's own clock. Nobody reviewing
 * the app can wait a day for answers, so "Let an evening pass" moves the
 * clock on by one evening, and "Reset the demo" puts the five evaluator
 * personas back as they started.
 *
 * It reads the session and the database, so it must be rendered inside <Suspense>.
 */
export async function DemoBar() {
  if (!DEMO_MODE) return null;
  const { user, now } = await visitorContext();
  if (!user) return null;

  return (
    <aside
      aria-label="Demonstration"
      className="mb-5 border border-dashed border-graphite px-3 py-2 text-[0.875rem] text-ink-soft"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p>
          You are signed in as <strong className="font-semibold text-ink">{user.displayName}</strong>
          {user.isDemo ? ", an invented demo persona." : "."}
        </p>
        <div className="flex items-center gap-4">
          <Link href="/login" className="link">
            Switch persona
          </Link>
          <form action={signOutAction}>
            <button type="submit" className="link cursor-pointer">
              Sign out
            </button>
          </form>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-dashed border-graphite pt-2">
        <p>
          Demo time:{" "}
          <time dateTime={now.toISOString()} className="font-semibold text-ink">
            {demoTimeInWords(now)}
          </time>{" "}
          <Simulated />
        </p>
        <div className="flex flex-wrap items-center gap-x-4">
          <form action={letAnEveningPassAction}>
            <SubmitButton variant="line" pendingLabel="Moving the clock">
              Let an evening pass
            </SubmitButton>
          </form>
          <form action={resetDemoAction}>
            <SubmitButton variant="quiet" pendingLabel="Resetting">
              Reset the demo
            </SubmitButton>
          </form>
        </div>
      </div>
    </aside>
  );
}

/** The demo city is Bengaluru, so its clock is read in India's time, whatever the server's own zone. */
const CITY_TIME_ZONE = "Asia/Kolkata";

const DATE_AND_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: CITY_TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h12",
});

const HOUR_OF_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: CITY_TIME_ZONE, hour: "numeric", hourCycle: "h23" });

/**
 * "Sunday evening, 6 December, 7:40 pm": the part of the day says at a glance
 * how far an evening has moved things. The time is written as every other
 * time in the app is, so the bar and a conversation never disagree in form.
 */
function demoTimeInWords(now: Date): string {
  const parts = DATE_AND_TIME.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((piece) => piece.type === type)?.value ?? "";
  const hour = Number(HOUR_OF_DAY.formatToParts(now).find((piece) => piece.type === "hour")?.value ?? 0);
  const partOfDay = hour < 5 ? "night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
  return `${part("weekday")} ${partOfDay}, ${part("day")} ${part("month")}, ${part("hour")}:${part("minute")} ${part("dayPeriod").toLowerCase()}`;
}
