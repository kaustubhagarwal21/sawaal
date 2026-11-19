import Link from "next/link";

import { DEMO_MODE } from "@/config/demo";
import { signOutAction } from "@/server/auth/actions";
import { getCurrentUser } from "@/server/auth/current-user";

/**
 * A strip across the top of every signed-in screen in demo mode. It says who
 * the visitor is signed in as (a demo persona is an invented person, and the
 * strip says so) and offers the two things only a demo has: switching to
 * another persona, and signing out in one tap.
 *
 * It reads the session, so it must be rendered inside <Suspense>.
 */
export async function DemoBar() {
  if (!DEMO_MODE) return null;
  const user = await getCurrentUser();
  if (!user) return null;

  return (
    <aside
      aria-label="Demonstration"
      className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border border-dashed border-graphite px-3 py-2 text-[0.875rem] text-ink-soft"
    >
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
    </aside>
  );
}
