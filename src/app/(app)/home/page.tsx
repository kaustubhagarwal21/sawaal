import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AnswererHome } from "@/app/(app)/answer/AnswererHome";
import { Notice } from "@/components/ui/Marks";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { memberContext } from "@/server/context";
import { unreadNoticeCount } from "@/server/inbox";

import { AskerHome } from "./AskerHome";
import { NoticesLine } from "./NoticesLine";

export const metadata: Metadata = { title: "Home" };

/**
 * A member's first screen. What it shows follows what the member may do:
 * asking, answering, or both (asking first). Roles come from the city's
 * numbers, not from gender, so the page never assumes which one it is.
 */
export default function HomePage() {
  return (
    <Suspense fallback={<SheetSkeleton />}>
      <MemberHome />
    </Suspense>
  );
}

async function MemberHome() {
  const context = await memberContext();
  const { db, member } = context;
  const unreadNotices = await unreadNoticeCount(db, member.userId);

  return (
    <>
      {member.status === "paused" ? (
        <div className="mb-6">
          <Notice>
            Your profile is paused, so nobody can see it and you cannot ask or answer. You can turn it back on from{" "}
            <Link href="/account" className="link">
              your account page
            </Link>
            .
          </Notice>
        </div>
      ) : null}

      {member.canAsk ? (
        <AskerHome context={context} unreadNotices={unreadNotices} />
      ) : (
        <>
          {/* The answering half has its own headings; this keeps one title for the page. */}
          <h1 className="sr-only">Home</h1>
          <NoticesLine count={unreadNotices} />
        </>
      )}

      {member.canAnswer ? (
        <Suspense fallback={<SheetSkeleton />}>
          <AnswererHome />
        </Suspense>
      ) : null}
    </>
  );
}
