import { APP_NAME } from "@/config/brand";
import { AUTO_HIDE_CATEGORIES, REPORT_CATEGORY_LABELS } from "@/config/options";
import {
  ANSWER_MAX_CHARS,
  ANSWER_MIN_CHARS,
  NO_RESPONSE_LOCKOUT_DAYS,
  RESPONSE_WINDOW_HOURS,
  TAG_SUPPRESSION_MIN,
} from "@/config/rules";
import { listInWords } from "@/lib/stub";

import { DOCS_UPDATED, OPERATOR, type Doc } from "./types";

/** The report categories that can hide a profile at once, in the words the report form uses. */
const AUTO_HIDE_LABELS = listInWords(AUTO_HIDE_CATEGORIES.map((category) => `"${REPORT_CATEGORY_LABELS[category]}"`));

/**
 * The community rules. Short on purpose: a page nobody reads protects nobody.
 */
export const COMMUNITY_RULES_DOC: Doc = {
  slug: "rules",
  title: "Community rules",
  updated: DOCS_UPDATED,
  summary:
    "Write your own answers, be honest about being single, and never ask anyone for money. " +
    "Treat the person on the other side as someone you might meet, because you might.",
  sections: [
    {
      heading: "Answers",
      paragraphs: [
        `An answer is ${ANSWER_MIN_CHARS} to ${ANSWER_MAX_CHARS} characters, in any language. Write it yourself, about your own life. The questions ask for something specific (a person, a day, a meal, a mistake) because a specific answer is the hardest kind to copy.`,
        "No phone numbers, email addresses, payment ids or links in a question or an answer. They are read by people who have not been introduced, so the box refuses them.",
        'Pasting is allowed and labelled: an answer with pasted text carries a small "pasted in" note for the asker. On any answer the asker keeps, they may send one follow-up question, so be ready to carry on in your own words.',
        `If someone introduces themselves to you, respond within ${RESPONSE_WINDOW_HOURS} hours, yes or no. Letting it lapse in silence costs you ${NO_RESPONSE_LOCKOUT_DAYS} days of answering.`,
      ],
    },
    {
      heading: "Conversations",
      paragraphs: [
        "Be kind and be clear. If you are not interested, say so: stepping back, withdrawing and closing exist to be used, and nobody is owed an explanation.",
        "Do not press anyone to move to another app, to share a number, or to meet before they are ready. A message that looks like a phone number, a payment id or a link gets a gentle warning before it is sent, because moving off the app early is how the scam described on the safety page begins.",
        "Never share another member's profile, photo or messages outside the service. They showed them to you, not to your friends.",
      ],
    },
    {
      heading: "Be honest about being single",
      paragraphs: [
        "When you joined you signed a declaration that you are not married or engaged. The service cannot check it, so it rests on you.",
        `If you learn that someone here is married or in a relationship, report it under "${REPORT_CATEGORY_LABELS.attached}".`,
      ],
    },
    {
      heading: "No asking for money",
      paragraphs: [
        "Never ask another member for money, a loan, a gift, a recharge or an investment, for any reason. Never send any either.",
        `Anyone who asks you should be reported under "${REPORT_CATEGORY_LABELS.asked_for_money}". The safety page describes the cafe-bill scam, another way of getting money out of a match, for which police in several Indian cities have made arrests.`,
      ],
    },
    {
      heading: "What gets a profile hidden",
      paragraphs: [
        `Reports of these kinds can hide the reported profile and photo at once, before any person has reviewed it: ${AUTO_HIDE_LABELS}. The grievance page lists when they do. A person then looks, and either restores the profile or acts.`,
        "A profile is also hidden from everyone while it is paused. That happens if you withdraw a consent the service cannot run without.",
      ],
    },
    {
      heading: "What gets a profile suspended",
      paragraphs: [
        "After a review, a report can be dismissed, or lead to a warning or a suspension. A suspended member sees nobody and is seen by nobody.",
        `There is no score. Nobody here has a reliability rating, and one person's opinion cannot follow you around: tags on answers reach their writer only as totals, once ${TAG_SUPPRESSION_MIN} different readers have tagged.`,
        `If your profile was hidden or suspended and you think that was wrong, write to the Grievance Officer: ${OPERATOR.grievanceOfficer}, ${OPERATOR.grievanceEmail} (placeholders in this prototype).`,
        "These are grounds for suspension:",
      ],
      bullets: [
        "Harassment or threats.",
        "Sharing, or threatening to share, an intimate image.",
        "A fake profile, or pretending to be someone else.",
        "Asking a member for money.",
        "Being married or engaged while using the service.",
        "Sharing another member's profile, photo or messages outside the service.",
      ],
    },
    {
      heading: "A note on this prototype",
      paragraphs: [
        `${APP_NAME} is a prototype built for an assignment. The people you meet in the demo are labelled demo personas, and the review of reports is done through a demo login, not by staff.`,
      ],
    },
  ],
};
