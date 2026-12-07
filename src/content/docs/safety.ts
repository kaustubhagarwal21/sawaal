import { APP_NAME } from "@/config/brand";
import { AUTO_HIDE_CATEGORIES, REPORT_CATEGORY_LABELS } from "@/config/options";
import {
  GRIEVANCE_DAYS,
  NO_RESPONSE_LOCKOUT_DAYS,
  RESPONSE_WINDOW_HOURS,
  SAFETY_CARD_AFTER_MESSAGES,
  TAKEDOWN_HOURS,
  TAKEDOWN_ORDER_HOURS,
} from "@/config/rules";
import { listInWords } from "@/lib/stub";

import { DOCS_UPDATED, OPERATOR, type Doc } from "./types";

/** The report categories that can hide a profile at once, in the words the report form uses. */
const AUTO_HIDE_LABELS = listInWords(AUTO_HIDE_CATEGORIES.map((category) => `"${REPORT_CATEGORY_LABELS[category]}"`));

/**
 * The safety page.
 *
 * The service arranges no meetings, so the most useful thing it can do is
 * say plainly what it has and has not checked, describe one scam its
 * members should know about, and explain what to do when something goes
 * wrong. The emergency numbers and the cybercrime portal were checked against
 * government sources before they were written here: 112 and 181 against the
 * Press Information Bureau's releases, and the portal against its own site,
 * which ties the 1930 helpline to money lost to online fraud.
 */
