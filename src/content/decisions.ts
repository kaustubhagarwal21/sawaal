import {
  ALLOWANCE_MAX,
  ALLOWANCE_MIN,
  ANSWER_MAX_CHARS,
  ANSWER_MIN_CHARS,
  ANSWERS_PER_QUESTION,
  CITY_OPENS_AT_ASKERS,
  CITY_STOP_DAY,
  FAIR_DRAW_HOURS,
  FAIR_DRAW_LOOKBACK_DAYS,
  FAIR_DRAW_SIZE,
  FIRST_INTRODUCTION_FREE,
  FOLLOWUP_MAX_CHARS,
  FOLLOWUP_REPLY_HOURS,
  GRIEVANCE_DAYS,
  INTRODUCTION_FEE_INR,
  KEEP_DAYS,
  QUESTION_OPEN_DAYS,
  REFUND_IF_SILENT_DAYS,
  REFUND_IF_WITHDRAWN_HOURS,
  RESPONSE_WINDOW_HOURS,
  ROLE_RATIO_THRESHOLD,
  SAFETY_CARD_AFTER_MESSAGES,
  TAKEDOWN_HOURS,
  UNREAD_RETURN_DAYS,
  WAIVERS_PER_YEAR,
  WEEK_DAYS,
} from "@/config/rules";
import { describeAsker } from "@/lib/stub";

import { countOf, rupees } from "./docs/types";

/**
 * The decisions behind the product, for the page that explains them.
 *
 * Each entry says what was decided, why, what evidence there is and how far
 * it can be trusted, what was turned down, what is being assumed, and (where
 * there is one) the measurement that would prove the decision wrong.
 *
 * Two rules for anyone editing this file:
 *  - A piece of evidence is written once, in EVIDENCE below, with its caveat
 *    in the same sentence. Never quote a figure without its caveat.
 *  - A decision with nothing to cite has an empty evidence list and says so
 *    in its assumption. An honest gap is better than a borrowed statistic.
 */

export type Confidence = "high" | "medium" | "low";

export type Evidence = {
  claim: string;
  source: string;
  url?: string;
  /** How far the claim can be trusted: high = primary or several reputable sources, medium = one reputable secondary source, low = an estimate or a weak source. */
  confidence: Confidence;
};

export type Decision = {
  id: string;
  title: string;
  decision: string;
  why: string;
  evidence: Evidence[];
  rejected: { option: string; reason: string }[];
  assumption: string;
  killLine?: string;
};

const FEE = rupees(INTRODUCTION_FEE_INR);

/** The stub exactly as the product prints it. */
const EXAMPLE_STUB = describeAsker({ gender: "woman", age: 25, cityName: "Bengaluru" });

/**
 * What eLitmus charges for its own test, used below as a yardstick for money.
 *
 * Two entries below ("employers-out" and "honest-money") state a first year's
 * fees, and that sum in pH Tests, as the founder's Books work it out
 * (`revenueFor("firstYear")` in books.ts). The Books read this file for its
 * kill lines, so this file cannot read the Books back without a circular
 * import. The sums are therefore written out in words, and content.test.ts
 * works them out again and fails if the words and the arithmetic disagree.
 */
export const PH_TEST_FEE_INR = 850;

// ---------------------------------------------------------------- evidence

