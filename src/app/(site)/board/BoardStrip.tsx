import Link from "next/link";
import { Suspense } from "react";

import { Simulated } from "@/components/ui/Marks";
import { Sheet } from "@/components/ui/Paper";
import { DEMO_MODE } from "@/config/demo";
import { cityName } from "@/config/options";
import { getBoard } from "@/server/board";
import { boardContext } from "@/server/context";

import { BOARD_CITY, percentInWords, plural, ratioInWords } from "./figures";

/**
 * Three of the Board's figures for the front page, so that the city's real
 * shape is in view before anyone signs up, with the way to the rest.
 */
export function BoardStrip() {
  return (
    <section aria-labelledby="board-strip" className="mt-12">
      <h2 id="board-strip" className="mb-3 text-[1.5rem]">
        {cityName(BOARD_CITY)} in three numbers
      </h2>
      <Suspense fallback={<p className="pencil">Counting the city&apos;s numbers.</p>}>
        <StripFigures />
      </Suspense>
    </section>
  );
}

async function StripFigures() {
  const { db, now } = await boardContext();
  const board = await getBoard(db, BOARD_CITY, now);
  const { allowance } = board.numbers;

  return (
    <Sheet>
      <div className="grid divide-y divide-rule sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Figure value={ratioInWords(board.answerersPerAsker)} label="answerers for every asker" />
        <Figure
          value={percentInWords(board.periods.week.shareRead)}
          label={`answers read, of those written in the ${board.periods.week.days} days to the end of yesterday`}
        />
        <Figure value={String(allowance)} label={`${plural(allowance, "answer")} for each answerer this week`} />
      </div>
      <p className="pencil border-t border-rule px-4 py-3 sm:px-6">
        Counted from the record, not promised. {DEMO_MODE ? <Simulated>Invented city</Simulated> : null}{" "}
        <Link href="/board" className="link">
          See all the numbers
        </Link>
      </p>
    </Sheet>
  );
}

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <p className="px-4 py-4 sm:px-5">
      <span className="block font-serif text-[2rem] leading-tight text-ink">{value}</span>
      <span className="mt-1 block text-ink-soft">{label}</span>
    </p>
  );
}