export const SAFETY_DOC: Doc = {
  slug: "safety",
  title: "Meeting safely",
  updated: DOCS_UPDATED,
  summary:
    "Meet in a public place you chose, tell a friend, travel on your own, and never send money. " +
    `${APP_NAME} checks identity and degree and nothing else, so a tick is not a character reference. ` +
    "If something serious happens, keep the evidence, go to the police, and report it here as well.",
  sections: [
    {
      heading: "What is checked, and what is not",
      paragraphs: [
        "Checked: identity and degree. That is all the verified tick means.",
        "Not checked: whether someone is single (they sign a declaration, and the service cannot test it), what they earn, where they work, or how they behave. Nobody here has been interviewed or vouched for.",
        `In this prototype even the identity and degree checks are simulated, and the people in the demo are labelled demo personas. ${APP_NAME} was built for an assignment and nobody operates it.`,
        "The service arranges no meetings. It books no venue and suggests no place. That keeps the choice where it belongs, with you.",
      ],
    },
    {
      heading: "Meeting someone for the first time",
      paragraphs: [
        `Once a conversation has ${SAFETY_CARD_AFTER_MESSAGES} messages, a "meeting safely" card appears in it, with a short "share my plan" text you can copy and send to a friend. The same advice is here:`,
      ],
      bullets: [
        "Meet in a public place, in daylight or a busy evening hour. A cafe is better than a bar.",
        "Choose the place yourself, or agree on one you already know. Be wary of anyone who insists on one particular venue you have never heard of.",
        "Tell a friend who you are meeting, where and when, and when you expect to be back.",
        "Use your own transport both ways. Do not accept a lift home on a first meeting.",
        "Never send money, and never lend it, however good the reason sounds. Report anyone who asks.",
        "Keep the conversation here until you have met. A person in a hurry to move to another app is worth a second thought.",
        "Leave when you want to. You owe nobody a reason.",
      ],
    },
    {
      heading: "The cafe-bill scam",
      paragraphs: [
        "In the cases the police have described, the victims were men, and arrests have been made in several Indian cities.",
        "How it runs: a profile that appears to be a woman matches with a man and picks the venue, a cafe, bar or pub he does not know. The chat has usually moved off the dating app by then. At the venue she leaves, saying there is a family problem. The staff then present an inflated bill and intimidate him until he pays. The venue is part of the scheme.",
        "In the Delhi case of June 2024 that put it in the news, the man was confined at the cafe and made to pay more than Rs 1.2 lakh. Police said the chat had been run by a male operator, and that the takings were split between the woman, the managers and the owners. They said such rackets were running in Delhi-NCR, Mumbai, Bengaluru and Hyderabad.",
        "In Hyderabad the same month, police said a gang using fake female profiles had cheated about 50 to 60 men at a single pub. In 2026 a cafe in Delhi was sealed and arrests were made in Mumbai. No national count exists and victims rarely report, so the true scale is not known.",
        "What helps: choose the venue yourself, look at the menu and prices before you order, and walk away from any place the other person alone insists on. An identity check lowers the odds of meeting a fake profile. It does not remove them: in the 2026 Mumbai case the profiles were on matrimony sites as well as dating apps.",
      ],
    },
    {
      heading: "If something serious happens",
      paragraphs: [
        "If you are in danger now, call 112, India's single number for emergencies. 181 is the national Women Helpline.",
        "Keep the evidence. Do not delete the conversation, and do not delete your account: in this prototype, deleting an account removes its conversations for both people. Take screenshots of the profile and the messages, and note dates, times and places. At least one High Court in India has decided a case between two dating-app users after reading their chats, so what was written matters.",
        "Go to the police. For anything that happened online (threats, a shared or threatened intimate image, impersonation, fraud) you can also complain on the National Cyber Crime Reporting Portal at cybercrime.gov.in. If you have lost money to online fraud, call its helpline, 1930, as soon as you can.",
        "As a secondary legal site summarised it for the research behind this page, sharing an intimate image beyond what was agreed to, stalking (including watching a woman's use of the internet), and cheating by pretending to be someone else are each offences under the Bharatiya Nyaya Sanhita. That summary was not checked against the official text, so take it as a pointer, not as advice.",
        `Report it here too, under the category that fits. Reports of these kinds can hide that person's profile at once: ${AUTO_HIDE_LABELS}. The grievance page lists when they do.`,
      ],
    },
    {
      heading: "What the service does when you report",
      paragraphs: [
        `A report about an intimate image or about impersonation is acted on within ${TAKEDOWN_HOURS} hours. In the cases the grievance page lists, software hides the profile straight away, before a person reviews the report. Every complaint is closed within ${GRIEVANCE_DAYS} days.`,
        "After review the member can be warned or suspended. A suspended member sees nobody and is seen by nobody. If you paid for an introduction and your report about the other person in it is upheld, your fee is refunded.",
        "What is kept: the report, what you wrote, its time, and a hashed reference to the reported account. These stay even if that person deletes their account, so that leaving is not a way out of a review.",
        "What is not yet kept, said plainly: if either person deletes their account, the conversation between them is removed. A live service would freeze the conversation and the account's records the moment a serious report was made, and keep them for the police. This prototype does not do that yet.",
        `Requests from the police or a court: a live service would hand over a member's information only against a lawful written request, and would act on a takedown order from a court or the government within ${TAKEDOWN_ORDER_HOURS} hours, which is the limit the rules set. There is no operator behind this prototype to do either. The contact a live service would publish is the Grievance Officer: ${OPERATOR.grievanceOfficer}, ${OPERATOR.grievanceEmail}.`,
      ],
    },
    {
      heading: "Blocking, reporting and withdrawing",
      paragraphs: [
        "Block: on every profile and conversation, and beside every answer you read. It ends every view between the two of you at once, in both directions, and that person is never shown your questions again. They are not told.",
        "If you answered someone's question and they have not introduced themselves to you, you have not been told who they are, so you cannot block them. Instead, the line for that answer on your Seen by list lets you stop showing your profile to them through it. That is not a block: a question they ask later can still reach you. An introduction that ended before you replied leaves them unnamed too, so its page offers a report and no block.",
        "Report: wherever Block is, and on the page of an introduction that ended before you replied. You choose a category and say what happened. You can block and report together where both are offered.",
        "Withdraw: if you introduced yourself to someone, you can take it back at any time, before or after their yes. Their view of your profile ends at that moment. Your Seen by list shows everyone who can see you right now, with a withdraw button beside each introduction.",
        "Step back and close: if someone introduced themselves to you, you can step back instead of saying yes, and either of you can close a conversation later. Nobody is owed an explanation.",
        `If you do not respond to an introduction within ${RESPONSE_WINDOW_HOURS} hours, it lapses, your view ends, and you cannot write answers for ${NO_RESPONSE_LOCKOUT_DAYS} days. Stepping back is kinder and costs you nothing.`,
        "The avoid list on your Account page keeps particular people away before anything starts: enter their email addresses and they are never shown your questions.",
      ],
    },
  ],
};