const EVIDENCE = {
  juleoControl: {
    claim:
      "In a 2024 survey of 1,000+ singles in India's top 8 cities, 74% wanted control over who sees their profile and 78% of women had met fake profiles. The survey was paid for by a singles club and its age band is not disclosed.",
    source: "Juleo-YouGov Indian Matchmaking 2024, press release carried by ThePrint",
    url: "https://theprint.in/ani-press-releases/2-out-of-3-users-of-dating-matrimony-apps-have-never-had-an-in-person-meeting-reveals-the-juleo-yougov-indian-matchmaking-2024-report/2253945",
    confidence: "medium",
  },
  pewOverwhelmed: {
    claim:
      "Among US users of dating sites and apps, 54% of women against 25% of men felt overwhelmed by the number of messages they received, and 64% of men against 40% of women felt insecure about receiving too few. US data from July 2022, not Indian.",
    source: "Pew Research Center, published 2 February 2023",
    url: "https://www.pewresearch.org/short-reads/2023/02/02/key-findings-about-online-dating-in-the-u-s/",
    confidence: "high",
  },
  pewEverPaid: {
    claim:
      "Only 35% of US online-dating users have ever paid, and 22% of those under 30. US data from July 2022, not Indian.",
    source: "Pew Research Center, published 2 February 2023",
    url: "https://www.pewresearch.org/short-reads/2023/02/02/key-findings-about-online-dating-in-the-u-s/",
    confidence: "high",
  },
  poolEstimate: {
    claim:
      "A back-of-envelope estimate puts the single pool in eLitmus's base at roughly 350,000 men to 80,000 women, about four to one, before anyone opts in. Its inputs (the share never married, the share unattached) are assumptions, so it is an order of magnitude and no more.",
    source: "My own estimate, built on AISHE enrolment and NFHS-5 marriage figures",
    confidence: "low",
  },
  aisheSplit: {
    claim:
      "Women were 29.1% and men 70.9% of India's undergraduate engineering and technology students in 2021-22, and women were 31.1% in 2023-24. This is a proxy: eLitmus does not publish its own gender mix.",
    source: "AISHE 2021-22 and 2023-24, Ministry of Education",
    url: "https://cdnbbsr.s3waas.gov.in/s392049debbe566ca5782a3045cf300a3c/uploads/2025/06/2025060466438560.pdf",
    confidence: "high",
  },
  nfhsMarriageAge: {
    claim:
      "Median age at first marriage was 28.6 for higher-educated men and 24.2 for higher-educated women. A national sample from 2019-21; no figure exists for urban graduates alone.",
    source: "NFHS-5, read through the DHS Program's data service",
    url: "https://api.dhsprogram.com/rest/dhs/data?countryIds=IA&surveyIds=IA2020DHS&indicatorIds=MA_AAFM_W_M25,MA_AAFM_W_M2B,MA_AAFM_M_M25,MA_AAFM_M_M30,MA_AAFM_M_M2B&breakdown=background&returnFields=IndicatorId,Indicator,CharacteristicCategory,CharacteristicLabel,Value,SurveyYearLabel&f=json&perpage=500",
    confidence: "high",
  },
  hingePrompts: {
    claim:
      "In 2024, likes sent on text prompts were 47% more likely to lead to a date than likes sent on photos. This is Hinge's own global data and shows a correlation, not a cause.",
    source: "Hinge press release, 15 January 2025",
    url: "https://hinge.co/press/prompt-feedback",
    confidence: "high",
  },
  jeevansathiEarnings: {
    claim:
      "87% of men accept a wife who earns more, while 15% of women accept a husband who earns less. From a matrimony site's survey of its own users.",
    source: "Jeevansathi Modern Matchmaking Report 2026, reported by ThePrint",
    url: "https://theprint.in/feature/indians-marry-within-caste-jeevansathi-report/2855931",
    confidence: "medium",
  },
  jeevansathiSearchAge: {
    claim:
      "The typical age at which its users start a partner search rose from 27 in 2016 to 29 in 2025. From a matrimony site's own platform data.",
    source: "Jeevansathi Modern Matchmaking Report 2026, reported by ThePrint",
    url: "https://theprint.in/feature/indians-marry-within-caste-jeevansathi-report/2855931",
    confidence: "medium",
  },
  photoDelayAbandoned: {
    claim:
      "Both best-known photo-delay apps gave up the format: S'More shut its app when it was acquired in February 2023, and Jigsaw now mainly runs in-person events. The Jigsaw detail is from Wikipedia, and no retention data was found for either.",
    source: "TechCrunch, 13 February 2023",
    url: "https://techcrunch.com/2023/02/13/tawkify-matchmaking-acquistion-smore-dating-app/",
    confidence: "medium",
  },
  choiceOverload: {
    claim:
      "Across three experiments, the chance of accepting a potential partner fell by an average of 27% from the first option viewed to the last. Peer-reviewed, but from 2020 and not Indian.",
    source: "Pronk and Denissen, Social Psychological and Personality Science 11(3), 2020",
    url: "https://research.tilburguniversity.edu/en/publications/a-rejection-mind-set-choice-overload-in-online-dating/",
    confidence: "high",
  },
  bumbleScrapsTimers: {
    claim:
      "In August 2026 Bumble scrapped both its rule that women message first and its 24-hour expiry. Its chief executive said its community was asking for more flexibility and less pressure, and its own survey found nearly two-thirds of women preferred men to message first.",
    source: "NBC News, 12 August 2026",
    url: "https://www.nbcnews.com/news/us-news/bumble-scraps-signature-rule-now-allows-men-make-first-move-dating-app-rcna592089",
    confidence: "high",
  },
  hingeWaitlistForMen: {
    claim: "Hinge is testing a waitlist for men in India. Said on an earnings call, read in a reproduced transcript.",
    source: "Match Group Q3 2026 earnings call, transcript reproduced by Webull",
    url: "https://www.webull.com/news/15858144823239680",
    confidence: "medium",
  },
  aisleFreeForWomen: {
    claim:
      "Info Edge told investors that making Aisle free for women had contributed to stronger participation and improved marketplace dynamics. A management statement with no numbers behind it.",
    source: "Info Edge Q3 FY26 earnings call, 13 February 2026",
    url: "https://www.infoedge.in/announcements/investor-concall-transcript-19feb2026.pdf",
    confidence: "high",
  },
  menPayOnAisle: {
    claim: "Men account for 90% of spending on Aisle. A company claim reported by Mint in August 2025.",
    source: "Mint, August 2025, as reprinted by Primus Partners",
    url: "https://primuspartners.in/docs/documents/Where%20the%20heart%20is%20India's%20dating%20app%20startups%20find%20loveoutside%20metros.pdf",
    confidence: "medium",
  },
  stalkingSurvey: {
    claim:
      "42% of 1,000 Indian respondents said they had experienced some form of online stalking by someone they were newly dating. A security vendor's survey with a broad definition, which also included people in long-term relationships.",
    source: "Kaspersky survey fielded January 2024, reported by IT Voice",
    url: "https://www.itvoice.in/over-40-of-online-daters-in-india-experience-digital-stalking",
    confidence: "medium",
  },
  subscriptionConversion: {
    claim:
      "The median share of downloads that become paying subscribers by day 35 is 0.7% for users in India and Southeast Asia, against 2.0% globally. Covers every kind of subscription app, not dating alone.",
    source: "RevenueCat, State of Subscription Apps 2026",
    url: "https://www.revenuecat.com/state-of-subscription-apps-2026/",
    confidence: "high",
  },
  naukriConversion: {
    claim:
      "Naukri's paid jobseeker services reach 2.6% of monthly active users, up from 1.3% six quarters earlier. A career product, not dating: the nearest benchmark for charging a base like this one.",
    source: "Info Edge Q1 FY27 earnings call, 10 August 2026",
    url: "https://www.infoedge.in/pdfs/financial_pdfs/f_Earnings/investor-concall-transcript-14aug26.pdf",
    confidence: "high",
  },
  breezePerDate: {
    claim:
      "Breeze charges only when a date is arranged: one token per person, usually 10 to 15 euros, with no subscriptions and no advertising. From the company's own page; its revenue and show-up rates are not disclosed.",
    source: "Breeze FAQ, read 18 November 2026",
    url: "https://breeze.social/faq",
    confidence: "high",
  },
  cappuccino: {
    claim: "A cappuccino in Bengaluru costs about Rs 233. Crowd-sourced prices from a few hundred contributors.",
    source: "Numbeo, 17-18 November 2026",
    url: "https://www.numbeo.com/cost-of-living/in/Bangalore",
    confidence: "low",
  },
  darkPatterns: {
    claim:
      "India's consumer regulator specifies 13 dark patterns, among them the subscription trap, and a yearly self-audit becomes mandatory for e-commerce entities from 1 January 2027. Whether a dating app counts as an e-commerce entity was not settled in my research.",
    source: "CCPA dark-pattern guidelines and the E-Commerce Amendment Rules 2026, as summarised by LexComply",
    url: "https://lexcomply.com/blog/dark-patterns-ecommerce-amendment-rules-2026-compliance-guide-6ac68b344325c",
    confidence: "high",
  },
  prepaidInstruments: {
    claim:
      "A closed balance, usable only for the issuer's own goods and services, needs no Reserve Bank authorisation but cannot pay for third-party services. A non-bank issuer of any other prepaid instrument needs authorisation and a net worth of at least Rs 5 crore. Separately, the payment aggregator directions say all refunds go back to the original method of payment.",
    source: "RBI Master Directions on Prepaid Payment Instruments, updated 30 September 2026",
    url: "https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12156",
    confidence: "high",
  },
  matchSettlement: {
    claim:
      "Match Group agreed in August 2025 to pay 14 million US dollars to settle charges over undisclosed guarantee conditions and subscriptions that were hard to cancel.",
    source: "US Federal Trade Commission press release, 12 August 2025",
    url: "https://www.ftc.gov/news-events/news/press-releases/2025/08/match-group-agrees-pay-14-million-permanently-stop-deceptive-advertising-cancellation-billing",
    confidence: "high",
  },
  timeleftDensity: {
    claim:
      "Timeleft opened more than 320 cities in 2024 through paid advertising, pulled back to roughly 200 to 220 because small cities lacked density, and now looks for 50 or more weekly participants in a city. From one writer's summary of an interview with its chief executive; the threshold is a paraphrase.",
    source: "How They Build, interview with Timeleft's chief executive, October 2025",
    url: "https://timfrin.substack.com/p/inside-timelefts-journey-to-connecting?open=false",
    confidence: "medium",
  },
  tinderFirstCampus: {
    claim:
      "Tinder's first network was one campus, which a co-founder described as 500 of the right people. From a retelling published in 2021; other accounts of the launch differ in their details.",
    source: "Andrew Chen's account, published by Charter (TIME), December 2021",
    url: "https://partners.time.com/charter/6129687/the-cold-start-problem-andrew-chen/",
    confidence: "medium",
  },
  emailBenchmarks: {
    claim:
      "Median email click rates are 2.09% overall and 1.23% for Asia. These describe active lists of people who opted in. Nothing I found measures a candidate list that has been dormant for three to six years being invited to an unrelated product.",
    source: "MailerLite benchmark of 3.6 million campaigns, December 2025",
    url: "https://www.mailerlite.com/blog/compare-your-email-performance-metrics-industry-benchmarks",
    confidence: "medium",
  },
  elitmusEmailOnly: {
    claim:
      "eLitmus's privacy policy (last modified 28 July 2023) says it may periodically send promotional emails about new products, while clause 10.5 of its terms of use says it will not use candidates' personal information for promotional phone calls or SMS.",
    source: "eLitmus privacy policy and terms of use, read November 2026",
    url: "https://elitmus.com/privacy_policy",
    confidence: "high",
  },
  elitmusPurposes: {
    claim:
      "The purposes eLitmus's privacy policy states for candidates' data are profiling, record keeping and sharing with client companies. The policy has no wording on withdrawing consent and does not mention dating.",
    source: "eLitmus privacy policy, read November 2026",
    url: "https://elitmus.com/privacy_policy",
    confidence: "high",
  },
  purposeRule: {
    claim:
      "Under the rules in force until about May 2027, sexual orientation is sensitive personal data and information collected is to be used for the purpose for which it was collected. Whether that purpose rule covers all personal information or only sensitive data is debated.",
    source: "Sensitive Personal Data Rules 2011, Rules 3 and 5(5), read on WIPO Lex",
    url: "https://www.wipo.int/edocs/lexdocs/laws/en/in/in098en.pdf",
    confidence: "high",
  },
  dpdpConsent: {
    claim:
      "Under the Digital Personal Data Protection Act 2023, consent must be free, specific, informed, unconditional and unambiguous, for a specified purpose. Applying this to eLitmus's candidate records is my reading; no regulator has decided such a case.",
    source: "DPDP Act 2023, sections 5 and 6, read on a section-by-section mirror",
    url: "https://dpdpa.com/dpdpa2023/chapter-2/section5.html",
    confidence: "high",
  },
  dpdpTiming: {
    claim:
      "The rules under that Act brought only a few provisions into force on 13 November 2025. The main duties follow eighteen months later, about 13 May 2027; law firms work the day out as 12, 13 or 14 May.",
    source: "Digital Personal Data Protection Rules 2025, Gazette text read on a third-party mirror",
    url: "https://dpdpa.com/DPDP_Rules_2025_English_only.pdf",
    confidence: "high",
  },
  clientCompanies: {
    claim:
      "eLitmus says more than 650 companies hire or assess through its platforms. Its own figure; another of its pages says over 600.",
    source: "eLitmus help forum, official post",
    url: "https://adda.elitmus.com/t/what-is-the-elitmus-ph-test/52",
    confidence: "medium",
  },
  phTestFee: {
    claim: `The pH Test costs Rs ${PH_TEST_FEE_INR}.`,
    source: "eLitmus test schedule, read 18 November 2026",
    url: "https://www.elitmus.com/tests",
    confidence: "high",
  },
  elitmusSize: {
    claim:
      "eLitmus is unfunded, was incorporated in 2005 and had about 24 to 29 employees in 2025. From a company-data site whose figures for eLitmus are not fully consistent.",
    source: "Tracxn profile, updated 8 November 2026",
    url: "https://tracxn.com/d/companies/elitmus/__kAMhhdjcUIpv61bs1H5sDuY5gWJ1AYCvCs9nglXsZPA",
    confidence: "medium",
  },
  intermediaryDuties: {
    claim:
      "The government told Parliament in March 2023 that the Intermediary Rules place duties on intermediaries, dating apps included, and that an intermediary which fails in them loses its exemption from liability.",
    source: "Ministry of Electronics and IT, reply to Rajya Sabha Unstarred Question 2009",
    url: "https://sansad.in/getFile/annex/259/AU2009.pdf?source=pqars",
    confidence: "high",
  },
  timeleftIndia: {
    claim:
      "Timeleft's own city pages show 485 bookings in Mumbai, 234 in Delhi and 178 in Bengaluru for October: under 900 a month across three metros. The pages give no year and do not define a booking, and Timeleft calls itself a friendship product.",
    source: "Timeleft city pages, read 18 November 2026",
    url: "https://timeleft.com/mumbai/",
    confidence: "high",
  },
  dateRequests: {
    claim:
      "On First Round's On Me, 500,000 date requests had become 10,000 completed dates by January 2025, about 2%. The founder's own figures.",
    source: "Pulse 2.0 interview, 24 January 2025",
    url: "https://pulse2.com/first-rounds-on-me-profile-joe-feminella-interview/",
    confidence: "medium",
  },
  cafeBillCase: {
    claim:
      "In a Delhi case of June 2024, a man matched on a dating app was confined at a cafe and made to pay Rs 1,21,917.70. Police said the chat had been run by a male operator and the venue shared the takings.",
    source: "The Tribune, citing Delhi Police, 28 June 2024",
    url: "https://www.tribuneindia.com/news/delhi/app-date-turns-costly-for-civil-services-aspirant-635145",
    confidence: "high",
  },
  takedownClock: {
    claim: `Since 20 February 2026 the Intermediary Rules have required action on a complaint about an intimate image or impersonation within ${TAKEDOWN_HOURS} hours, down from 24, and grievances to be resolved within ${GRIEVANCE_DAYS} days, down from 15. Read in a law firm's update that reproduces the amended text.`,
    source: "Shardul Amarchand Mangaldas, legislative update on the IT Rules Amendment 2026",
    url: "https://www.amsshardul.com/wp-content/uploads/2026/02/Legislative-Update-IT-Rules-Amendment.pdf",
    confidence: "high",
  },
  sirenClosed: {
    claim:
      "Siren was founded in Seattle in 2014 by Susie Lee and Katrina Hess, and women controlled who could see them. It announced its closure on 4 April 2017 and closed on 7 April, out of money after its lead investor, Blackrun Ventures, did not complete its commitment. One news report; no usage figures were published.",
    source: "GeekWire, April 2017",
    url: "https://www.geekwire.com/2017/dating-app-siren-empowered-women-shuts-running-money/",
    confidence: "medium",
  },
  sirenQuestion: {
    claim:
      "Anyone on Siren could answer its daily question, not only men, and a woman chose whom to let see her. A feature from 2015, while the app was running.",
    source: "The World (PRI), 3 February 2015",
    url: "https://theworld.org/stories/2015/02/03/dating-site-gives-women-more-control",
    confidence: "medium",
  },
  theCatch: {
    claim:
      "On The Catch, founded by Shannon Ong, a woman first chose men from their profiles. The first four to accept took part: she asked three questions and rated the answers without knowing who wrote which. The latest coverage I found is of its iPhone launch in March 2016, and what became of it is not known.",
    source: "TechCrunch, 12 February 2015",
    url: "https://techcrunch.com/2015/02/12/swiper-no-swiping/",
    confidence: "medium",
  },
  pickable: {
    claim:
      "Pickable let women browse without a profile of their own while only men were visible. Reported in October 2018, at launch, from the company's own description.",
    source: "Global Dating Insights, 22 October 2018",
    url: "https://www.globaldatinginsights.com/news/new-dating-app-pickable-lets-women-browse-anonymously/",
    confidence: "medium",
  },
  pickableBought: {
    claim:
      "The dating app Once bought Pickable in a deal dated early May 2019, reported on 28 May 2019. TechCrunch called Pickable a Once spin-out in January 2021; nothing later about it was found.",
    source: "Mobile Marketing Magazine, 28 May 2019",
    url: "https://mobilemarketingmagazine.com/once-buys-anonymous-dating-app-for-women-pickable/",
    confidence: "medium",
  },
  jeevansathiLosses: {
    claim:
      "Info Edge's matrimony site Jeevansathi had an operating loss of Rs 4 crore in FY26, against about Rs 120 crore a year a few years earlier. Its dating app Aisle billed Rs 39 crore in FY26.",
    source: "Info Edge Q4 FY26 earnings call, 22 May 2026",
    url: "https://www.infoedge.in/pdfs/financial_pdfs/f_Earnings/investor-concall-transcript-28May2026.pdf",
    confidence: "high",
  },
  matrimonyPrices: {
    claim:
      "On India's App Store, dating subscriptions list at Rs 99 to 2,499 and matrimony packs at Rs 5,200 to 19,900. List prices on one store on 18 November 2026, mostly without durations.",
    source: "Apple App Store India listings, read 18 November 2026",
    url: "https://apps.apple.com/in/app/tinder-dating-app-chat-date/id547702041",
    confidence: "high",
  },
} satisfies Record<string, Evidence>;

