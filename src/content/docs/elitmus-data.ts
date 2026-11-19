import { APP_NAME } from "@/config/brand";

import { DOCS_UPDATED, OPERATOR, type Doc } from "./types";

/**
 * The page about the wall between hiring and dating.
 *
 * eLitmus holds candidates' records because they sat a test to get a job.
 * This page says exactly how little of that may cross into a dating
 * product, and only on the candidate's own tick.
 */
export const ELITMUS_DATA_DOC: Doc = {
  slug: "elitmus-data",
  title: "eLitmus data: the wall between hiring and dating",
  updated: DOCS_UPDATED,
  summary:
    "You gave eLitmus your details to get a job, not a date, so nothing about you exists here until you sign up yourself, and then only the fields you tick are brought across. " +
    "Test scores never are, and employers never see anything. " +
    `${APP_NAME} is a prototype: it has no access to eLitmus's records, and a made-up table stands in for them.`,
  sections: [
    {
      heading: "What this prototype really has",
      paragraphs: [
        `${APP_NAME} was built by a candidate for a hiring assignment set by eLitmus. It is not an eLitmus product and it has never been given any eLitmus data.`,
        "The eLitmus check you see when joining is simulated and labelled so on every screen. It looks up a table of invented records. The one-time code that a real service would email is shown on the screen instead.",
        "The rest of this page describes the wall as it is built in the software, and as a live service would have to keep it.",
      ],
    },
    {
      heading: "Invite, never enrol",
      paragraphs: [
        "A live service would reach eLitmus's candidates in one way only: a single email, clearly labelled as an invitation to a new and separate product, with a working unsubscribe link.",
        "Why email and nothing else: eLitmus's privacy policy (last modified 28 July 2023) says it may send promotional emails about new products, and its terms of use say it will not use candidates' information for promotional phone calls or SMS.",
        "Why an invitation and not an account: the privacy rules in force in India today say information is to be used for the purpose it was collected for, and the new data protection Act asks for consent that is specific to a stated purpose. Lawyers still debate how far the present rule reaches, and no regulator has ruled on a case like this one. That reading is the author's, not a court's. A test taken to get a job is not consent to a dating profile.",
        "So no account, no profile and no copy of anyone's record exists in the dating product until that person signs up for it themselves. eLitmus's terms contain a clause allowing profile data to be shared with its other websites. This design does not rely on it.",
      ],
    },
    {
      heading: "What can be imported, and only when you tick it",
      paragraphs: [
        "To find your record you give your eLitmus candidate id and the email you registered with, and confirm a one-time code. That proves the record is yours. Nothing has been imported yet.",
        "You are then shown each field with its own tick box. Each tick is stored as its own line in your consent record, and each can be withdrawn later from your Account page.",
        "The verified tick needs your name, degree and graduation year, so leaving one of those unticked means joining without the tick. These are the only fields that can cross:",
      ],
      bullets: [
        "Your name.",
        "Your degree.",
        "Your graduation year.",
        "Your college. This one is optional, and you separately choose whether it shows on your profile.",
      ],
    },
    {
      heading: "What never crosses",
      paragraphs: [
        "Test scores. There is no column for a score anywhere in this product's database, and an automated test checks that none has been added. A score cannot be imported, shown, filtered on or leaked, because there is nowhere to put it.",
        "Everything else eLitmus holds. Its privacy policy lists education and work details, contact details, a photograph, a signature, location, and audio and video from exams. None of that is asked for or accepted here.",
        "Nothing flows back. eLitmus is not told who joined, who asked, who answered or who met.",
      ],
    },
    {
      heading: "Employers never see anything",
      paragraphs: [
        "eLitmus's privacy policy names sharing candidates' details with client companies as one of the purposes it holds them for. That is exactly why this wall has to be absolute.",
        "There is no employer account, no employer page, no report and no export. No employer pays for anything here, sponsors anything, or is told anything, in total or by name.",
        "Your own employer's name, if you give it, is used for one thing: keeping you apart from colleagues when you switch that on. It is never displayed to anyone.",
      ],
    },
    {
      heading: "Why a separate brand and a separate company",
      paragraphs: [
        `A live version would run under its own name and its own legal entity, not as part of eLitmus. Here the entity is a placeholder: ${OPERATOR.name}.`,
        "First, so that the hiring company never holds dating data. Who a person is looking for can reveal sexual orientation, which Indian rules treat as sensitive, and reports about conduct are sensitive in a different way. Neither belongs in the same company, or the same database, as a hiring record.",
        "Second, so that candidates can believe the wall. A promise that recruiters cannot see who is dating is easier to trust when recruiters work for a different company.",
        "Third, to protect the hiring business itself. Whether eLitmus's client companies would accept being associated with a dating product is unknown: the research for this prototype found no evidence either way. A separate name limits the damage if the answer is no.",
      ],
    },
  ],
};
