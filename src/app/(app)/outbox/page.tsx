import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Simulated } from "@/components/ui/Marks";
import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { listNotices } from "@/server/inbox";

import { accountContext } from "../account/context";

import { MarkRead } from "./MarkRead";
import { noticeRow, noticesSummary, type NoticeRow } from "./outbox-view";

export const metadata: Metadata = { title: "Your notices" };

/**
 * Everything the product would have emailed the member. No email is sent in
 * this prototype, so the messages are kept and shown here instead, under a
 * label that says so.
 */
export default function OutboxPage() {
  return (
    <>
      <PageTitle title="Your notices">What the app would have sent you by email, newest first.</PageTitle>
      <Suspense fallback={<SheetSkeleton />}>
        <Notices />
      </Suspense>
    </>
  );
}

async function Notices() {
  const { db, user } = await accountContext();
  const notices = await listNotices(db, user.id);
  const rows = notices.map(noticeRow);
  const newest = notices[0];

  return (
    <>
      <p className="pencil mb-4 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Simulated>Instead of email</Simulated>
        <span>This demo sends no email. Each notice here stands in for one, and none of them left the app.</span>
      </p>
      <Sheet>
        <p className="border-b border-rule px-4 py-3 font-medium sm:px-6">{noticesSummary(rows)}</p>
        {rows.length === 0 ? (
          <p className="px-4 py-5 text-ink-soft sm:px-6">
            When something happens to your questions, answers or introductions, a notice appears here.
          </p>
        ) : (
          <ul className="divide-y divide-rule">
            {rows.map((row) => (
              <NoticeItem key={row.key} row={row} />
            ))}
          </ul>
        )}
      </Sheet>
      {/* Marked read after the page appears, never while it is drawn. */}
      {newest && rows.some((row) => row.isNew) ? <MarkRead newestId={newest.id} /> : null}
    </>
  );
}

function NoticeItem({ row }: { row: NoticeRow }) {
  return (
    <li className="px-4 py-4 sm:px-6">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {row.isNew ? <span className="text-[0.8125rem] font-semibold">New</span> : null}
        <span className="font-medium">{row.subject}</span>
      </p>
      <p className="mt-1 text-ink-soft">{row.body}</p>
      <p className="pencil mt-1">
        <time dateTime={row.at}>{row.when}</time>
      </p>
      {row.link ? (
        <p>
          <Link href={row.link.href} className="link inline-flex min-h-11 items-center">
            {row.link.label}
          </Link>
        </p>
      ) : null}
    </li>
  );
}
