import { AUTO_HIDE_CATEGORIES, REPORT_CATEGORY_LABELS } from "@/config/options";

/**
 * What a member reads before and after blocking or reporting. Kept apart from
 * the form and its actions so that tests can check the very words the screen
 * shows.
 */

export const BLOCKED_SENTENCE = "Blocked. Neither of you can see the other here any more.";

/**
 * What the writer of an answer reads once he has taken it back, from his
 * Seen-by list (`takeBackAnswer` in src/server/safety.ts) or from a menu that
 * names the answer (`blockByAnswer`). It speaks of his answer and nothing
 * else, so it is true whoever asked: the person who asked may still see his
 * profile through something else between them, which he may not know of. It
 * never calls this a block, because it is not one.
 */
export const TAKEN_BACK_SENTENCE =
  "Done. Your answer no longer shows your profile to the person who asked, and they can no longer introduce themselves to you through it.";

/** The sentence after Block in a menu that names his answer, for what the server did (`BlockByAnswerOutcome`). */
export function blockedSentence(outcome: "blocked" | "taken_back"): string {
  return outcome === "blocked" ? BLOCKED_SENTENCE : TAKEN_BACK_SENTENCE;
}

/**
 * What "Stop showing my profile to this person" says before he presses it, on
 * the Seen-by line of someone whose question he answered and who has not
 * introduced herself. Every part is true whoever she is: it takes his answer
 * back, which she will see on her question page; it is not a block, so a
 * question she asks later can still reach him; and it cannot be undone.
 */
export const STOP_SHOWING_EXPLAINED =
  "The person who asked will no longer be able to open your profile through this answer, or introduce themselves to " +
  "you through it. Your answer stays on their page, marked as taken back by its writer. This is not a block: a " +
  "question they ask later can still reach you. It cannot be undone.";

/** The report kinds that hide a profile before anyone has looked, in the words of the report form. */
const HIDES_AT_ONCE = AUTO_HIDE_CATEGORIES.map((category) => `"${REPORT_CATEGORY_LABELS[category]}"`).join(" or ");

/**
 * What the report form says before anyone sends a report. It names every case
 * in which a report of a serious kind hides nobody (`fileReport` and
 * `reportByAnswer` in src/server/safety.ts): a second report from the same
 * account about someone one of its reports already hid; a reporter whose own
 * profile is paused or hidden; and a report sent from the page of an
 * introduction she made through his answer, unless that introduction is still
 * going or he replied to it. The words are the same for every member and on
 * every page, so the form never promises more than the server does, and says
 * nothing about the person being reported.
 */
export const REPORT_FORM_NOTE =
  "A person reads every report, and the person you report is not told who sent it. " +
  `A report of ${HIDES_AT_ONCE} hides their profile from everyone at once, until it has been reviewed. ` +
  "It does so once for each person you report from this account, and not while your own profile is paused or hidden. " +
  "If you send it from the page of an introduction they made through your answer to their question, it does so " +
  "only while that introduction lasts or once you have replied to it.";

/**
 * What the reporter reads once a report is filed. It says the profile is
 * hidden only when the report hid it. Through an answer that can happen only
 * while the writer's own screens name the person who asked (she introduced
 * herself through that very answer, and it is still going or he replied), so
 * the words never tell him anything about who asked.
 */
export function reportFiledSentence(hiddenNow: boolean): string {
  return hiddenNow
    ? "Thank you. Your report has been sent and a person will read it. Their profile is hidden from everyone until then."
    : "Thank you. Your report has been sent and a person will read it.";
}
