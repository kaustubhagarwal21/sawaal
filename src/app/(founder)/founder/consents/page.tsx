import type { Metadata } from "next";
import { Suspense } from "react";

import { PageTitle, Sheet } from "@/components/ui/Paper";
import { SheetSkeleton } from "@/components/ui/Skeleton";
import { DEMO_MODE } from "@/config/demo";
import { consentCounts } from "@/server/consents";
import { founderContext } from "@/server/context";

export const metadata: Metadata = { title: "Consents" };

const INDIAN_DIGITS = new Intl.NumberFormat("en-IN");

/**
 * The consent log, as totals. The founder can see how many members say yes
 * or no to each thing they are asked, and never what any one member chose.
 */
export default function ConsentsPage() {
  return (
    <>
      <PageTitle title="Consents">How many members say yes, and how many say no, to each thing they are asked.</PageTitle>
      <Suspense fallback={<SheetSkeleton />}>
        <ConsentTotals />
      </Suspense>
    </>
  );
}

async function ConsentTotals() {
  const { db } = await founderContext();
  const counts = await consentCounts(db);

  return (
    <div className="space-y-5">
      <p className="max-w-[38rem]">
        The consent ledger is append-only. Every yes or no a member gives is written as a new row, with the time and
        the version of the notice they read, and no row is ever changed or deleted. A member&apos;s latest answer to an
        item is the one that counts, so someone who agreed and later withdrew is counted once, as a refusal. This page
        shows totals only, never one member&apos;s choices.
      </p>
      <Sheet>
        <table className="w-full text-[0.9375rem]">
          <caption className="sr-only">Members granting and refusing each consent, by their latest answer</caption>
          <thead>
            <tr className="border-b border-rule">
              <th scope="col" className="py-2 pl-4 pr-2 text-left font-medium sm:pl-6">
                Item
              </th>
              <th scope="col" className="px-2 py-2 text-right font-medium sm:px-4">
                Granted
              </th>
              <th scope="col" className="py-2 pl-2 pr-4 text-right font-medium sm:pr-6">
                Refused
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {counts.map((row) => (
              <tr key={row.item}>
                <th scope="row" className="py-2 pl-4 pr-2 text-left font-normal sm:pl-6">
                  {row.label}
                </th>
                <td className="px-2 py-2 text-right align-top tabular-nums sm:px-4">
                  {INDIAN_DIGITS.format(row.granted)}
                </td>
                <td className="py-2 pl-2 pr-4 text-right align-top tabular-nums sm:pr-6">
                  {INDIAN_DIGITS.format(row.refused)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Sheet>
      <p className="pencil max-w-[38rem]">
        A member who has never been asked an item is not counted for it.
        {DEMO_MODE ? " The members counted here are invented demo personas." : ""}
      </p>
    </div>
  );
}
