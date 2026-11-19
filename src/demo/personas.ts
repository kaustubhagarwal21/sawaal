/**
 * The named demo personas.
 *
 * An evaluator tries the app alone, so the people on the other side of every
 * exchange are written here by hand. They are invented: no real person is
 * described. Each one is an ordinary engineering graduate working in
 * Bengaluru, most of them a long way from home, because those are the people
 * the product is for.
 *
 * This file is data only. The seeder turns each entry into an account (the
 * email address is built from `key`) and the persona engine makes them act.
 * Every persona is labelled "Demo persona" wherever a member can see them.
 */

import type { Gender, Intent, Seeking } from "@/config/options";

export type Persona = {
  /** Lower-case first name. Unique, because the sign-in email is built from it. */
  key: string;
  firstName: string;
  gender: Gender;
  seeking: Seeking;
  birthYear: number;
  homeState: string;
  languages: string[];
  intent: Intent;
  roleTitle: string;
  /** Never shown to anyone. Kept only so "never show me to my employer" has something to compare. */
  employer: string;
  college: string;
  degree: string;
  gradYear: number;
  showCollege: boolean;
  aboutWeekend: string;
  aboutSurprise: string;
  aboutLookingFor: string;
  /** The seven-digit id this persona has in the simulated eLitmus directory. */
  candidateId: string;
};

/** A persona the evaluator signs in as. `shows` is the line on the sign-in screen. */
export type EvaluatorPersona = Persona & { shows: string };

/**
 * A seeded asker with an open question that a real member can answer.
 * Her script says what she does once she has read a considered answer.
 */
export type AskerPersona = Persona & {
  question: { cardId: string };
  script: {
    whenAnswerIsConsidered: "introduce" | "pass";
    /** What she writes when she introduces herself. Empty for those who pass. */
    openingLine: string;
    /** True for the one asker who introduces herself and then never replies, so the refund can be seen. */
    goesSilent: boolean;
  };
};

// ------------------------------------------------------------- evaluators

