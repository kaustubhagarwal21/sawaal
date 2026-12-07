import { ANSWER_TAG_LABELS, type AnswerTag } from "@/config/options";
import { REPORT_PERIODS_DAYS } from "@/config/rules";
import { oneIn } from "@/lib/odds";
import { addDays } from "@/lib/time";
import type { MyAnswer } from "@/server/answers";
import type { Readout } from "@/server/readout";

/**
 * What the Readout says, worked out from the server's results so that each
 * piece can be tested on its own. Nothing here reads the database or the clock.
 *
 * The Readout is a member's private account of his own answers. It is never
 * a score and never a ranking against anyone else.
 */

export type PeriodSummary = {
  days: number;
  /** Answers he wrote in the period. The next four always add up to this. */
  written: number;
  read: number;
  notReadInTime: number;
  waiting: number;
  /** Answers he took back ("Stop showing my profile to this person"), whether or not they had been read. */
  takenBack: number;
  /** Introductions made to him in the period. */
  introductions: number;
};

/** After `days` ago and not after `now`: the window the server counts in. */
function inLast(days: number, at: Date, now: Date): boolean {
  return at > addDays(now, -days) && at <= now;
}

/**
 * One summary for each period in REPORT_PERIODS_DAYS.
 *
 * The states of his answers are counted from his own list of answers (the
 * same states he sees on his home screen), so read, not read in time, waiting
 * and taken back add up to what he wrote. An answer that led to an
 * introduction was read first, so it counts as read. One he took back counts
 * only as taken back, as his list shows it. Introductions come from the
 * Readout, whose `week` and `month` are the first and second of
 * REPORT_PERIODS_DAYS.
 */
export function periodSummaries(
  readout: Pick<Readout, "mine">,
  answers: readonly Pick<MyAnswer, "createdAt" | "state">[],
  now: Date,
): PeriodSummary[] {
  const [shorter, longer] = REPORT_PERIODS_DAYS;
  const periods = [
    { days: shorter, introductions: readout.mine.week.introductions },
    { days: longer, introductions: readout.mine.month.introductions },
  ];

  return periods.map(({ days, introductions }) => {
    const written = answers.filter((answer) => inLast(days, answer.createdAt, now));
    const inState = (...states: MyAnswer["state"][]) => written.filter((answer) => states.includes(answer.state)).length;
    return {
      days,
      written: written.length,
      read: inState("read", "introduced"),
      notReadInTime: inState("not_read_in_time"),
      waiting: inState("waiting"),
      takenBack: inState("taken_back"),
      introductions,
    };
  });
}

/**
 * The sentence that separates luck from signal, as parts for the page to set.
 *
 * none_in_city  nobody in the city had an introduction in the period
 * chance        "about 1 in 9 answers led to an introduction; at that rate
 *               about 6 in 10 people who wrote 4 answers would have had none"
 */
export type LuckLine =
  | { kind: "none_in_city"; days: number }
  | { kind: "chance"; days: number; rate: string; share: string; everyone: boolean; answers: number };

export function luckLine(luck: Readout["luck"]): LuckLine | null {
  if (luck === null) return null;
  // The server works luck out over the longer period.
  const days = REPORT_PERIODS_DAYS[REPORT_PERIODS_DAYS.length - 1];
  const rate = oneIn(luck.cityRate);
  if (rate === null) return { kind: "none_in_city", days };
  return {
    kind: "chance",
    days,
    rate,
    share: luck.inTen,
    everyone: luck.inTen === "nearly everyone",
    answers: luck.answers,
  };
}

export type TagLine = { tag: AnswerTag; label: string; count: number };

/** Readers' tags in words, most used first as the server sends them. Null while they are withheld. */
export function tagLines(tags: Readout["tags"]): TagLine[] | null {
  if (tags === null) return null;
  return tags.map((entry) => ({ tag: entry.tag, label: ANSWER_TAG_LABELS[entry.tag], count: entry.count }));
}
