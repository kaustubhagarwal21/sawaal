import { APP_NAME } from "@/config/brand";
import {
  ALLOWANCE_MAX,
  ALLOWANCE_MIN,
  ANSWER_MAX_CHARS,
  ANSWER_MIN_CHARS,
  ANSWERS_PER_QUESTION,
  FIRST_INTRODUCTION_FREE,
  FOLLOWUP_REPLY_HOURS,
  INTRODUCTION_FEE_INR,
  KEEP_DAYS,
  MAX_INTRODUCTIONS_PER_QUESTION,
  MIN_AGE,
  NO_RESPONSE_LOCKOUT_DAYS,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  RESPONSE_WINDOW_HOURS,
  ROLE_RATIO_THRESHOLD,
  UNREAD_RETURN_DAYS,
  WAIVERS_PER_YEAR,
  WEEK_DAYS,
} from "@/config/rules";

import { DOCS_UPDATED, OPERATOR, countOf, rupees, type Doc } from "./types";

const FEE = rupees(INTRODUCTION_FEE_INR);

/** Said only while the rule is switched on, so the page cannot promise a free first introduction the server no longer gives. */
const FIRST_FREE = FIRST_INTRODUCTION_FREE
  ? "Your first introduction that reaches a yes is free."
  : "There is no free first introduction.";

/**
 * The terms of use.
 *
 * Every hour, day and rupee here is read from src/config/rules.ts, so the
 * terms a member agrees to are the rules the server enforces.
 */