export const EVALUATORS: EvaluatorPersona[] = [
  {
    key: "ananya",
    firstName: "Ananya",
    gender: "woman",
    seeking: "men",
    birthYear: 2001,
    homeState: "Uttar Pradesh",
    languages: ["English", "Hindi"],
    intent: "long_term",
    roleTitle: "Backend engineer",
    employer: "an education technology company",
    college: "Institute of Engineering and Technology, Lucknow",
    degree: "B.Tech, Computer Science and Engineering",
    gradYear: 2023,
    showCollege: true,
    aboutWeekend:
      "Saturday is laundry and a long call home to Lucknow. Sunday I walk to a bakery in Indiranagar and read there till they need the table.",
    aboutSurprise:
      "I can fix a ceiling fan regulator. My father taught all three of us, and I have done it twice for neighbours here.",
    aboutLookingFor:
      "Someone kind who can hold a conversation without checking his phone. I would like to be asked a second question.",
    candidateId: "4127365",
    shows: "Asks. She has not posted a question yet, so nobody at all can see her. Start here.",
  },
  {
    key: "meera",
    firstName: "Meera",
    gender: "woman",
    seeking: "men",
    birthYear: 1999,
    homeState: "Kerala",
    languages: ["English", "Malayalam", "Hindi"],
    intent: "marriage_soon",
    roleTitle: "Data analyst",
    employer: "a health insurance technology company",
    college: "Government Engineering College, Thrissur",
    degree: "B.Tech, Electronics and Communication Engineering",
    gradYear: 2021,
    showCollege: true,
    aboutWeekend:
      "A long swim on Saturday morning, then cooking something slow. Sunday evenings I call my grandmother in Thrissur and she reviews my week.",
    aboutSurprise: "I learnt to drive on my uncle's old jeep, and I still cannot park anything smaller without help.",
    aboutLookingFor:
      "Someone steady, who says what he means and is on good terms with his own family. I am thinking about marriage, without panic.",
    candidateId: "3980214",
    shows: "Asks. Her question has a full set of answers waiting to be read, and one conversation is already under way.",
  },
  {
    key: "rohit",
    firstName: "Rohit",
    gender: "man",
    seeking: "women",
    birthYear: 2000,
    homeState: "Odisha",
    languages: ["English", "Odia", "Hindi"],
    intent: "long_term",
    roleTitle: "QA engineer",
    employer: "Mphasis",
    college: "Veer Surendra Sai University of Technology, Burla",
    degree: "B.Tech, Information Technology",
    gradYear: 2022,
    showCollege: true,
    aboutWeekend:
      "Football on Saturday at a turf in HSR, then I sleep as if I played ninety minutes. Sunday is for cooking one proper meal and calling home.",
    aboutSurprise:
      "I find bugs for a living and cannot leave a spelling mistake on a menu alone. I have told two restaurants. One fixed it.",
    aboutLookingFor:
      "Someone who is straight with me and likes to laugh. Looking for something long-term, and happy to start with a good conversation.",
    candidateId: "4056731",
    shows:
      "Answers. He has one answer left this week and a Readout of how his earlier answers did. His first introduction will be free.",
  },
  {
    key: "imran",
    firstName: "Imran",
    gender: "man",
    seeking: "women",
    birthYear: 1999,
    homeState: "Madhya Pradesh",
    languages: ["English", "Hindi", "Urdu"],
    intent: "marriage_soon",
    roleTitle: "Full-stack developer",
    employer: "a travel booking company",
    college: "Lakshmi Narain College of Technology, Bhopal",
    degree: "B.Tech, Computer Science and Engineering",
    gradYear: 2021,
    showCollege: true,
    aboutWeekend:
      "Saturday morning is a walk around Ulsoor Lake, which is my stand-in for the Upper Lake in Bhopal. Then a long breakfast and old film songs.",
    aboutSurprise: "I write couplets in a notebook that nobody has seen. They are not good yet. I am patient.",
    aboutLookingFor:
      "Someone with a sense of humour and her own opinions. I would like to build something that lasts, at an honest pace.",
    candidateId: "3962408",
    shows:
      "Answers. Someone has introduced herself and is waiting for his yes. His first was free, so this one shows the test checkout.",
  },
  {
    key: "vikram",
    firstName: "Vikram",
    gender: "man",
    seeking: "women",
    birthYear: 1998,
    homeState: "Rajasthan",
    languages: ["English", "Hindi"],
    intent: "long_term",
    roleTitle: "Systems engineer",
    employer: "Tech Mahindra",
    college: "Jodhpur Institute of Engineering and Technology",
    degree: "B.Tech, Mechanical Engineering",
    gradYear: 2020,
    showCollege: false,
    aboutWeekend:
      "I ride out early on Saturday towards Nandi Hills and am back before the traffic wakes up. Sunday I repair things that are not quite broken.",
    aboutSurprise: "I can make dal baati on a gas stove, without a tandoor. It took eleven attempts and one smoke alarm.",
    aboutLookingFor:
      "Someone patient and curious. I am new to this and would rather be read properly once than glanced at a hundred times.",
    candidateId: "3871295",
    shows: "Answers, but not yet. The city has no place free for him, so he is waiting and can see where he stands.",
  },
];

// ------------------------------------------------------- named answerers

/**
 * The twelve men who answer a real member's question. Each has a distinct
 * voice, kept consistent across this profile, his answers in
 * `answer-bank.ts` and his messages in `chat-lines.ts`, so that an asker who
 * opens a profile after reading an answer meets the same person.
 */
