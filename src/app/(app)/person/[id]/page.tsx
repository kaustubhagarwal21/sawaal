import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { looksLikeId } from "@/components/safety/ids";
import { BlockReport, type BlockReportTarget } from "@/components/safety/BlockReport";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { memberContext } from "@/server/context";
import { getProfileFor, type ProfileView } from "@/server/profiles";

import { myAnswerIntroducedBy } from "../../introductions/lookups";
import { ProfileCard } from "../ProfileCard";

export const metadata: Metadata = { title: "Profile" };

/**
 * One member's profile, as the viewer may see it now.
 *
 * Nobody can browse to a profile: this page opens only when the server's
 * visibility rule says so (she is reading his answer, or someone introduced
 * themselves), and opening it is recorded so that its owner sees it in
 * their Seen-by list.
 */
export default function PersonPage(props: PageProps<"/person/[id]">) {
  return (
    <Suspense fallback={<SheetSkeleton lines={8} />}>
      <Person params={props.params} />
    </Suspense>
  );
}

async function Person({ params }: { params: PageProps<"/person/[id]">["params"] }) {
  const { db, member, now } = await memberContext();
  const { id } = await params;
  if (!looksLikeId(id)) notFound();

  // Every profile this member may not see is not found, whatever the
  // reason. A page that said "you blocked this person" would let a writer
  // with a block made through his answer before he was told who asked (as
  // such a block once could be) try ids until it confirmed who she was.
  const view = await getProfileFor(db, member.userId, id, now, { recordView: true });
  if (!view) notFound();

  if (view.access === "self") {
    return (
      <>
        <PageTitle title="Your profile">
          This is how your profile looks to someone who can see all of it.{" "}
          <Link href="/profile" className="link">
            Change it
          </Link>
          .
        </PageTitle>
        <Sheet>
          <ProfileCard view={view} />
        </Sheet>
      </>
    );
  }

  // The writer of an answer acts against the person who asked it through his
  // own answer, so a report carries the introduction it came from (see
  // BlockReport). Only an introduction that still names her to him counts, so
  // Block on this page always blocks the person it shows.
  const answerId = await myAnswerIntroducedBy(db, member.userId, id, now);
  const target: BlockReportTarget = answerId ? { kind: "answer", answerId } : { kind: "member", memberId: id };

  return (
    <>
      <PageTitle title={`${view.profile.firstName}, ${view.profile.age}`}>{titleSentence(view)}</PageTitle>
      <Sheet>
        <ProfileCard view={view} />
      </Sheet>
      {view.access === "intro" ? (
        <p className="pencil mt-4 max-w-[36rem]">
          A web page cannot stop screenshots. What {view.profile.firstName} has shown you is for you alone.
        </p>
      ) : null}
      <div className="mt-6">
        <BlockReport target={target} />
      </div>
    </>
  );
}

function titleSentence(view: ProfileView): string {
  return view.access === "intro"
    ? "This is what they chose to show before you say yes. The rest appears if you do."
    : "Nobody is listed here. You can see this profile because of a question and an answer between you, and only for as long as that lasts.";
}