export const TERMS_DOC: Doc = {
  slug: "terms",
  title: "Terms of use",
  updated: DOCS_UPDATED,
  summary:
    `${APP_NAME} lets one person ask a question, a few verified people answer it unseen, and the asker choose whom to meet. ` +
    `Almost everything is free: the one charge is ${FEE}, paid by the person answering only when they say yes to an introduction, and this page lists every case in which it is refunded. ` +
    "The service arranges no meetings and checks only identity and degree.",
  sections: [
    {
      heading: "What this is",
      paragraphs: [
        `${APP_NAME} is a prototype built for a hiring assignment. Nobody operates it as a business. The operator named in these terms is a placeholder: ${OPERATOR.name}, ${OPERATOR.address}.`,
        "eLitmus verification, the identity check, payments and email are simulated and labelled as such. No money moves, so the fee and refunds below describe how the rules work, not charges you will actually pay here.",
        "These terms are written in plain words on purpose. No lawyer has reviewed them. A live service would have counsel do so before anyone was asked to agree.",
      ],
    },
    {
      heading: "Who may join",
      paragraphs: [
        `Adults only. You must be ${MIN_AGE} or older. Only your year of birth is kept, so you are accepted once that year makes it certain that you are ${MIN_AGE}.`,
        "You must not be married or engaged. You sign a declaration saying so when you join. The service cannot check it, and says so to everyone. A false declaration is a reason for suspension.",
        "One account each. One eLitmus record can verify one account.",
        "What you say about yourself must be true and must be about you.",
        "Only verified members can post a question or open a full profile.",
      ],
    },
    {
      heading: "What the service does",
      paragraphs: [
        "Nobody is listed and nobody can browse. The steps below are the whole service.",
      ],
      bullets: [
        "An asker posts one question at a time, from the library or in their own words, and sets who may answer.",
        `Up to ${ANSWERS_PER_QUESTION} people answer it without seeing who asked. An answer is ${ANSWER_MIN_CHARS} to ${ANSWER_MAX_CHARS} characters. A question stops taking answers after ${QUESTION_OPEN_DAYS} days even if it is not full.`,
        `The asker reads the answers, may open the profile of anyone who answered, and decides on each one: introduce myself, keep for now, or pass. A kept answer stays open for ${KEEP_DAYS} days.`,
        `The asker may introduce themselves to at most ${MAX_INTRODUCTIONS_PER_QUESTION} people for each question.`,
        "The person chosen then sees part of the asker's profile and says yes or steps back. After a yes the two can talk, and the asker can withdraw at any time.",
      ],
    },
    {
      heading: "What the service does not do",
      paragraphs: [
        "It arranges no meetings. It books no venues, sells no tickets and suggests no time or place. Whether, where and when you meet someone is your decision.",
        "It checks identity and degree, and nothing else. It does not check whether someone is single, what they earn, where they work, or what kind of person they are.",
        "It promises no match and no meeting. Every figure shown on the Board or in a Readout describes a past period. None is a promise.",
        "It cannot stop a screenshot. Someone you let see your profile can copy what they see.",
      ],
    },
    {
      heading: "Who asks and who answers",
      paragraphs: [
        `Roles follow the numbers in your city, not your gender. Where one side of a city's pool outnumbers the other by ${ROLE_RATIO_THRESHOLD} to 1 or more, the scarcer side asks and the other side answers. Where the pool is closer to balanced than that, and for people looking for their own gender or for everyone, each member may do both.`,
        `Everyone who answers in a city has the same weekly allowance: between ${ALLOWANCE_MIN} and ${ALLOWANCE_MAX} answers, worked out from how many questions were asked in the last ${WEEK_DAYS} days. It cannot be bought, earned or lost.`,
        "When a city has more people wanting to answer than it has questions for, some wait for a place. They are told their position and how places are created.",
      ],
    },
    {
      heading: "The fee",
      paragraphs: [
        `There is one charge: ${FEE}, paid by the person answering at the moment they say yes to an introduction. By then a named person has introduced themselves and the answerer has seen part of their profile. The price is shown before a first answer is ever written.`,
        `${FIRST_FREE} Each year you also have ${countOf(WAIVERS_PER_YEAR, "waiver")} that you can use on any introduction, with no questions asked.`,
        "Everything else is free: asking, answering, being read, the weekly Readout, conversations, blocking, reporting and every other safety control.",
        "The fee is a refundable charge on the side of the pool that is in surplus. In most cities today that side is men. In any pool where women outnumbered men, the same rule would charge women.",
        "There is no subscription, no automatic renewal, no wallet, no deposit, and nothing for sale that changes who is seen.",
      ],
    },
    {
      heading: "Refunds",
      paragraphs: [
        "In a live service a refund would go back to the payment method it came from. In this prototype the payment record is marked refunded and you are told.",
        "There is no refund because a conversation that did begin went nowhere. That is said here so that nobody pays expecting otherwise.",
        `If you end the introduction yourself before ${REFUND_IF_SILENT_DAYS} days have passed since your yes, only a report you made about the asker in it can still return the fee.`,
        "If you delete your account while a report you made about the asker is still waiting for review, that report can no longer return the fee.",
        "The fee is returned in full in each of these cases:",
      ],
      bullets: [
        `The asker sends no message within ${REFUND_IF_SILENT_DAYS} days of your yes. This refund is automatic.`,
        "The asker ends the introduction, by withdrawing, closing or blocking, without having written to you since your yes, however long after it.",
        `The asker withdraws within ${REFUND_IF_WITHDRAWN_HOURS} hours of your yes, or closes or blocks within that time, whatever was said.`,
        "The asker deletes their account, or is removed by the service, while the two of you are talking.",
        "A report you made about the asker in that introduction is upheld, or is still waiting for review when they delete their account.",
      ],
    },
    {
      heading: "The clocks, and who they run on",
      paragraphs: [
        "The person asking is never hurried. Nothing is taken from them for being slow. The clocks below either run on the person answering or tidy up after a question.",
      ],
      bullets: [
        `After someone introduces themselves to you, you have ${RESPONSE_WINDOW_HOURS} hours to say yes or step back, and you must respond before writing another answer.`,
        `If you let an introduction lapse without a word, your view of that person ends and you cannot write answers for ${NO_RESPONSE_LOCKOUT_DAYS} days, counted from the end of the time you had. If the person could not be seen for part of that time (their profile was paused or hidden), there is no lockout.`,
        `If the asker sends a follow-up on an answer they kept, you have ${FOLLOWUP_REPLY_HOURS} hours to reply. Replying uses none of your allowance.`,
        `If the asker has not decided on your answer after ${UNREAD_RETURN_DAYS} days, the answer is closed and that turn is returned to you.`,
      ],
    },
    {
      heading: "Conduct",
      paragraphs: [
        "The community rules are part of these terms. In short: write your own answers, be honest about being single, never ask anyone for money, and never share another member's profile or messages outside the service.",
      ],
    },
    {
      heading: "Hiding, suspension and leaving",
      paragraphs: [
        "A report of an intimate image, or of a fake or impersonating profile, can hide the reported profile at once, before any person has reviewed it. The grievance page lists when it does, and explains why.",
        "After review a report can be dismissed, or lead to a warning or a suspension. A suspended member sees nobody and is seen by nobody.",
        "You can delete your account at any time from your Account page. The privacy page lists what is removed and the little that survives.",
        "Deleting an account is not a way round a suspension, a block or a used free introduction: if you join again with the same eLitmus record, they carry over, and after a suspension joining again is refused.",
      ],
    },
    {
      heading: "Responsibility, stated modestly",
      paragraphs: [
        "What the service undertakes: to run the rules on this page as written, to keep the visibility rule, to act on reports within the times on the grievance page, and to return the fee in the cases listed above.",
        "What it does not undertake: that you will be chosen, that you will meet anyone, or that another member will behave well. Meeting someone is your own decision and your own risk. Please read the safety page first.",
        "The claims made about members are deliberately narrow: identity and degree checked. Indian rules protect a service like this for what its members post only while it does its own duties, and that protection does not obviously stretch to promises the service makes itself. So it makes few.",
        "Nothing here takes away a right the law gives you and that cannot be signed away.",
      ],
    },
    {
      heading: "Governing law",
      paragraphs: [
        `${OPERATOR.governingLaw}. For reference, eLitmus's own terms name the courts at Bangalore, but this prototype is not an eLitmus product and nothing has been decided.`,
      ],
    },
  ],
};