export const NAMED_ANSWERERS: Persona[] = [
  {
    // Dry and funny.
    key: "karthik",
    firstName: "Karthik",
    gender: "man",
    seeking: "women",
    birthYear: 1997,
    homeState: "Tamil Nadu",
    languages: ["English", "Tamil"],
    intent: "long_term",
    roleTitle: "Software engineer",
    employer: "a logistics technology company",
    college: "Thiagarajar College of Engineering, Madurai",
    degree: "B.E., Computer Science and Engineering",
    gradYear: 2019,
    showCollege: true,
    aboutWeekend:
      "Filter coffee, a slow walk to a second-hand bookshop on Church Street, and losing at chess to my flatmate. In that order.",
    aboutSurprise: "I have read every instruction manual in our flat, cover to cover. The one for the mixer is underrated.",
    aboutLookingFor: "Someone who laughs before she finishes her own joke. Long-term, no hurry and no games.",
    candidateId: "3745162",
  },
  {
    // Over-explains, with brackets.
    key: "sourav",
    firstName: "Sourav",
    gender: "man",
    seeking: "women",
    birthYear: 1996,
    homeState: "West Bengal",
    languages: ["English", "Bengali", "Hindi"],
    intent: "marriage_soon",
    roleTitle: "Data engineer",
    employer: "Cognizant",
    college: "Dr. B. C. Roy Engineering College, Durgapur",
    degree: "B.Tech, Electronics and Communication Engineering",
    gradYear: 2018,
    showCollege: true,
    aboutWeekend:
      "Sunday is the fish market by 9, then macher jhol, then a football match on the laptop. Saturday is a quiz if there is one (there usually is).",
    aboutSurprise:
      "I keep a physical folder of every bill and agreement in our flat, with coloured tabs. It has won two arguments with landlords.",
    aboutLookingFor:
      "Someone who will tell me, kindly, when I have explained enough. I am looking to settle down in the next couple of years.",
    candidateId: "3618497",
  },
  {
    // Earnest.
    key: "faizan",
    firstName: "Faizan",
    gender: "man",
    seeking: "women",
    birthYear: 1998,
    homeState: "Bihar",
    languages: ["English", "Hindi", "Urdu"],
    intent: "marriage_soon",
    roleTitle: "Android developer",
    employer: "a health technology startup",
    college: "Muzaffarpur Institute of Technology",
    degree: "B.Tech, Information Technology",
    gradYear: 2020,
    showCollege: true,
    aboutWeekend:
      "Sunday morning I teach maths to our watchman's daughter, then biryani with my flatmates. In the evening I call home to Gaya and talk till dinner.",
    aboutSurprise:
      "I can stitch a shirt button so that it never comes off. My father is a tailor and it was the first thing he taught me.",
    aboutLookingFor:
      "Someone honest and warm, who wants a family one day. I would like to marry in the next couple of years, without rushing the person.",
    candidateId: "3890526",
  },
  {
    // Shy.
    key: "joel",
    firstName: "Joel",
    gender: "man",
    seeking: "women",
    birthYear: 2000,
    homeState: "Kerala",
    languages: ["English", "Malayalam"],
    intent: "long_term",
    roleTitle: "DevOps engineer",
    employer: "Infosys",
    college: "Mar Athanasius College of Engineering, Kothamangalam",
    degree: "B.Tech, Computer Science and Engineering",
    gradYear: 2022,
    showCollege: false,
    aboutWeekend:
      "Badminton on Sunday morning with two friends from my PG. In the evening I practise guitar with headphones on, so only I know how it is going.",
    aboutSurprise: "I recorded forty minutes of rain on our roof in Kottayam, and I listen to it to fall asleep.",
    aboutLookingFor: "Someone patient. I am quiet at first and better later. I would like something that lasts.",
    candidateId: "4093817",
  },
  {
    // Warm and loud.
    key: "gurpreet",
    firstName: "Gurpreet",
    gender: "man",
    seeking: "women",
    birthYear: 1996,
    homeState: "Punjab",
    languages: ["English", "Hindi", "Punjabi"],
    intent: "marriage_soon",
    roleTitle: "Site reliability engineer",
    employer: "a telecom software company",
    college: "Guru Nanak Dev Engineering College, Ludhiana",
    degree: "B.Tech, Information Technology",
    gradYear: 2018,
    showCollege: true,
    aboutWeekend:
      "Sunday is rajma day at our flat in Koramangala. I cook for four and somehow nine people eat. Saturday I play volleyball and shout a lot.",
    aboutSurprise: "I was against idli when I came here. I now eat set dosa four times a week and defend it to my cousins.",
    aboutLookingFor:
      "Someone with a big laugh who is close to her family. I am ready to settle down, and my mother is even more ready.",
    candidateId: "3627941",
  },
  {
    // Bland. His profile is as vague as most of his answers, on purpose:
    // he is what the product is built to help a reader tell apart.
    key: "aditya",
    firstName: "Aditya",
    gender: "man",
    seeking: "women",
    birthYear: 1998,
    homeState: "Maharashtra",
    languages: ["English", "Hindi", "Marathi"],
    intent: "open",
    roleTitle: "Software engineer",
    employer: "Tata Consultancy Services",
    college: "K. K. Wagh Institute of Engineering Education and Research, Nashik",
    degree: "B.E., Computer Engineering",
    gradYear: 2020,
    showCollege: true,
    aboutWeekend:
      "I like to relax on weekends, watch movies and web series, and go out with friends. Sometimes I explore new places in the city.",
    aboutSurprise: "I am a simple person, but I can be very funny once you get to know me. I am also a good listener.",
    aboutLookingFor:
      "Looking for a caring and understanding partner with a positive attitude. Someone who values family and friendship.",
    candidateId: "3876053",
  },
  {
    // Methodical. Plans, lists and numbers.
    key: "nikhil",
    firstName: "Nikhil",
    gender: "man",
    seeking: "women",
    birthYear: 1997,
    homeState: "Telangana",
    languages: ["English", "Telugu", "Hindi"],
    intent: "long_term",
    roleTitle: "Frontend engineer",
    employer: "an online grocery company",
    college: "Kakatiya Institute of Technology and Science, Warangal",
    degree: "B.Tech, Computer Science and Engineering",
    gradYear: 2019,
    showCollege: true,
    aboutWeekend:
      "Sunday starts with 8 km around Cubbon Park and idli at the cart by the gate. Then laundry, groceries for exactly five dinners, and one film.",
    aboutSurprise: "There is a spreadsheet for our gas cylinder. We have not run out in the middle of cooking since 2023.",
    aboutLookingFor:
      "Someone who will not mind a plan, and will tear it up now and then. Looking for something long-term.",
    candidateId: "3759284",
  },
  {
    // Reflective, the oldest of the twelve.
    key: "pranjal",
    firstName: "Pranjal",
    gender: "man",
    seeking: "women",
    birthYear: 1995,
    homeState: "Assam",
    languages: ["English", "Assamese", "Hindi"],
    intent: "marriage_soon",
    roleTitle: "Test lead",
    employer: "Wipro",
    college: "Jorhat Engineering College",
    degree: "B.E., Computer Science and Engineering",
    gradYear: 2017,
    showCollege: true,
    aboutWeekend:
      "An early walk around Kaikondrahalli lake, then tea made the way my father makes it, without milk. The rest is a book and a slow dal.",
    aboutSurprise:
      "My father posts me tea leaves from Jorhat every three months, with a note on how long to steep them. I follow the note.",
    aboutLookingFor:
      "Someone thoughtful, who is comfortable with quiet. I would like to marry a person I can keep talking to.",
    candidateId: "3502176",
  },
  {
    // Plain-spoken and practical.
    key: "manoj",
    firstName: "Manoj",
    gender: "man",
    seeking: "women",
    birthYear: 1996,
    homeState: "Karnataka",
    languages: ["English", "Kannada", "Hindi"],
    intent: "marriage_soon",
    roleTitle: "Embedded engineer",
    employer: "an automotive electronics company",
    college: "KLE Technological University, Hubballi",
    degree: "B.E., Electronics and Communication Engineering",
    gradYear: 2018,
    showCollege: true,
    aboutWeekend:
      "Every second Saturday I take the night bus home to Hubballi. Other weekends I service my bike and fix whatever is broken in the flat.",
    aboutSurprise: "I can make proper girmit in ten minutes. My father taught me. He ate it at the bus stand after every shift.",
    aboutLookingFor:
      "A straightforward person who respects family. I do not say big lines, I show up. Looking to settle down.",
    candidateId: "3634708",
  },
  {
    // The youngest. Eager, and types the way he talks.
    key: "harsha",
    firstName: "Harsha",
    gender: "man",
    seeking: "women",
    birthYear: 2001,
    homeState: "Andhra Pradesh",
    languages: ["English", "Telugu"],
    intent: "open",
    roleTitle: "Backend developer",
    employer: "a fintech startup",
    college: "Vasireddy Venkatadri Institute of Technology, Guntur",
    degree: "B.Tech, Computer Science and Engineering",
    gradYear: 2023,
    showCollege: true,
    aboutWeekend:
      "Tennis-ball cricket at 6 am on Sunday near Marathahalli bridge. We have lost five in a row. Then dosa with the team and sleep till 3.",
    aboutSurprise:
      "I run a monthly savings chit with five friends from office. I copied the idea from my mother and her street in Guntur.",
    aboutLookingFor:
      "Someone fun who can handle spice and a lot of talking. Not in a hurry, but I am serious when I say I am serious.",
    candidateId: "4168932",
  },
  {
    // Self-deprecating, and honest about his faults.
    key: "shubham",
    firstName: "Shubham",
    gender: "man",
    seeking: "women",
    birthYear: 1999,
    homeState: "Uttar Pradesh",
    languages: ["English", "Hindi"],
    intent: "long_term",
    roleTitle: "QA automation engineer",
    employer: "HCLTech",
    college: "Pranveer Singh Institute of Technology, Kanpur",
    degree: "B.Tech, Computer Science and Engineering",
    gradYear: 2021,
    showCollege: false,
    aboutWeekend:
      "Honestly: I wake up late, promise to clean my room, and end up on a long walk instead. My flatmate cooks and I do the dishes.",
    aboutSurprise: "I have walked thirty minutes every day since June. I am still not a fitness person, just a person who walks.",
    aboutLookingFor:
      "Someone who will laugh at my jokes and then ask what I actually meant. Long-term. I am tidier in person than my room suggests.",
    candidateId: "3984615",
  },
  {
    // A storyteller, close to his grandmother.
    key: "ashutosh",
    firstName: "Ashutosh",
    gender: "man",
    seeking: "women",
    birthYear: 1997,
    homeState: "Odisha",
    languages: ["English", "Odia", "Hindi"],
    intent: "long_term",
    roleTitle: "Cloud support engineer",
    employer: "Capgemini",
    college: "Silicon Institute of Technology, Bhubaneswar",
    degree: "B.Tech, Electrical and Electronics Engineering",
    gradYear: 2019,
    showCollege: true,
    aboutWeekend:
      "I call my grandmother at 7 on Sunday, then try to cook her dalma. When it fails I go to the Odia mess in BTM and nobody has to know.",
    aboutSurprise: "I keep a note on my phone of things my grandmother says. It has 140 entries, mostly about food.",
    aboutLookingFor:
      "Someone who likes long stories and close families. I want something lasting, built slowly and properly.",
    candidateId: "3741869",
  },
];