// --------------------------------------------------------------- decisions

export const DECISIONS: Decision[] = [
  {
    id: "nobody-listed",
    title: "Nobody is listed",
    decision:
      "There is no search, no feed and no directory of people. Another member can see your profile only because of something you did: you answered their question, or you introduced yourself to them. One server function decides it, every profile, photo and chat header goes through it, and it is covered by tests.",
    why: "Everywhere a 25-year-old woman can look for a partner, she is the one on display. In a pool with about four single men to each single woman, display means a flood for her and silence for him. So I took the display away and built the rest on what was left. It is also the one thing here that I did not find in any other answer to this brief that I read.",
    evidence: [EVIDENCE.juleoControl, EVIDENCE.pewOverwhelmed, EVIDENCE.poolEstimate],
    rejected: [
      {
        option: "A small curated set of profiles each day or each week",
        reason:
          "The common answer to this brief. It makes the shop window smaller, but she is still in it.",
      },
      {
        option: "Blurring or hiding photos until later",
        reason:
          "That hides the picture, not the person: she is still listed. The two best-known apps built on it both gave it up.",
      },
    ],
    assumption:
      "That women in this cohort would sooner be off display than have a listing's reach. The 74% is from a sponsored survey of app users in general, not of this cohort.",
    killLine:
      "The share of verified askers who post a question within 7 days of joining. Under 20%, being unlisted is not reason enough to ask.",
  },
  {
    id: "she-asks",
    title: "She asks, he answers unseen",
    decision: `The scarce side posts one question. Each person answering sees only a stub ("${EXAMPLE_STUB}") and writes ${ANSWER_MIN_CHARS} to ${ANSWER_MAX_CHARS} characters. She reads the words with a first name and an age, and one tap opens the full profile, photo included. Photos are never blurred or delayed. Only the reading order changes.`,
    why: "I took eLitmus's own model and moved it sideways. In hiring, the scarce side sets the test and the plentiful side gets a hearing before anyone asks which college he went to. Here he is read on what he wrote before his photo or his degree. That matters for this base, where sorting by status works against men from ordinary colleges.",
    evidence: [EVIDENCE.hingePrompts, EVIDENCE.jeevansathiEarnings, EVIDENCE.photoDelayAbandoned],
    rejected: [
      {
        option: "No photos at all, or photos that sharpen over several rounds",
        reason:
          "Photo-delay formats have a record of being abandoned. Here the photo is one tap away; I changed the order, not the access.",
      },
      {
        option: "Rounds, scenarios or games that both people must finish before they can talk",
        reason:
          "They give the scarce side homework for every match. Here she picks a card or writes one line, and the writing falls to the side with time to spare.",
      },
    ],
    assumption:
      "That eight short answers tell her more than eight profiles would, and feel lighter to read than an inbox. Hinge's figure is about likes on prompts inside a photo app, not about this format.",
    killLine:
      "The share of completed questions that lead to at least one introduction. Under 25%, the format is producing reading without choosing.",
  },
  {
    id: "eight-no-timer",
    title: "Eight answers, and no clock on her",
    decision: `A question closes at ${ANSWERS_PER_QUESTION} answers. She is never timed, and one tap passes on every answer she has not decided. The countdowns run on him: ${RESPONSE_WINDOW_HOURS} hours to say yes or step back. An answer she has not decided on after ${UNREAD_RETURN_DAYS} days goes back to its writer, so his turn is not stuck.`,
    why: "Eight is a few minutes of reading and enough to choose from, and people accept less as the options pile up. Timers on the scarce side have just been given up by the app that made them famous. I would sooner cap the pile than rush the reader.",
    evidence: [EVIDENCE.choiceOverload, EVIDENCE.bumbleScrapsTimers],
    rejected: [
      {
        option: "A 72-hour or 48-hour expiry on both sides",
        reason:
          "It is in every other answer to this brief that I read. It punishes the person with the most to read for being busy.",
      },
      {
        option: "A rule that the woman must write first, within a deadline",
        reason: "Bumble scrapped exactly that, deadline included, in August 2026.",
      },
    ],
    assumption:
      "Eight is a starting guess, not a tested optimum. And Bumble's reversal cuts against me as well: here she still makes the first named move. My bet is that it is lighter because he has already written to her, her opening line can be the default one, and nothing expires on her.",
    killLine: `The share of questions that reach ${ANSWERS_PER_QUESTION} answers within ${QUESTION_OPEN_DAYS} days. Under half, the number or the allowance is wrong.`,
  },
  {
    id: "roles-by-ratio",
    title: "Roles and price follow the ratio, not gender",
    decision: `Where one side of a city's pool outnumbers the other by ${ROLE_RATIO_THRESHOLD} to 1 or more, the scarcer side asks and the other answers. In a closer pool, and for people seeking their own gender or everyone, each member may do both. The fee attaches to answering.`,
    why: "The problem is arithmetic, not gender. If a city ever had more women than men, the men would ask and the women would answer and pay, under the same code. I describe the fee as a refundable charge on the side in surplus. In this base that side is men, and I say so openly.",
    evidence: [
      EVIDENCE.aisheSplit,
      EVIDENCE.nfhsMarriageAge,
      EVIDENCE.poolEstimate,
      EVIDENCE.aisleFreeForWomen,
      EVIDENCE.menPayOnAisle,
    ],
    rejected: [
      {
        option: "A waitlist that holds each city at a fixed balance of men and women",
        reason:
          "A cap hides a four-to-one ratio; it does not change it. It also leaves unsaid how long the surplus side waits and what it gets meanwhile.",
      },
      {
        option: "Writing the rule as free for women and paid for men",
        reason:
          "Simpler to explain, but it puts a price on a gender instead of on a place in a queue, and it has no answer for same-gender pools.",
      },
    ],
    assumption:
      "Pricing by role still charges men in practice. I have not had a lawyer's opinion on that, and I would get one before taking a rupee.",
  },
  {
    id: "equal-allowance",
    title: "Equal turns, counted from real reading",
    decision: `Every admitted answerer in a city has the same weekly allowance, between ${ALLOWANCE_MIN} and ${ALLOWANCE_MAX} answers, worked out from the questions asked in the last ${WEEK_DAYS} days. For its first ${FAIR_DRAW_HOURS} hours a question is offered to the ${FAIR_DRAW_SIZE} eligible people whose answers were read least in the last ${FAIR_DRAW_LOOKBACK_DAYS} days. Nothing for sale changes who is seen.`,
    why: "Her reading is the scarce thing, so I count it and share it out instead of promising a balance I cannot deliver. The honest part: when questions are short, some answerers still wait for a place. They see their position and how places are made, and the Board publishes what the median answerer's month looked like.",
    evidence: [EVIDENCE.pewOverwhelmed, EVIDENCE.hingeWaitlistForMen, EVIDENCE.menPayOnAisle],
    rejected: [
      {
        option: "A balanced waitlist with no stated wait",
        reason: "It tells the surplus side to wait and never says for what, or for how long.",
      },
      {
        option: "Paid boosts or priority",
        reason:
          "Men already do most of the spending on dating apps. Selling priority would sell her attention to the highest bidder.",
      },
      {
        option: "Letting a man skip the queue by bringing in a woman",
        reason:
          "It turns members into recruiters and women into currency. There is no reward of any kind here for recruiting anyone.",
      },
    ],
    assumption:
      "That a small guaranteed turn keeps a man writing longer than an open feed in which he is ignored. I have no evidence for that beyond the reasoning.",
  },
  {
    id: "staged-reveal",
    title: "She is revealed in stages",
    decision:
      "When she introduces herself he first sees only her first name, age, photo, city, her three lines and her opening line. What she does, her college (if she shows it), her home state and her languages appear only after his yes. Her employer is never shown to anyone. Before she introduces herself she is told that his yes may cost him money.",
    why: "A hostile review of my first design found the hole. He saw her whole profile for free, could decline for free, and held enough to find her elsewhere and skip the fee. Every man unwilling to pay became a rejection of a woman who had just shown herself. Now a man who steps back has seen little.",
    evidence: [EVIDENCE.stalkingSurvey, EVIDENCE.juleoControl],
    rejected: [
      {
        option: "Showing her full profile the moment she introduces herself",
        reason: "It was my first design, and it handed over everything before he had committed to anything.",
      },
      {
        option: "Promising that screenshots are blocked",
        reason:
          "A web page cannot block a screenshot. I say so on her screen instead of selling a protection I do not have.",
      },
    ],
    assumption: "That a first name, a face and three lines are enough for him to say yes, even when yes costs money.",
    killLine:
      "The share of introductions answered yes. Under 60%, her reveal is turning into rejections, and I move to authorising the fee when he writes his answer.",
  },
  {
    id: "seen-by-honest",
    title: "Seen by is honest, so a keep and a pass look the same",
    decision: `Seen by lists everyone who can read your profile right now, why, and until when. Once an asker decides on your answer, a keep and a pass both leave your profile readable to her for ${KEEP_DAYS} more days, so the list looks the same either way. Someone who has not introduced herself appears only as the person who asked that question, with no name and no word on whether she opened your profile.`,
    why: `He may only ever learn that his answer was read. In my first version a pass ended her view at once and a keep lasted ${KEEP_DAYS} days, so an honest list would have told him which she chose. I would sooner make both last equally long than make the list lie. The price is small: after a pass she can still open a profile she has read.`,
    evidence: [],
    rejected: [
      {
        option: "Ending her view the moment she passes",
        reason: "Then his Seen by list becomes a way to watch for passes.",
      },
      {
        option: "Leaving people who have not introduced themselves off the list",
        reason: "Then the list would hide someone who can read his profile, and it would no longer be honest.",
      },
      {
        option: "Showing when an unnamed asker last opened his profile",
        reason: "One opening time on two of his lines would tell him that both questions came from one person.",
      },
    ],
    assumption:
      "No evidence to cite: this is a rule of the design. I assume that a profile staying readable for a while after a pass costs an answerer less than learning that he was passed.",
  },
  {
    id: "price-at-his-yes",
    title: `${FEE}, and only at his yes`,
    decision: `Asking, answering, being read, the Readout, chat and every safety control are free. The one charge is ${FEE} when an answerer says yes to a named person's introduction. ${FIRST_INTRODUCTION_FREE ? "His first is free; he" : "He"} has ${countOf(WAIVERS_PER_YEAR, "waiver")} a year. It is refunded if she writes nothing for ${REFUND_IF_SILENT_DAYS} days after his yes, ends it without writing or within ${REFUND_IF_WITHDRAWN_HOURS} hours of it, deletes her account or is removed while they talk, or his report about her is upheld or unreviewed when she deletes her account.`,
    why: `The brief says users will not pay and use the free part. I agree: the free part is the whole product, and the charge comes when something he wanted has happened. ${FEE} is less than a cappuccino in Bengaluru, and I moved off Rs 199 because other answers to this brief charge it. I do not claim to earn only when people meet: I cannot know that they meet.`,
    evidence: [
      EVIDENCE.subscriptionConversion,
      EVIDENCE.naukriConversion,
      EVIDENCE.pewEverPaid,
      EVIDENCE.breezePerDate,
      EVIDENCE.cappuccino,
    ],
    rejected: [
      {
        option: "A monthly subscription at Rs 149 to 199",
        reason: "The nearest benchmarks convert about 1 to 3 in 100.",
      },
      {
        option: "Charging to answer",
        reason: "My first design. Paying to be read by someone who may never choose you is paying for hope.",
      },
      {
        option: "A Rs 99 commitment fee or deposit to confirm a date",
        reason: "It needs the service to arrange dates and hold members' money: I do neither.",
      },
    ],
    assumption: `That a man chosen by a named person will pay about a coffee's price to say yes. The right price is unknown: a pilot would compare Rs 99, ${INTRODUCTION_FEE_INR} and 249.`,
  },
  {
    id: "nothing-else-for-sale",
    title: "No subscriptions, boosts, deposits or scores",
    decision:
      "There is no subscription and no automatic renewal, no boost or paid priority, no deposit, wallet or credits, and no reliability score. Caste, religion and salary cannot be filters, because the database has no place for them.",
    why: "Each fails for its own reason, so I sell none of them. Subscriptions convert badly here and invite the traps regulators now fine. Boosts sell her attention. Holding members' money walks into payments law. And a score built on one person's unchecked report can be used as a weapon, often with no appeal.",
    evidence: [
      EVIDENCE.subscriptionConversion,
      EVIDENCE.darkPatterns,
      EVIDENCE.prepaidInstruments,
      EVIDENCE.matchSettlement,
    ],
    rejected: [
      {
        option: "A refundable deposit or credits, forfeited for going silent",
        reason:
          "Selling the currency of trust undermines it, and holding and passing on members' money has payments-law exposure.",
      },
      {
        option: "A reliability or reply-rate score shown on profiles",
        reason:
          "It rests on one side's account of what happened. Here a tag reaches its subject only as a total from several readers, and never in public.",
      },
    ],
    assumption:
      "That a pilot can do without them, because it is there to learn, not to earn. One small charge covers little of its costs, let alone a salary: the founder's Books show the sums.",
  },
  {
    id: "follow-up-and-paste",
    title: "One follow-up, and pasted text is labelled, not blocked",
    decision: `On an answer she has kept, she may send one follow-up, a ready-made one or up to ${FOLLOWUP_MAX_CHARS} characters of her own, while still unseen. He has ${FOLLOWUP_REPLY_HOURS} hours to reply and it costs him none of his allowance. Pasted text is saved with a flag, and she sees a small "pasted in" note.`,
    why: "The answer is the only signal, and it can be machine-written. Blocking paste stops nobody: he can retype from a second screen or use the rewrite button on his keyboard, and a block gets in the way of transliteration and voice typing. So the defence is in layers: questions that ask for a checkable detail from his own life, the label, her tags, and a follow-up that tests whether he can carry on. None of them is proof.",
    evidence: [],
    rejected: [
      {
        option: "Blocking paste in the answer box",
        reason: "Trivially bypassed, and it punishes honest drafts.",
      },
      {
        option: "A detector that marks answers as machine-written",
        reason:
          "I have no evidence that one would be reliable, and a false accusation shown to her is worse than a neutral label.",
      },
    ],
    assumption:
      "No evidence here, only reasoning: I assume a reader can tell a lived answer from a generic one when the question asks for a specific. The cheap test, not yet run, is to slip machine-written answers into real sets and see whether readers catch them.",
    killLine:
      'The share of tagged answers marked "generic". Over half, the answers are not worth her time and the format needs a different step.',
  },
  {
    id: "city-gate",
    title: `A city opens at ${CITY_OPENS_AT_ASKERS} askers, with a stop date`,
    decision: `A city opens when ${CITY_OPENS_AT_ASKERS} askers have verified, with the weekly allowance scaled down to match. If it has not reached ${CITY_OPENS_AT_ASKERS} by day ${CITY_STOP_DAY}, I close it and say so. A 90-day pilot has one go or no-go number: 90 askers asking each week by day 90.`,
    why: "Below that, the allowance is too thin to be worth anyone's time. My first gate was 150. The review pointed out that my sign-up rate for an email-only list, three to six years old, was a guess, and that at a fifth of it Bengaluru yields about 60 women. A gate of 150 might never have opened. A gate without a date is a way of never admitting failure.",
    evidence: [
      EVIDENCE.timeleftDensity,
      EVIDENCE.tinderFirstCampus,
      EVIDENCE.emailBenchmarks,
      EVIDENCE.elitmusEmailOnly,
    ],
    rejected: [
      {
        option: "Inviting the whole list in every city at once",
        reason: "Thin cities die. One product I looked at opened more than 300 and had to close about a hundred.",
      },
      {
        option: "Bengaluru first, with no threshold and no stop date",
        reason:
          "That is the usual plan. Without a number and a date it cannot fail, which means it cannot teach me anything.",
      },
    ],
    assumption: `That ${CITY_OPENS_AT_ASKERS} askers are enough. One question needs only ${ANSWERS_PER_QUESTION} people to answer it, so the unit is small, but ${CITY_OPENS_AT_ASKERS} is my judgement and not a measured threshold.`,
    killLine: `Fewer than ${CITY_OPENS_AT_ASKERS} verified askers by day ${CITY_STOP_DAY}: close the city and tell everyone who signed up.`,
  },
  {
    id: "who-is-invited",
    title: "Newer batches ask, older batches answer",
    decision:
      "Askers are invited from the 2020 to 2026 batches, about 21 to 28 years old. Answerers are invited from the 2016 to 2023 batches, about 24 to 32.",
    why: "The brief describes the 2020 to 2023 batches, so the men are about 24 to 28. If a woman of 25 mostly looks a few years up, the men she would consider shrink to about one batch, and the fair draw keeps landing on the same few. Older batches of men widen her choice. Each new graduating batch refills the asking side, which empties as women pair off and leave.",
    evidence: [EVIDENCE.nfhsMarriageAge, EVIDENCE.aisheSplit, EVIDENCE.jeevansathiSearchAge],
    rejected: [
      {
        option: "Inviting only the four batches the brief names",
        reason:
          "It leaves the answering side too young for the askers it is meant to serve, and gives the asking side no way to refill.",
      },
    ],
    assumption:
      "Two things I cannot check. That eLitmus holds usable records for batches outside 2020 to 2023: the brief names only those. And that women in this cohort choose men a few years older: I infer it from ages at marriage, not from asking them.",
  },
  {
    id: "one-email",
    title: "One invitation email, and no reuse of hiring data without consent",
    decision:
      "The only outreach is one clearly labelled email from eLitmus, with an unsubscribe link. Nothing about a candidate exists in the dating product until that person signs up, and then only the fields they tick are imported: name, degree, graduation year, and college if they choose. Scores have no column.",
    why: "People sat a test to get a job. Finding themselves enrolled in a dating app would be a breach of that, whatever the small print allows. The small print points the same way: eLitmus permits itself promotional email and rules out calls and SMS, and both the rules in force and the incoming Act tie data to the purpose it was collected for.",
    evidence: [EVIDENCE.elitmusEmailOnly, EVIDENCE.purposeRule, EVIDENCE.dpdpConsent, EVIDENCE.dpdpTiming],
    rejected: [
      {
        option: "Creating accounts for candidates from the hiring database",
        reason:
          "eLitmus's terms have a clause on sharing profile data with its other websites. A bundled consent like that is unlikely to meet the new Act's test, and I would not want to defend it to a candidate.",
      },
      {
        option: "Treating the list as a free warm start across email, SMS and messaging apps",
        reason:
          "Email is the only promotional channel eLitmus allows itself, and the addresses are three to six years old.",
      },
    ],
    assumption:
      "That eLitmus would send such an email, and that it reaches enough people. No benchmark exists for a list like this, so any sign-up figure I give is illustrative arithmetic and not a forecast.",
  },
  {
    id: "employers-out",
    title: "Employers are left out of the revenue",
    decision:
      "No employer pays for anything here, sees anything, or is pitched anything. There are no sponsored socials, no route through HR, and no employer page or export.",
    why: `eLitmus's hiring business rests on the companies that use it and on candidates trusting what a test company does with their details. At best, a first year of dating in one city earns the fees of about 150 pH Tests. I will not risk the first for the second. One client who objects, or one candidate who believes HR can see who is dating, costs more than the pilot can earn. That is as far as I can cost it: the upside has no evidence behind it, and the downside is the core business.`,
    evidence: [EVIDENCE.clientCompanies, EVIDENCE.elitmusPurposes, EVIDENCE.phTestFee],
    rejected: [
      {
        option: "Selling new-joiner socials to eLitmus's client companies",
        reason:
          "I found one price quoted for this, Rs 45,000 a pack, with nothing to support it. Selling it would also need an account manager to pitch a dating product to a hiring client.",
      },
      {
        option: "Having venues or brands pay for each confirmed date",
        reason: "It needs field sales and proof of attendance, and nobody I read has costed either.",
      },
    ],
    assumption:
      "I found no evidence either way on whether eLitmus's clients would tolerate a dating product, or whether candidates would trust a hiring brand with dating data. I have assumed the cautious answer to both. The brief names corporate relationships as an asset, so leaving them out is a cost I am choosing.",
  },
  {
    id: "no-dates",
    title: "The service arranges no dates",
    decision: `It books no venue, sells no ticket and proposes no time or place. It claims only that identity and degree were checked. Being single is a signed declaration. After ${SAFETY_CARD_AFTER_MESSAGES} messages a card on meeting safely appears in the conversation, and each side can tap "we met".`,
    why: "Three reasons. Liability: the law's protection covers what members post, on condition that the service does its duties, and I would not stretch it to dates the service organised or promises it made. Operations: venue partners need field sales and proof of attendance, which a company of about thirty people would have to staff. Evidence: the one organised-meeting product in India whose numbers I could read is small, and on a date-request app abroad about one request in fifty became a date.",
    evidence: [
      EVIDENCE.intermediaryDuties,
      EVIDENCE.elitmusSize,
      EVIDENCE.timeleftIndia,
      EVIDENCE.dateRequests,
      EVIDENCE.cafeBillCase,
    ],
    rejected: [
      {
        option: "Dates at partner cafes, with a fee or venue credit",
        reason: "It is in most other answers to this brief. It makes the service responsible for the evening.",
      },
      {
        option: "Small-group tables or mixers as the core",
        reason:
          "The closest product I could measure in India, a friendship dinner service, shows under 900 bookings a month across three metros.",
      },
    ],
    assumption:
      "That two people who are talking can arrange their own first meeting. The cost is real: I do not control the venue, which is exactly what the cafe-bill scam exploits. A warning card is a weaker defence than a vetted venue, and I have accepted that.",
  },
  {
    id: "not-new",
    title: "This mechanic is not new",
    decision:
      "I say this first, here and in my written answers. Siren ran almost this loop in Seattle from 2014 to 2017. The Catch ran blind answers to a woman's questions in 2015. Pickable took women out of the listing in 2018. I am not claiming an invention.",
    why: "Siren closed when its lead investor did not complete its funding, The Catch has no coverage I could find after March 2016, and Once bought Pickable in 2019. Four things differ here. The cohort is closed and identity-checked. She asks her own private question of eight people she has not picked, not a public question of the day. Attention is counted and shared out for a four-to-one pool. And it is a bootstrapped pilot that charges at an outcome and has a kill line, not a venture-funded launch.",
    evidence: [
      EVIDENCE.sirenClosed,
      EVIDENCE.sirenQuestion,
      EVIDENCE.theCatch,
      EVIDENCE.pickable,
      EVIDENCE.pickableBought,
    ],
    rejected: [
      {
        option: "Presenting the mechanic as original",
        reason: "It is not true, and a reader who remembers Siren would rightly conclude that I had not looked.",
      },
      {
        option: "Abandoning the mechanic because its closest precedent shut down",
        reason:
          "The reported cause was funding. A cheap pilot is the way to find out whether that was all.",
      },
    ],
    assumption:
      "That Siren failed for want of money and not because the loop stopped working. I have one news report for that and no usage data, so I hold it loosely. These precedents came from a handful of searches during a hostile review of my concept, and I have since re-read each source. There may be others I missed.",
  },
  {
    id: "auto-hide",
    title: `Software meets the ${TAKEDOWN_HOURS}-hour clock`,
    decision:
      "A report of an intimate image, or of a fake or impersonating profile, can hide the reported profile and photo at once, before any person has looked. The grievance page lists when. A person then reviews it. If the report is upheld and came from someone who paid to say yes to the person reported, that fee is refunded.",
    why: `The rules have required action on such complaints within ${TAKEDOWN_HOURS} hours since February 2026. A company of about thirty people has nobody on shift at three in the morning, and I will not pretend a pilot hires night moderators. The cost is that a false report can hide an honest person until someone reviews it. I accept that: a hidden profile can be restored, and an image left up cannot be taken back.`,
    evidence: [EVIDENCE.takedownClock, EVIDENCE.elitmusSize],
    rejected: [
      {
        option: "Human moderators on call around the clock from the first day",
        reason: "It is the textbook answer, and a pilot this size cannot staff it. Hiding first is the honest substitute.",
      },
    ],
    assumption:
      "That hiding first and reviewing afterwards counts as acting on the complaint. That is my reading, not a lawyer's. I also assume false reports will be rare enough that hiding first does more good than harm.",
  },
  {
    id: "simulated",
    title: "What is simulated in this prototype",
    decision:
      'Four things are simulated and labelled wherever they appear: eLitmus verification (an invented table stands in for records I cannot see), the identity check for people outside the base, payments (a ledger marked as test; no gateway), and email (written to an in-app outbox, never sent). The city is seeded at about four answerers to each asker on purpose, every seeded member is labelled "Demo persona", and time moves when you press a button. The operator and the Grievance Officer are placeholders.',
    why: "I have no access to eLitmus's records and no company to take payments, and one evaluator has to see the whole loop alone in five minutes. The rules are real: visibility, eligibility, the allowance, the fair draw, refunds, the consent record, export and deletion all run as code with tests. I would sooner label a stand-in than present a text box as a moat.",
    evidence: [],
    rejected: [
      {
        option: "Presenting the demo's numbers as traction",
        reason: "They are computed from rows, but I generated the rows.",
      },
      {
        option: "Connecting a real payment gateway in test mode",
        reason: "More to explain and nothing learned. A plain ledger shows the same rules.",
      },
    ],
    assumption:
      "Nothing to cite: this is a statement about the build. I assume an evaluator trusts a labelled stand-in more than a polished fake. No number in the demo is evidence that the product works.",
  },
  {
    id: "honest-money",
    title: "The honest size of the money",
    decision:
      "I present city one as an experiment sized to what a bootstrapped company can afford to lose, not as a business.",
    why: `Revenue is questions, times introductions per question, times the shares answered yes, paid for and kept after refunds, times ${FEE}. My first sum counted every introduction as paid; at Rs 199 the review corrected it to roughly Rs 1 to 2 lakh a year. At ${FEE}, on generous volumes, the founder's Books put a first year at about Rs 1.3 lakh, the fees of about 150 pH Tests: a ceiling and not a forecast. To matter, it needs more cities, new batches refilling the asking side, older batches answering, and a larger charge when a pair turns serious (a verified page a family can read, described but not built).`,
    evidence: [
      EVIDENCE.phTestFee,
      EVIDENCE.elitmusSize,
      EVIDENCE.jeevansathiLosses,
      EVIDENCE.matrimonyPrices,
    ],
    rejected: [
      {
        option: "Multiplying a conversion rate by the whole base of a million",
        reason:
          "The list is cold and reachable only by email. The binding number is how many women ask each week in one city.",
      },
      {
        option: "Funding years of losses to buy scale",
        reason:
          "The one hiring company I know of that did this in matchmaking lost about Rs 120 crore a year at the worst point.",
      },
    ],
    assumption:
      "Every factor in that formula is a guess, including six to ten questions from each asker before she leaves. The larger charge rests only on matrimony listing several times higher than dating.",
    killLine: "Fewer than 90 askers asking each week by day 90 of the pilot: stop, and do not open a second city.",
  },
];
