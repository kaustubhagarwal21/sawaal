import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/ui/ActionForm";
import { Notice } from "@/components/ui/Marks";
import { PageTitle, Sheet, Written } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { GRIEVANCE_DAYS, REFUND_IF_SILENT_DAYS, TAKEDOWN_HOURS } from "@/config/rules";
import { founderContext } from "@/server/context";
import { listReports, type ReportLine } from "@/server/safety";

import { decideReportAction } from "./actions";
import { DONE_WORDS, momentLabel, personOrGone, splitQueue } from "./queue";

export const metadata: Metadata = { title: "Moderation" };

/**
 * The moderation queue: every report, the time by which it must be dealt
 * with, and what was done. Reports still waiting come first, the one due
 * soonest at the top; decided ones follow, more quietly.
 */
export default function ModerationPage() {
  return (
    <>
      <PageTitle title="Moderation">Every report, the time by which it must be dealt with, and what was done.</PageTitle>
      <Suspense fallback={<SheetSkeleton />}>
        <Queue />
      </Suspense>
    </>
  );
}

async function Queue() {
  const { db, user, now } = await founderContext();
  const listed = await listReports(db, user.id, now);
  if (!listed.ok) return <Notice problem>{listed.message}</Notice>;
  const { waiting, decided } = splitQueue(listed.reports);

  return (
    <div className="space-y-10">
      <section aria-labelledby="waiting" className="space-y-3">
        <header>
          <h2 id="waiting" className="text-[1.5rem]">
            Waiting for a decision
          </h2>
          <p className="pencil mt-1 max-w-[36rem]">
            A report of an intimate image or of a fake profile must be acted on within {TAKEDOWN_HOURS} hours. It hides
            the profile the moment it is filed only in the cases the{" "}
            <Link href="/legal/grievance" className="link">
              grievance page
            </Link>{" "}
            lists, so each report below says whether a report is keeping the profile hidden now. Every other report
            must be closed within {GRIEVANCE_DAYS} days.
          </p>
        </header>
        {waiting.length === 0 ? (
          <Notice>Nothing is waiting. A new report appears here with the time by which it must be dealt with.</Notice>
        ) : (
          <>
            <p className="max-w-[36rem] text-ink-soft">
              Dismiss if nothing was wrong: a profile hidden by this report alone is shown again. Warn to do the same
              and send the member a reminder of the rules. Suspend to remove the member: every introduction of theirs
              ends. The person who reported is told only that their report was reviewed.
            </p>
            <p className="max-w-[36rem] text-ink-soft">
              A warning upholds the report as a suspension does. When an upheld report is about an introduction, the
              fee paid for it is returned only if the member reported is the one who introduced themselves. A
              suspension also returns the fee of every conversation it ends with someone who paid to talk to the
              member. If the member suspended is the one who paid, the fee still goes back once{" "}
              {REFUND_IF_SILENT_DAYS} days have passed since the yes with nothing written by the asker.
            </p>
            <Sheet>
              <ul className="divide-y divide-rule">
                {waiting.map((report) => (
                  <WaitingReport key={report.id} report={report} />
                ))}
              </ul>
            </Sheet>
          </>
        )}
      </section>

      {decided.length > 0 ? (
        <section aria-labelledby="decided" className="space-y-3">
          <h2 id="decided" className="text-[1.25rem]">
            Decided
          </h2>
          <ul className="space-y-2">
            {decided.map((report) => (
              <li key={report.id} className="pencil">
                <span className="font-medium text-ink-soft">{report.action ? DONE_WORDS[report.action] : "Decided"}.</span>{" "}
                {report.categoryLabel}, about {personOrGone(report.subjectName)}, reported by{" "}
                {personOrGone(report.reporterName)} on {momentLabel(report.createdAt)}.
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function WaitingReport({ report }: { report: ReportLine }) {
  return (
    <li className="px-4 py-4 sm:px-6">
      <h3 className="text-[1.1875rem] leading-7">{report.categoryLabel}</h3>
      <p className="pencil">
        Filed {momentLabel(report.createdAt)}
        {report.status === "acknowledged" ? ". Seen, not yet decided." : "."}
      </p>
      <div className="mt-2">
        {report.overdue ? (
          <Notice problem>Due by {momentLabel(report.dueBy)}. That time has passed.</Notice>
        ) : (
          <p>
            Due by <span className="font-semibold">{momentLabel(report.dueBy)}</span>.
          </p>
        )}
      </div>
      <p className="mt-2">
        About <span className="font-medium">{personOrGone(report.subjectName)}</span>, reported by{" "}
        {personOrGone(report.reporterName)}.{" "}
        {/* Only the hide a report sets is known here: a suspended or paused member is out of view without it. */}
        {report.subjectId === null
          ? ""
          : report.subjectHidden
            ? "A report is keeping their profile hidden."
            : "No report is keeping their profile hidden."}
      </p>
      {report.details === "" ? (
        <p className="pencil mt-2">No details were given.</p>
      ) : (
        <Written className="mt-2">{report.details}</Written>
      )}
      <ActionForm action={decideReportAction.bind(null, report.id)} className="mt-3">
        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton name="action" value="dismissed" variant="line" small>
            Dismiss
          </SubmitButton>
          <SubmitButton name="action" value="warned" variant="line" small>
            Warn
          </SubmitButton>
          <SubmitButton name="action" value="suspended" variant="mark" small>
            Suspend
          </SubmitButton>
        </div>
      </ActionForm>
    </li>
  );
}
