import { APP_NAME } from "@/config/brand";
import {
  AGE_BAND_YEARS,
  INCIDENT_REPORT_HOURS,
  KEEP_DAYS,
  LOG_RETENTION_DAYS,
  MIN_AGE,
  QUESTION_OPEN_DAYS,
  TAG_SUPPRESSION_MIN,
  TAKEDOWN_HOURS,
} from "@/config/rules";
import { describeAsker } from "@/lib/stub";

import { DOCS_UPDATED, OPERATOR, type Doc } from "./types";

/**
 * The stub exactly as the product would print it, so this page can never
 * show an example the product does not produce.
 */
const EXAMPLE_STUB = describeAsker({ gender: "woman", age: 25, cityName: "Bengaluru" });

/**
 * The privacy page.
 *
 * Written against the database schema, table by table: every item listed as
 * collected is a column that exists, and every item listed as never
 * collected is a column that does not. If the schema changes, this page
 * must change with it.
 */
export const PRIVACY_DOC: Doc = {
  slug: "privacy",
  title: "Privacy",
  updated: DOCS_UPDATED,
  summary:
    `Nobody on ${APP_NAME} is listed and nobody can browse: another member sees your profile only because of something you chose to do. ` +
    "This page says what is kept about you, who can see it, and how to take it back or delete it. " +
    "It also says what is simulated, because this is a prototype built for an assignment and not a live service.",
  sections: [
    {
      heading: "First, what this is",
      paragraphs: [
        `${APP_NAME} is a prototype built by one candidate for a hiring assignment set by eLitmus. It is not an eLitmus product, and no company operates it.`,
        "Four things are simulated, and labelled wherever they appear: eLitmus verification, the identity check for people who are not in eLitmus's records, payments, and email. No real eLitmus record is read. No document is checked. No money moves. No email is sent.",
        `The operator's details are placeholders in square brackets: ${OPERATOR.name}, ${OPERATOR.address}. A live service would put a real company there before taking a single sign-up.`,
        "The founder's pages in this demo (reports, the consent log, the ledger) can be opened by any visitor through a one-click demo login. So treat this prototype as public. Please do not type real personal details into it.",
        "Everything else on this page describes what the software does today. Where a live service would have to do more, the page says so.",
      ],
    },
    {
      heading: "What is collected, and why",
      paragraphs: [
        "Each item below is kept for the reason given beside it and for nothing else.",
      ],
      bullets: [
        "Email address and password: to sign you in. The password is stored only as a one-way hash, so nobody can read it.",
        "The name you go by: shown only to people who are allowed to see your profile.",
        "Your gender and who you are looking for: to work out who you can be introduced to, and which side of your city asks. Who you are looking for can reveal sexual orientation, which the rules in force in India treat as sensitive data. So it has its own tick, separate from everything else.",
        `Your year of birth: to check that you are ${MIN_AGE} or older and to show an age. Only the year is kept, never the full date.`,
        "Your city: you are only ever shown questions from your own city.",
        "Your home state and the languages you speak: for two optional filters an asker can set, and for the switch that keeps you apart from people from your home state.",
        "What you are looking for (a long-term relationship, marriage in the next couple of years, or seeing where it goes): shown on your profile, and an asker can filter on it.",
        "What you do, in your own words: shown on your full profile.",
        "Your degree, college and graduation year: the degree and year are what the verified tick stands for. Your college is shown only if you choose to show it.",
        "Your employer, if you give it: never displayed to anyone. It is kept only so that you and people from the same employer can be kept apart when you ask for that.",
        "Three short lines about yourself and one photo: your profile.",
        "Your questions, answers, follow-ups, decisions, tags, introductions and messages: these are the product.",
        "Whether any part of an answer was pasted in: the asker sees a small note saying so.",
        "Who opened whose profile, and when: this is what builds your Seen by list.",
        "Every consent you give or withdraw, with its date and the wording you were shown: so there is proof of what you agreed to.",
        "The people you blocked, the reports you made, and your avoid list (as hashes only, see below).",
        "A record of each payment: the amount, the date, whether it was refunded and why. Payments are simulated here, so no card or UPI details are ever asked for.",
        "A plain log of things that happened (for example, an answer was written). It records how the service is used, shows how far you have got in joining, and lets the service judge each question by the choices you had when it was posted. It also notes whether a report hid a profile at once: only such a report keeps a profile hidden until it is reviewed, and the reports from one account can do that to the same person only once. Those notes, and the moments you paused your profile, are also read when someone lets your introduction lapse: if you could not be seen during their time to reply, they are not locked out. It holds no names, email addresses or other people's ids, and it is never shown to other members.",
        "One cookie that keeps you signed in. The database holds only a hash of it.",
      ],
    },
    {
      heading: "What is never collected",
      paragraphs: [
        "Test scores, salary, caste and religion. The database has no place for any of them, and an automated test checks that none has been added. They cannot leak and they cannot be used as filters, because they are not there.",
        "Also absent: your phone number, your full date of birth, your precise location, your contacts, and any identity document. The identity check for people outside eLitmus's records is a labelled stand-in and stores no document and no selfie.",
        "Chat is text only. There is nowhere to send a photo, a voice note or a file.",
      ],
    },
    {
      heading: "Who can see what",
      paragraphs: [
        "Nobody is listed. There is no search, no feed and no directory of people. Your profile can be seen by another member only through something you did on purpose.",
        `If you answer a question, the person who asked can read your profile until they decide about your answer, or until it goes back to you unread. After they decide, they can read it for ${KEEP_DAYS} days more, whether they keep it or pass. Keeping and passing end on the same day on purpose, so that nothing you can see tells you which it was. While an introduction that came from your answer is live, they can read your profile for as long as it lasts.`,
        "If you introduce yourself to someone, that person can see part of your profile at once and the rest only after they say yes. If you withdraw, or they step back, or they do not respond in time, their view ends.",
        "Blocking ends every view in both directions. A profile that is paused, suspended or hidden for review is seen by no one.",
        `Before an introduction, the person answering your question sees only a short description of you, with no name and no photo. For example: "${EXAMPLE_STUB}" The age is a band ${AGE_BAND_YEARS} years wide, never your exact age. Your languages appear only if you tick that they should.`,
        "The reveal is in stages. When you introduce yourself, the other person first sees your first name, age, photo, city, your three lines and your opening line. What you do, your college (if you show it), your home state and your languages appear only after they say yes. Your employer is never shown to anyone.",
        `The person who answered never learns whether an answer was kept or passed. They see only "read". Tags left on answers reach their writer only as totals, and only once ${TAG_SUPPRESSION_MIN} different readers have tagged, so no single reader can be picked out.`,
        "Seen by is your own list of everyone who can see your profile right now, why, since when and until when. A new member's list is empty. If you answered a question and the asker has not introduced themselves, they appear on your list only as the person who asked that question: never by name, and without saying whether they opened your profile. Such a line stays until the day it gives, even if that person pauses, is hidden for review, or one of you blocks the other, because a line that disappeared at that moment could tell you who they are. For someone the list does name, it shows when they last opened it.",
        "Photos are served through the same rule as profiles. There is no address at which a photo can be fetched by someone who may not see the profile.",
        "One limit, stated plainly: a web page cannot stop a screenshot. Someone you have let see your profile can copy what they see.",
        "Whoever reviews reports sees each report and what the reporter wrote. In this demo the Founder login stands in for that person, and it also shows the consent log and the ledger.",
        "Employers see nothing. eLitmus's hiring side sees nothing. There is no employer account, no employer page and no export for them.",
      ],
    },
    {
      heading: "Consent, item by item",
      paragraphs: [
        "Each tick, and each withdrawal, is stored as a new line with its date and the version of the wording you saw. Lines are never edited.",
        "You can see every consent on your Account page and withdraw any of them there, as easily as you gave it. Withdrawing one that the service cannot run without pauses your profile, and nobody can see a paused profile.",
        "Withdrawing the college removes it: it leaves your profile, and the choice to be kept apart from people from your college is cleared. Like any change to who you are kept apart from, it applies to questions posted afterwards, and questions already open stay as they were. To judge those as before, only a keyed hash of the college (a scrambled form, never its name) stays, in the event log's dated record of each such change. It cannot be given again, because a college can be brought across only while verifying.",
        "There is no reward of any kind for bringing another person in.",
        "Nothing is taken from eLitmus's records unless you tick that field. Each item below has its own tick, and none is bundled with another:",
      ],
      bullets: [
        "Import my name from my eLitmus record.",
        "Import my degree.",
        "Import my graduation year.",
        "Import my college (optional).",
        "Use my gender and who I am looking for to decide who I can be introduced to.",
        "My declaration that I am not married or engaged.",
        "Emails about the product (off unless you turn it on).",
      ],
    },
    {
      heading: "The avoid list",
      paragraphs: [
        "You can enter the email addresses of people who must never see you or be shown your questions: an ex, a relative, a manager.",
        "Only a keyed hash of each address is stored, which is a scrambled form that cannot be turned back into the address. Reading the table tells nobody who is on anyone's list. For the same reason the list cannot be shown back to you. You can add to it or clear it.",
        "It works in both directions: the person on your list is not shown to you either. They are not told.",
        "An address counts for the questions posted after you add it, never for one already open, so that adding one cannot be used to find out who asked a question.",
        `Clearing the list follows the same rule. If your list holds any address when you post a question, it cannot be cleared for ${QUESTION_OPEN_DAYS} days unless you close the question while it is still taking answers, because until then it keeps that question from those people and clearing it would show the question to them. If you answer questions, clearing your list stops the questions open at that moment from being shown to you, and questions posted afterwards are shown as usual.`,
        "Its limit: it matches the address a person joined with. If they join with a different address, it will not catch them.",
        "One more warning that belongs here. A question written in your own words can identify you to someone who knows you. The ask screen says so before you post.",
      ],
    },
    {
      heading: "Export and deletion",
      paragraphs: [
        "Export: your Account page gives you everything held about you as one file, in a format a program can read (JSON).",
        "Deletion: your Account page deletes your account, and the deletion is real and immediate. Your profile, photo, questions, answers, introductions, consents, avoid list and sign-in sessions are removed. Conversations you were part of are removed for both people, and if someone had paid to talk to you in one that was still going, their fee goes back.",
        "Deleting your account cannot reach what another person has already copied or screenshotted.",
        "A few things survive deletion, each stripped of your identity. This prototype has no clean-up job, so they stay until the demo is reset. A live service would fix a period for each and print it here: [retention period for reports], [retention period for payment records].",
        "What survives, and why:",
      ],
      bullets: [
        "A report about you stays. Its link to your account is cleared and a hashed reference is left in its place, with what the reporter wrote. Why: deleting an account must not be a way to escape a review.",
        "A report you made stays, without your identity. Why: the person you reported should still be reviewed.",
        "Payment records stay, with the link to you cleared: amount, date, status. Why: accounts have to add up.",
        "Lines in the event log stay, with the link to you cleared. Why: the record of how the service was used should not change because someone left.",
        "If you verified with an eLitmus record, a short record under that record's candidate id, with no name, email or profile: whether your membership was suspended, the blocks between you and other members, whether your free first introduction and this year's waiver were used, and any lockout still running. Why: deleting an account and joining again must not lift a suspension, undo a block or give a second free introduction. If you join again with the same record, all of it carries over to the new account, and a report about you still waiting for review follows you too. After a suspension, joining again with that record is refused. Its limit: an account checked by invitation has no record to keep it under.",
      ],
    },
    {
      heading: "How long things are kept",
      paragraphs: [
        "While you have an account, what you gave stays until you change or delete it. Sign-in sessions expire by themselves.",
        `Two rules would stop a live service from deleting everything at once. First, a CERT-In direction that is in force today requires system logs to be kept for a rolling ${LOG_RETENTION_DAYS} days, inside India. Second, as the research for this prototype read the new data protection rules, from about May 2027 a service must keep personal data and logs for at least one year.`,
        "This prototype's software keeps no system logs of its own, so neither rule bites here. A live service would keep them for those periods, and this page would have to say that those logs outlive an account.",
      ],
    },
    {
      heading: "Where your data is held",
      paragraphs: [
        "The prototype is hosted on Vercel and its database is a Postgres database at Neon. Neon offers no region in India, so the database sits in Singapore, the nearest one.",
        "A live service would hold members' data in India. The CERT-In direction above already requires logs to be kept within India. The new data protection rules allow personal data to be sent abroad subject to restrictions the government may set, and which restrictions will apply was still an open question when the research for this prototype was done, in November 2026.",
        "Your data is not sold, and it is not shared with advertisers, with employers or with eLitmus.",
      ],
    },
    {
      heading: "The law, stated exactly",
      paragraphs: [
        "India's Digital Personal Data Protection Act 2023 is only partly in force. Its commencement was notified on 13 November 2025, but so far only the provisions on the Data Protection Board and on Consent Managers are live. Compliance trackers checked in October and November 2026 showed the Board with no Chairperson or Members. Those trackers are vendor sites, so that point is likely, not certain.",
        "The Act's main duties (notice, consent, your rights over your data, breach reporting and penalties) begin about 13 May 2027. Law firms work the exact day out as 12, 13 or 14 May 2027. A proposal reported in January 2026 to shorten the wait had not been notified, as far as the same trackers showed.",
        "Until then the rules that apply are Section 43A of the Information Technology Act and the Sensitive Personal Data Rules of 2011. Under them sexual orientation is sensitive personal data, consent must be given in writing, information must be used for the purpose it was collected for, and consent can be withdrawn. Lawyers disagree on whether the purpose rule covers all personal information or only sensitive data. This product applies it to everything.",
        `Also in force today: the Intermediary Rules of 2021 as amended in February 2026, which set the ${TAKEDOWN_HOURS}-hour limit described on the grievance page, and CERT-In's directions, which require listed cyber incidents, including a data breach, to be reported within ${INCIDENT_REPORT_HOURS} hours of noticing them.`,
        `${APP_NAME} is built to the 2027 standard now: one consent per item, a stated purpose for each, withdrawal as easy as consent, a consent log, export and deletion. The reasons are simple. A service launched today would still be running when the duties begin, and the Act puts the burden of proving consent on the service.`,
        `The service is for adults only. From about May 2027 the new rules require a parent's verifiable consent for anyone under 18, and they exempt processing done to confirm that a person is not a child. Your year of birth is kept for exactly that check.`,
        "None of this is legal advice, and no lawyer has reviewed this page. A live service would have counsel review every page before launch.",
      ],
    },
    {
      heading: "Questions and complaints",
      paragraphs: [
        `Write to the Grievance Officer: ${OPERATOR.grievanceOfficer}, ${OPERATOR.grievanceEmail}. These are placeholders, because this prototype has no operator. The grievance page explains how complaints are handled and how fast.`,
      ],
    },
  ],
};