// ---------------------------------------------------------- named askers

/**
 * The eight women whose open questions a real member can answer. Each asked a
 * different card. Five introduce themselves when the answer they read is a
 * considered one and three pass, so an evaluator who signs in as an answerer
 * meets both outcomes. Tanvi introduces herself and then never replies: she
 * is how the refund for silence is shown.
 */
export const NAMED_ASKERS: AskerPersona[] = [
  {
    key: "sneha",
    firstName: "Sneha",
    gender: "woman",
    seeking: "men",
    birthYear: 2000,
    homeState: "Karnataka",
    languages: ["English", "Kannada", "Hindi"],
    intent: "long_term",
    roleTitle: "Software engineer",
    employer: "an enterprise software company",
    college: "Sri Jayachamarajendra College of Engineering, Mysuru",
    degree: "B.E., Information Science and Engineering",
    gradYear: 2022,
    showCollege: true,
    aboutWeekend:
      "Slow mornings with filter coffee and the plants on my too-small balcony. Saturday evening is a Kannada play or a film, if a friend is free.",
    aboutSurprise: "I have kept twelve plants alive through three flat moves. Every pot has a label with the date I got it.",
    aboutLookingFor:
      "Someone easy to talk to, who is curious about small things. Long-term, and I would like to enjoy the getting-to-know part.",
    candidateId: "4089153",
    question: { cardId: "last-sunday" },
    script: {
      whenAnswerIsConsidered: "introduce",
      openingLine: "I liked your answer. It sounded like a real day and not a brochure. I am Sneha.",
      goesSilent: false,
    },
  },
  {
    key: "tanvi",
    firstName: "Tanvi",
    gender: "woman",
    seeking: "men",
    birthYear: 2001,
    homeState: "Maharashtra",
    languages: ["English", "Hindi", "Marathi"],
    intent: "open",
    roleTitle: "Associate consultant",
    employer: "an analytics consulting firm",
    college: "Shri Ramdeobaba College of Engineering and Management, Nagpur",
    degree: "B.E., Electronics Engineering",
    gradYear: 2023,
    showCollege: true,
    aboutWeekend:
      "Usually a trek or a long drive planned at the last minute. If I am in the city I am asleep till noon, sorry.",
    aboutSurprise: "I can finish a full Nagpur saoji thali without touching the water. Nobody at office believes it until they see it.",
    aboutLookingFor:
      "Someone interesting to talk to. I am not sure what I want yet, and I would rather say so than pretend.",
    candidateId: "4172640",
    question: { cardId: "one-dish" },
    script: {
      whenAnswerIsConsidered: "introduce",
      openingLine: "Your answer made me hungry, which I think was the test. I am Tanvi. Hello.",
      goesSilent: true,
    },
  },
  {
    key: "ritika",
    firstName: "Ritika",
    gender: "woman",
    seeking: "men",
    birthYear: 1999,
    homeState: "Bihar",
    languages: ["English", "Hindi"],
    intent: "marriage_soon",
    roleTitle: "Data analyst",
    employer: "a retail analytics company",
    college: "Birla Institute of Technology, Patna",
    degree: "B.Tech, Computer Science and Engineering",
    gradYear: 2021,
    showCollege: true,
    aboutWeekend:
      "Saturday is the week's vegetables from Madiwala market and a call with my mother while I cook. Sunday I sketch strangers in cafes.",
    aboutSurprise:
      "I moved here knowing nobody and had food poisoning by week two. My PG roommate from that month is still my emergency contact.",
    aboutLookingFor:
      "Someone dependable and gentle, who notices things. I am thinking of marriage in a couple of years, with the right person.",
    candidateId: "3975381",
    question: { cardId: "first-month-here" },
    script: {
      whenAnswerIsConsidered: "introduce",
      openingLine: "Your answer stayed with me after I closed the app. I am Ritika, the one who asked.",
      goesSilent: false,
    },
  },
  {
    key: "divya",
    firstName: "Divya",
    gender: "woman",
    seeking: "men",
    birthYear: 2002,
    homeState: "Andhra Pradesh",
    languages: ["English", "Telugu", "Hindi"],
    intent: "long_term",
    roleTitle: "Associate software engineer",
    employer: "Accenture",
    college: "Gayatri Vidya Parishad College of Engineering, Visakhapatnam",
    degree: "B.Tech, Computer Science and Engineering",
    gradYear: 2024,
    showCollege: true,
    aboutWeekend:
      "Badminton on Saturday, then a new bakery with my flatmate. On Sunday I video call home and watch my mother cook.",
    aboutSurprise: "I play recordings of sea waves while I work. I am from Vizag, and the lakes here make no sound at all.",
    aboutLookingFor:
      "Someone cheerful and close to his family, who will not laugh when I cry at railway stations. Long-term.",
    candidateId: "4231907",
    question: { cardId: "miss-from-home" },
    script: {
      whenAnswerIsConsidered: "introduce",
      openingLine: "Hi, I am Divya. I asked about home, and yours was the answer I read twice.",
      goesSilent: false,
    },
  },
  {
    key: "ipsita",
    firstName: "Ipsita",
    gender: "woman",
    seeking: "men",
    birthYear: 1998,
    homeState: "West Bengal",
    languages: ["English", "Bengali", "Hindi"],
    intent: "marriage_soon",
    roleTitle: "Senior test engineer",
    employer: "an insurance software company",
    college: "Jalpaiguri Government Engineering College",
    degree: "B.Tech, Information Technology",
    gradYear: 2020,
    showCollege: true,
    aboutWeekend:
      "A long breakfast, the crossword, and a walk in Lalbagh if it is not raining. On Sunday night I call my sister and we talk till one of us sleeps.",
    aboutSurprise: "I grew up near the tea gardens outside Siliguri and can tell a first flush from a second by the smell.",
    aboutLookingFor:
      "Someone grounded, who has people he would drop everything for. I would like to marry a man I can also be quiet with.",
    candidateId: "3868254",
    question: { cardId: "who-you-call" },
    script: {
      whenAnswerIsConsidered: "introduce",
      openingLine: "I am Ipsita. I liked that you told me what had actually gone wrong. Most people skip that part.",
      goesSilent: false,
    },
  },
  {
    key: "ayesha",
    firstName: "Ayesha",
    gender: "woman",
    seeking: "men",
    birthYear: 2000,
    homeState: "Telangana",
    languages: ["English", "Hindi", "Urdu", "Telugu"],
    intent: "long_term",
    roleTitle: "Product support engineer",
    employer: "a cloud software company",
    college: "Muffakham Jah College of Engineering and Technology, Hyderabad",
    degree: "B.E., Computer Science and Engineering",
    gradYear: 2022,
    showCollege: true,
    aboutWeekend:
      "I bake on Saturday and take the results to office on Monday so that I do not eat them all. Sunday is my book club of four people.",
    aboutSurprise: "I have opinions about biryani that have ended two friendships and started one.",
    aboutLookingFor: "Someone who knows his own flaws and can say them without turning it into a joke. Long-term.",
    candidateId: "4075618",
    question: { cardId: "hard-to-live-with" },
    script: { whenAnswerIsConsidered: "pass", openingLine: "", goesSilent: false },
  },
  {
    key: "pooja",
    firstName: "Pooja",
    gender: "woman",
    seeking: "men",
    birthYear: 2001,
    homeState: "Madhya Pradesh",
    languages: ["English", "Hindi"],
    intent: "open",
    roleTitle: "Software engineer",
    employer: "a banking software company",
    college: "Shri Govindram Seksaria Institute of Technology and Science, Indore",
    degree: "B.E., Information Technology",
    gradYear: 2023,
    showCollege: false,
    aboutWeekend:
      "Saturday night is street food, if I can find any that reminds me of Sarafa in Indore. Sunday I do my accounts and then nothing at all.",
    aboutSurprise:
      "I have noted every rupee I have spent since my first job. My friends think it is sad. I think it is calming.",
    aboutLookingFor: "Someone sensible about money and silly about everything else. Seeing where it goes.",
    candidateId: "4159426",
    question: { cardId: "money-home" },
    script: { whenAnswerIsConsidered: "pass", openingLine: "", goesSilent: false },
  },
  {
    key: "simran",
    firstName: "Simran",
    gender: "woman",
    seeking: "men",
    birthYear: 2003,
    homeState: "Punjab",
    languages: ["English", "Hindi", "Punjabi"],
    intent: "open",
    roleTitle: "Graduate engineer trainee",
    employer: "a semiconductor design company",
    college: "DAV Institute of Engineering and Technology, Jalandhar",
    degree: "B.Tech, Electronics and Communication Engineering",
    gradYear: 2025,
    showCollege: true,
    aboutWeekend:
      "Still exploring. Last weekend was Cubbon Park and a dosa place a colleague swore by. She was right about the dosa.",
    aboutSurprise: "I changed my mind about leaving Punjab three times before I got on the train. I am glad I got on.",
    aboutLookingFor:
      "Someone thoughtful, who has changed his mind about something and can tell me why. No rush on anything.",
    candidateId: "4298370",
    question: { cardId: "changed-mind" },
    script: { whenAnswerIsConsidered: "pass", openingLine: "", goesSilent: false },
  },
];
