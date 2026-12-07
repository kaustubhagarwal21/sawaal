import { APP_NAME } from "@/config/brand";
import { AUTO_HIDE_CATEGORIES, REPORT_CATEGORIES, REPORT_CATEGORY_LABELS } from "@/config/options";
import { FORMER_TAKEDOWN_HOURS, GRIEVANCE_DAYS, TAKEDOWN_HOURS, TAKEDOWN_ORDER_HOURS } from "@/config/rules";
import { listInWords } from "@/lib/stub";

import { DOCS_UPDATED, OPERATOR, type Doc } from "./types";

/** The report categories that can hide a profile at once, in the words the report form uses. */
const AUTO_HIDE_LABELS = listInWords(AUTO_HIDE_CATEGORIES.map((category) => `"${REPORT_CATEGORY_LABELS[category]}"`));

/**
 * The grievance page.
 *
 * Indian rules require a named Grievance Officer and set time limits for
 * acting on complaints. The limits here are the ones in force since
 * 20 February 2026, read from the constants the moderation queue uses.
 */
export const GRIEVANCE_DOC: Doc = {
  slug: "grievance",
  title: "Complaints and the Grievance Officer",
  updated: DOCS_UPDATED,
  summary:
    `You can report a person from every profile, every answer you read and every conversation, or write to the Grievance Officer. ` +
    `A complaint about an intimate image or about someone pretending to be another person is acted on within ${TAKEDOWN_HOURS} hours, and every complaint is closed within ${GRIEVANCE_DAYS} days. ` +
    "The officer named here is a placeholder, because this is a prototype with no operator.",
  sections: [
    {
      heading: "The Grievance Officer",
      paragraphs: [
        `Name: ${OPERATOR.grievanceOfficer}. Email: ${OPERATOR.grievanceEmail}. Phone: ${OPERATOR.grievancePhone}. Address: ${OPERATOR.name}, ${OPERATOR.address}.`,
        `Everything in square brackets is a placeholder. ${APP_NAME} is a prototype built for an assignment, and nobody operates it. A live service must name a real person here, and would do so before taking its first sign-up.`,
      ],
    },
    {
      heading: "How to complain",
      paragraphs: [
        "The quickest way is the Report button. It is on every profile, every answer you read and every conversation.",
        "You can also write to the Grievance Officer. Say who or what the complaint is about, what happened and when, and how you can be reached.",
        'Where you know who the person is, you can block them at the same moment. Blocking ends every view between the two of you, in both directions, at once. If you answered someone\'s question and they have not introduced themselves to you, you have not been told who they are, so you cannot block or report them through your answer: your Seen by list offers "Stop showing my profile to this person" instead, on the line for that answer. That takes your answer back and is not a block, so a question they ask later can still reach you. To complain about them or their question, write to the Grievance Officer. An introduction that ended before you replied leaves them unnamed too, so its page offers a report and no block.',
        "A report asks you to choose one of these:",
      ],
      bullets: REPORT_CATEGORIES.map((category) => `${REPORT_CATEGORY_LABELS[category]}.`),
    },
    {
      heading: "How fast a complaint is handled",
      paragraphs: [
        `Within ${TAKEDOWN_HOURS} hours: action on a complaint about an intimate image, or about someone pretending to be another person.`,
        `Within ${GRIEVANCE_DAYS} days: every other complaint is closed, one way or the other.`,
        `Within ${TAKEDOWN_ORDER_HOURS} hours: action on a takedown order from a court or the government.`,
        "These are the limits in India's Intermediary Rules as amended by rules notified on 10 February 2026 and in force since 20 February 2026. The research for this prototype read them in a law firm's update that reproduces the amended text, not in the official Gazette.",
        `You may still see ${FORMER_TAKEDOWN_HOURS} hours quoted for intimate images, including in a government procedure note that was written before the amendment. That figure is out of date.`,
        'Each report in the review queue shows a "due by" time worked out from these limits.',
      ],
    },
    {
      heading: "Why some reports hide a profile at once",
      paragraphs: [
        `Reports of these kinds can hide the reported profile and photo at once, before any person has reviewed it: ${AUTO_HIDE_LABELS}. When one does, nobody can see that profile until a person has looked at the report.`,
        `The reason is the ${TAKEDOWN_HOURS}-hour limit. A small team has nobody awake at three in the morning, and an intimate image or a stolen identity cannot wait until someone is. So software meets the deadline, and a person follows.`,
        "This has a cost, and it is better said than hidden: a false report can take an honest profile out of view until someone reviews it. That was judged the smaller harm. A profile that was hidden for a few hours can be restored in full. An image that stayed up cannot be taken back.",
        "If your profile was hidden and the report was false, the reviewer restores it. You can also write to the Grievance Officer.",
        // The conditions as fileReport and reportByAnswer (src/server/safety.ts) apply them, stated in full only
        // here. The other legal pages, the decisions page, the founder's Books and the founder's moderation page
        // send the reader here wherever they say that a report can hide a profile at once, and content.test.ts
        // checks that they do. The report form says the same in its own words (REPORT_FORM_NOTE in
        // src/components/safety/sentences.ts). The third condition names the page a report is sent from, because
        // that is all reportByAnswer tests. Whether the reporter answered a question of the person reported changes
        // nothing anywhere else: the outcome must not tell him who asked it.
        "Hiding first is meant to meet the deadline, not to hand anyone a switch, and it must never tell the writer of an answer who asked the question. So a report of these kinds hides a profile at once only when all of the following hold. No earlier report from your account has already hidden that person. Your own profile is not paused or hidden. And if you report them from the page of an introduction they made through your answer to their question, that introduction is still going or you have replied to it. " +
          `Otherwise the report waits for a person and hides nobody, and a person must still act on it within ${TAKEDOWN_HOURS} hours.`,
      ],
    },
    {
      heading: "What can happen after a review",
      paragraphs: [
        "The reviewer can dismiss the report, warn the member, or suspend the member. A suspended member sees nobody and is seen by nobody.",
        "A warning or a suspension upholds the report. If you paid for an introduction and your report about the other person in it is upheld, your fee is refunded.",
        "A suspension also ends every introduction the member has going, and anyone who paid to talk to them in one of those gets the fee back.",
        "The person who was reported is not told who reported them.",
      ],
    },
    {
      heading: "What this prototype really does",
      paragraphs: [
        "The Report button, the immediate hiding, the review queue with its due-by times, and the dismiss, warn and suspend actions are all working software.",
        "What is missing is people. There is no staff. In the demo, the Founder login plays the reviewer, and any visitor can use it. Nobody is on call, so the time limits above describe what the software is built to support, not a promise this prototype can keep.",
      ],
    },
  ],
};
