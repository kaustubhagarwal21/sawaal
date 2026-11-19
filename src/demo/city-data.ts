import type { HOME_STATES, LANGUAGES } from "@/config/options";

/**
 * The raw material for the invented demo city.
 *
 * These are plain lists and nothing else. `generate-city.ts` draws from them
 * with a seeded random number generator, so the same seed always gives the
 * same people.
 *
 * The lists are written to resemble the people this product is for: engineers
 * a few years into work in Bengaluru, most of whom moved there from another
 * state, studied at an ordinary state or private college and work at an IT
 * services firm. A demo that looked like a brochure would teach a reviewer
 * nothing about how the product behaves with real members.
 *
 * Everything here is fiction. Colleges and large employers are real names
 * because invented ones would read as fake at a glance; no person is real.
 */

export type HomeState = (typeof HOME_STATES)[number];
export type Language = (typeof LANGUAGES)[number];

// ---------------------------------------------------------------------------
// Home states and the languages that go with them
// ---------------------------------------------------------------------------

export type StateProfile = {
  state: HomeState;
  /**
   * How many of every hundred members come from this state. The weights add
   * up to 100, and Karnataka has 34 of them: about two in three people in
   * the city's technology offices grew up somewhere else.
   */
  weight: number;
  /** Languages everyone invented from this state speaks. English is always among them. */
  core: readonly Language[];
  /** Languages some of them speak, each with the share who do. */
  sometimes: readonly (readonly [Language, number])[];
};

export const STATE_PROFILES: readonly StateProfile[] = [
  {
    state: "Karnataka",
    weight: 34,
    core: ["English", "Kannada"],
    sometimes: [
      ["Hindi", 0.7],
      ["Telugu", 0.12],
      ["Tamil", 0.12],
      ["Konkani", 0.06],
    ],
  },
  {
    state: "Tamil Nadu",
    weight: 8,
    core: ["English", "Tamil"],
    sometimes: [
      ["Hindi", 0.35],
      ["Telugu", 0.08],
    ],
  },
  { state: "Andhra Pradesh", weight: 8, core: ["English", "Telugu"], sometimes: [["Hindi", 0.6]] },
  {
    state: "Kerala",
    weight: 7,
    core: ["English", "Malayalam"],
    sometimes: [
      ["Hindi", 0.55],
      ["Tamil", 0.12],
    ],
  },
  { state: "Uttar Pradesh", weight: 7, core: ["English", "Hindi"], sometimes: [] },
  { state: "Telangana", weight: 6, core: ["English", "Telugu"], sometimes: [["Hindi", 0.85]] },
  { state: "Maharashtra", weight: 5, core: ["English", "Marathi", "Hindi"], sometimes: [] },
  { state: "Bihar", weight: 4, core: ["English", "Hindi"], sometimes: [] },
  { state: "West Bengal", weight: 4, core: ["English", "Bengali"], sometimes: [["Hindi", 0.8]] },
  { state: "Odisha", weight: 4, core: ["English", "Odia"], sometimes: [["Hindi", 0.85]] },
  { state: "Madhya Pradesh", weight: 2, core: ["English", "Hindi"], sometimes: [] },
  { state: "Rajasthan", weight: 2, core: ["English", "Hindi"], sometimes: [] },
  { state: "Delhi", weight: 2, core: ["English", "Hindi"], sometimes: [["Punjabi", 0.2]] },
  { state: "Jharkhand", weight: 2, core: ["English", "Hindi"], sometimes: [["Bengali", 0.12]] },
  {
    state: "Assam",
    weight: 2,
    core: ["English", "Assamese"],
    sometimes: [
      ["Hindi", 0.85],
      ["Bengali", 0.15],
    ],
  },
  { state: "Gujarat", weight: 1, core: ["English", "Gujarati", "Hindi"], sometimes: [] },
  { state: "Punjab", weight: 1, core: ["English", "Punjabi", "Hindi"], sometimes: [] },
  { state: "Haryana", weight: 1, core: ["English", "Hindi"], sometimes: [["Punjabi", 0.15]] },
];

// ---------------------------------------------------------------------------
// First names
// ---------------------------------------------------------------------------

export type NameEntry = {
  name: string;
  /** The home states where this name is common. A member is given a name only from their own state's names. */
  states: readonly HomeState[];
  /** A language that usually comes with this name, on top of the state's own. */
  alsoSpeaks?: Language;
};

/** Gives every name in a list the same home states. Keeps the lists below readable. */
function named(names: readonly string[], states: readonly HomeState[], alsoSpeaks?: Language): NameEntry[] {
  return names.map((name) => ({ name, states, alsoSpeaks }));
}

const TELUGU_STATES = ["Andhra Pradesh", "Telangana"] as const;
const SOUTH = ["Karnataka", "Tamil Nadu", "Kerala", ...TELUGU_STATES] as const;
const NORTH = [
  "Uttar Pradesh",
  "Bihar",
  "Madhya Pradesh",
  "Rajasthan",
  "Delhi",
  "Haryana",
  "Jharkhand",
  "Punjab",
] as const;
const EAST = ["West Bengal", "Odisha", "Assam"] as const;
const WEST = ["Maharashtra", "Gujarat"] as const;
/** Where the Urdu-speaking names below are placed. */
const URDU_STATES = [
  "Uttar Pradesh",
  "Bihar",
  "Delhi",
  "Madhya Pradesh",
  "Telangana",
  "Karnataka",
  "Maharashtra",
] as const;
const PUNJABI_STATES = ["Punjab", "Delhi", "Haryana"] as const;

/**
 * Spellings follow the region: "Shwetha" in Karnataka, "Swetha" in Tamil Nadu.
 * The names of the five personas a reviewer can sign in as (Ananya, Meera,
 * Rohit, Imran, Vikram) are left out, so that nobody meets a second Ananya.
 * The generator can be told to avoid further names.
 */
export const WOMEN_NAMES: readonly NameEntry[] = [
  // Heard almost everywhere
  ...named(["Priya", "Divya", "Sneha", "Pooja"], [...SOUTH, ...NORTH, "Maharashtra"]),
  ...named(["Priyanka", "Ankita", "Shreya"], [...NORTH, ...EAST, "Maharashtra", "Karnataka"]),
  ...named(["Neha", "Aditi", "Nidhi", "Sakshi"], [...NORTH, ...WEST]),
  // Karnataka
  ...named(
    ["Sahana", "Spoorthi", "Chaitra", "Shwetha", "Bhavana", "Sinchana", "Kavya", "Meghana", "Sushmitha", "Akshatha"],
    ["Karnataka"],
  ),
  ...named(["Anusha", "Manasa", "Tejaswini", "Lavanya", "Swathi"], ["Karnataka", ...TELUGU_STATES]),
  ...named(["Ramya", "Aishwarya"], ["Karnataka", "Tamil Nadu", ...TELUGU_STATES]),
  // Tamil Nadu
  ...named(["Keerthana", "Nivetha", "Abirami", "Dharani", "Janani", "Nandhini", "Swetha"], ["Tamil Nadu"]),
  // Kerala
  ...named(["Athira", "Aswathy", "Sreelakshmi", "Gopika", "Parvathy", "Merin", "Fathima"], ["Kerala"]),
  // Andhra Pradesh and Telangana
  ...named(["Sravani", "Mounika", "Bhavya", "Sindhu", "Harika", "Pravallika"], TELUGU_STATES),
  // Maharashtra
  ...named(["Rutuja", "Sayali", "Snehal", "Mrunal", "Ketaki", "Prajakta"], ["Maharashtra"]),
  // Gujarat
  ...named(["Krupa", "Hetal", "Riddhi", "Dhruvi"], ["Gujarat"]),
  // The Hindi-speaking north
  ...named(["Shivani", "Akanksha", "Kritika", "Swati", "Garima", "Megha", "Pragya", "Surbhi", "Tanya"], NORTH),
  ...named(["Ayesha", "Sana", "Zoya"], URDU_STATES, "Urdu"),
  ...named(["Simran", "Jasleen", "Navneet", "Gurleen"], PUNJABI_STATES, "Punjabi"),
  // West Bengal, Odisha, Assam
  ...named(["Debolina", "Sayani", "Ishita", "Madhurima", "Sohini"], ["West Bengal"]),
  ...named(["Smruti", "Sasmita", "Subhashree", "Ipsita"], ["Odisha"]),
  ...named(["Pallabi", "Barsha", "Dikshita"], ["Assam"]),
];

export const MEN_NAMES: readonly NameEntry[] = [
  // Heard almost everywhere
  ...named(
    ["Rahul", "Abhishek", "Akash", "Nikhil", "Varun"],
    ["Karnataka", "Kerala", ...TELUGU_STATES, ...NORTH, "Maharashtra"],
  ),
  ...named(["Amit", "Saurabh", "Kunal", "Aditya", "Yash"], [...NORTH, ...WEST]),
  // Karnataka
  ...named(
    ["Chethan", "Darshan", "Prajwal", "Vinay", "Shreyas", "Rakshith", "Sharath", "Suhas", "Puneeth", "Raghavendra"],
    ["Karnataka"],
  ),
  ...named(["Karthik", "Naveen", "Bharath", "Kiran"], ["Karnataka", "Tamil Nadu", ...TELUGU_STATES]),
  ...named(["Pavan", "Sandeep"], ["Karnataka", ...TELUGU_STATES]),
  // Tamil Nadu
  ...named(["Vignesh", "Praveen", "Dinesh", "Ashwin", "Balaji", "Aravind"], ["Tamil Nadu"]),
  // Kerala
  ...named(["Arjun", "Vishnu", "Akhil", "Nithin", "Sreejith", "Basil", "Fahad"], ["Kerala"]),
  // Andhra Pradesh and Telangana
  ...named(["Venkatesh", "Srikanth", "Harsha", "Raviteja", "Vamsi", "Charan"], TELUGU_STATES),
  // Maharashtra
  ...named(["Omkar", "Sagar", "Akshay", "Aniket", "Prathamesh", "Swapnil"], ["Maharashtra"]),
  // Gujarat
  ...named(["Jay", "Parth", "Dhruv", "Chirag"], ["Gujarat"]),
  // The Hindi-speaking north
  ...named(
    ["Ankit", "Shubham", "Vivek", "Aman", "Ayush", "Gaurav", "Manish", "Himanshu", "Mohit", "Shivam"],
    NORTH,
  ),
  ...named(["Faizan", "Aamir", "Danish", "Irfan"], URDU_STATES, "Urdu"),
  ...named(["Gurpreet", "Jaspreet", "Amandeep", "Navdeep"], PUNJABI_STATES, "Punjabi"),
  // West Bengal, Odisha, Assam
  ...named(["Sourav", "Abhijit", "Bikash"], EAST),
  ...named(["Arnab", "Sayan", "Subhajit", "Anirban", "Souvik"], ["West Bengal"]),
  ...named(["Biswajit", "Debasish", "Satyajit", "Sambit"], ["Odisha"]),
  ...named(["Pranjal", "Rupam", "Dhruba"], ["Assam"]),
];

// ---------------------------------------------------------------------------
// Colleges
// ---------------------------------------------------------------------------

export type College = {
  name: string;
  state: HomeState;
  /** What the college calls its four-year engineering degree. Older state universities say B.E., most others B.Tech. */
  award: "B.E." | "B.Tech";
  /**
   * True for colleges that take students from all over the country. Someone
   * who left their home state to study went to one of these: a student from
   * Odisha does not usually end up at a government college in Gujarat.
   */
  national?: true;
};

/**
 * Mostly the state and private colleges that fill the technology offices,
 * with only a handful of well-known names: the people this product is for
 * did not, on the whole, go to the most famous institutes.
 */
export const COLLEGES: readonly College[] = [
  { name: "BMS College of Engineering", state: "Karnataka", award: "B.E.", national: true },
  { name: "RV College of Engineering", state: "Karnataka", award: "B.E.", national: true },
  { name: "Ramaiah Institute of Technology", state: "Karnataka", award: "B.E.", national: true },
  { name: "Dayananda Sagar College of Engineering", state: "Karnataka", award: "B.E.", national: true },
  { name: "Bangalore Institute of Technology", state: "Karnataka", award: "B.E.", national: true },
  { name: "PES University", state: "Karnataka", award: "B.Tech", national: true },
  { name: "Sir M Visvesvaraya Institute of Technology", state: "Karnataka", award: "B.E." },
  { name: "CMR Institute of Technology", state: "Karnataka", award: "B.E.", national: true },
  { name: "New Horizon College of Engineering", state: "Karnataka", award: "B.E.", national: true },
  { name: "The National Institute of Engineering, Mysuru", state: "Karnataka", award: "B.E." },
  { name: "JSS Science and Technology University, Mysuru", state: "Karnataka", award: "B.E." },
  { name: "Siddaganga Institute of Technology, Tumakuru", state: "Karnataka", award: "B.E." },
  { name: "SDM College of Engineering and Technology, Dharwad", state: "Karnataka", award: "B.E." },
  { name: "KLE Technological University, Hubballi", state: "Karnataka", award: "B.E." },
  { name: "NMAM Institute of Technology, Nitte", state: "Karnataka", award: "B.E." },
  { name: "Manipal Institute of Technology", state: "Karnataka", award: "B.Tech", national: true },
  {
    name: "National Institute of Technology Karnataka, Surathkal",
    state: "Karnataka",
    award: "B.Tech",
    national: true,
  },

  { name: "SRM Institute of Science and Technology", state: "Tamil Nadu", award: "B.Tech", national: true },
  { name: "Vellore Institute of Technology", state: "Tamil Nadu", award: "B.Tech", national: true },
  { name: "PSG College of Technology", state: "Tamil Nadu", award: "B.E." },
  { name: "Kumaraguru College of Technology", state: "Tamil Nadu", award: "B.E." },
  { name: "Sathyabama Institute of Science and Technology", state: "Tamil Nadu", award: "B.E.", national: true },
  { name: "Thiagarajar College of Engineering", state: "Tamil Nadu", award: "B.E." },
  { name: "Sri Krishna College of Engineering and Technology", state: "Tamil Nadu", award: "B.E." },
  { name: "College of Engineering, Guindy", state: "Tamil Nadu", award: "B.E." },

  { name: "KL University, Vijayawada", state: "Andhra Pradesh", award: "B.Tech", national: true },
  { name: "GITAM, Visakhapatnam", state: "Andhra Pradesh", award: "B.Tech", national: true },
  { name: "RVR and JC College of Engineering, Guntur", state: "Andhra Pradesh", award: "B.Tech" },
  { name: "GMR Institute of Technology, Rajam", state: "Andhra Pradesh", award: "B.Tech" },
  { name: "University College of Engineering, JNTU Kakinada", state: "Andhra Pradesh", award: "B.Tech" },

  { name: "Chaitanya Bharathi Institute of Technology", state: "Telangana", award: "B.E." },
  { name: "Vasavi College of Engineering", state: "Telangana", award: "B.E." },
  { name: "CVR College of Engineering", state: "Telangana", award: "B.Tech" },
  { name: "Gokaraju Rangaraju Institute of Engineering and Technology", state: "Telangana", award: "B.Tech" },
  { name: "VNR Vignana Jyothi Institute of Engineering and Technology", state: "Telangana", award: "B.Tech" },

  { name: "College of Engineering Trivandrum", state: "Kerala", award: "B.Tech" },
  { name: "Rajagiri School of Engineering and Technology", state: "Kerala", award: "B.Tech" },
  { name: "TKM College of Engineering, Kollam", state: "Kerala", award: "B.Tech" },
  { name: "Government Engineering College, Thrissur", state: "Kerala", award: "B.Tech" },
  { name: "Mar Athanasius College of Engineering", state: "Kerala", award: "B.Tech" },

  { name: "Pune Institute of Computer Technology", state: "Maharashtra", award: "B.E." },
  { name: "Vishwakarma Institute of Technology, Pune", state: "Maharashtra", award: "B.Tech" },
  { name: "MIT World Peace University", state: "Maharashtra", award: "B.Tech", national: true },
  { name: "Walchand College of Engineering, Sangli", state: "Maharashtra", award: "B.Tech" },
  { name: "Yeshwantrao Chavan College of Engineering, Nagpur", state: "Maharashtra", award: "B.Tech" },

  { name: "KIET Group of Institutions, Ghaziabad", state: "Uttar Pradesh", award: "B.Tech" },
  { name: "JSS Academy of Technical Education, Noida", state: "Uttar Pradesh", award: "B.Tech" },
  { name: "Ajay Kumar Garg Engineering College", state: "Uttar Pradesh", award: "B.Tech" },
  { name: "GL Bajaj Institute of Technology and Management", state: "Uttar Pradesh", award: "B.Tech" },
  { name: "Madan Mohan Malaviya University of Technology, Gorakhpur", state: "Uttar Pradesh", award: "B.Tech" },
  { name: "Institute of Engineering and Technology, Lucknow", state: "Uttar Pradesh", award: "B.Tech" },

  { name: "Heritage Institute of Technology", state: "West Bengal", award: "B.Tech" },
  { name: "Institute of Engineering and Management, Kolkata", state: "West Bengal", award: "B.Tech" },
  { name: "Haldia Institute of Technology", state: "West Bengal", award: "B.Tech" },
  { name: "Jadavpur University", state: "West Bengal", award: "B.E." },

  { name: "Kalinga Institute of Industrial Technology", state: "Odisha", award: "B.Tech", national: true },
  { name: "Silicon Institute of Technology, Bhubaneswar", state: "Odisha", award: "B.Tech" },
  { name: "Veer Surendra Sai University of Technology, Burla", state: "Odisha", award: "B.Tech" },

  { name: "Muzaffarpur Institute of Technology", state: "Bihar", award: "B.Tech" },
  { name: "Bhagalpur College of Engineering", state: "Bihar", award: "B.Tech" },

  { name: "BIT Sindri", state: "Jharkhand", award: "B.Tech" },
  { name: "Birla Institute of Technology, Mesra", state: "Jharkhand", award: "B.Tech", national: true },

  {
    name: "Shri Govindram Seksaria Institute of Technology and Science, Indore",
    state: "Madhya Pradesh",
    award: "B.Tech",
  },
  { name: "Lakshmi Narain College of Technology, Bhopal", state: "Madhya Pradesh", award: "B.Tech" },
  { name: "Jabalpur Engineering College", state: "Madhya Pradesh", award: "B.Tech" },

  { name: "Jaipur Engineering College and Research Centre", state: "Rajasthan", award: "B.Tech" },
  { name: "Poornima College of Engineering, Jaipur", state: "Rajasthan", award: "B.Tech" },

  { name: "Maharaja Agrasen Institute of Technology", state: "Delhi", award: "B.Tech" },
  { name: "Maharaja Surajmal Institute of Technology", state: "Delhi", award: "B.Tech" },

  { name: "LD College of Engineering, Ahmedabad", state: "Gujarat", award: "B.E." },
  { name: "Dharmsinh Desai University, Nadiad", state: "Gujarat", award: "B.Tech" },

  { name: "Chandigarh University", state: "Punjab", award: "B.E.", national: true },
  { name: "Guru Nanak Dev Engineering College, Ludhiana", state: "Punjab", award: "B.Tech" },

  { name: "JC Bose University of Science and Technology, Faridabad", state: "Haryana", award: "B.Tech" },
  { name: "The NorthCap University, Gurugram", state: "Haryana", award: "B.Tech" },

  { name: "Assam Engineering College", state: "Assam", award: "B.Tech" },
  { name: "Jorhat Engineering College", state: "Assam", award: "B.Tech" },
];

// ---------------------------------------------------------------------------
// Work
// ---------------------------------------------------------------------------

/**
 * Where this group works: mostly the large IT services firms, then the
 * technology centres that foreign companies run in the city, a few product
 * companies, and startups. Startups are described, not named, so that no
 * small real company is attached to an invented person.
 *
 * An employer is never shown to anyone. It exists so that the "never show me
 * to people from my company" exclusion has something to work on in the demo.
 */
export const EMPLOYERS: readonly string[] = [
  // IT services
  "Tata Consultancy Services",
  "Infosys",
  "Wipro",
  "HCLTech",
  "Tech Mahindra",
  "Cognizant",
  "Accenture",
  "Capgemini",
  "LTIMindtree",
  "Mphasis",
  "IBM",
  "Deloitte",
  "DXC Technology",
  "Persistent Systems",
  "Hexaware Technologies",
  "Virtusa",
  "UST",
  "Sonata Software",
  // Technology centres of companies based abroad
  "Bosch Global Software Technologies",
  "Mercedes-Benz Research and Development India",
  "Societe Generale Global Solution Centre",
  "Wells Fargo",
  "Target",
  "Fidelity Investments",
  // Product companies
  "Oracle",
  "SAP Labs India",
  "Cisco",
  "Flipkart",
  // Startups, described only
  "A fintech startup of about 200 people",
  "A logistics startup of about 150 people",
  "A health-tech startup of about 60 people",
  "A business software startup of about 40 people",
];

/** Titles given only in the first two years of work. */
export const ROLES_EARLY: readonly string[] = [
  "Associate software engineer",
  "Graduate engineer trainee",
  "Assistant systems engineer",
  "Programmer analyst trainee",
  "Junior data analyst",
];

/** Titles that fit at any stage. */
export const ROLES_ANY: readonly string[] = [
  "Software engineer",
  "QA engineer",
  "Backend engineer",
  "Frontend engineer",
  "Full-stack engineer",
  "Data analyst",
  "Data engineer",
  "DevOps engineer",
  "Support engineer",
  "Business analyst",
  "Systems engineer",
  "Android developer",
  "Java developer",
  "Test automation engineer",
  "Cloud engineer",
  "Database administrator",
  "Salesforce developer",
  "SAP consultant",
  "Product analyst",
  "Network engineer",
  "Embedded software engineer",
  "Technical writer",
];

/** Titles that take a few years to reach. */
export const ROLES_SENIOR: readonly string[] = [
  "Senior software engineer",
  "Senior QA engineer",
  "Senior data analyst",
  "Technology analyst",
  "Module lead",
];

/** Years of work needed before a senior title, and the last year in which an early title still fits. */
export const SENIOR_ROLE_MIN_YEARS = 4;
export const EARLY_ROLE_MAX_YEARS = 2;

/**
 * Branches of engineering with how common each is. Computing and electronics
 * lead, but a good share of people writing software studied mechanical or
 * civil engineering, and the list keeps them. A member's degree is their
 * college's award followed by a branch: "B.E. in Mechanical Engineering".
 */
export const BRANCHES: readonly (readonly [string, number])[] = [
  ["Computer Science and Engineering", 34],
  ["Electronics and Communication Engineering", 21],
  ["Information Technology", 11],
  ["Mechanical Engineering", 11],
  ["Electrical and Electronics Engineering", 10],
  ["Civil Engineering", 5],
  ["Electronics and Instrumentation Engineering", 3],
  ["Chemical Engineering", 2],
];

// ---------------------------------------------------------------------------
// The three lines every member writes about themselves
// ---------------------------------------------------------------------------
//
// Written to be usable by anyone in the city, whatever their gender or home
// state, and to sound like a person, not a form. A few mention places in
// Bengaluru, the only city that is open. None contains contact details, and
// none touches caste, religion, salary, alcohol or sex.

/** How I spend a weekend. */
export const ABOUT_WEEKEND: readonly string[] = [
  "Saturday is for sleeping in. Sunday is for the long walk around Lalbagh that I keep promising myself.",
  "I cook one proper meal from scratch, usually badly, and eat it while watching old cricket highlights.",
  "A second-hand bookshop on Church Street, then filter coffee, then pretending I will finish the book.",
  "Badminton at seven with people from my old team, then a breakfast that undoes all of it.",
  "I take the first Metro to somewhere I have not been and walk back as far as my legs allow.",
  "Laundry, a call home that runs to an hour, and a film I have already seen twice.",
  "I ride out of the city on my cycle before the traffic wakes up, and I am back in time for lunch.",
  "I spend it fixing things: a leaking tap, a slow laptop, a friend's CV.",
  "I teach my flatmate's nephew maths on Sunday mornings. He is better at it than I was.",
  "Sketching people in cafes when they are not looking. Nobody has caught me yet.",
  "One trek a month if I can manage it. The other weekends I spend recovering from the trek.",
  "I volunteer at a lake clean-up every other Saturday, and then I sleep like a stone.",
  "I go grocery shopping with a list and come home with everything except what was on it.",
  "Cricket on a borrowed ground at six in the morning. I bowl slow and argue fast.",
  "I am learning to swim as an adult. Weekends are for swallowing pool water with dignity.",
  "A long breakfast, the weekend crossword, and a nap that I plan well in advance.",
  "I try one new place to eat every weekend and keep a spreadsheet of how it went.",
  "My phone on silent, a pot of chai, and whichever novel has been waiting the longest.",
  "I practise the guitar until the neighbours' patience runs out, which takes about forty minutes.",
  "Board games with the same four friends. We have never finished one without a dispute, and I usually start it.",
  "I help friends who are moving to the city find a flat. I know every broker in three neighbourhoods.",
  "Running with a group near the lake on Sunday morning. I joined for the breakfast afterwards.",
  "I catch a play or a stand-up show when there is one, and a nap when there is not.",
  "Cleaning the house properly with music on. It is the only time I feel fully in charge.",
  "I photograph old buildings before they turn into glass ones. My phone is always out of space.",
  "Half my weekend goes to an online course. The other half goes to avoiding it.",
  "A drive to somewhere with hills, with a playlist that took me longer to make than the drive.",
  "I bake on Sundays. The leftovers I carry in on Monday are my most reliable contribution at work.",
  "Chess at a small club where a twelve-year-old beats me most weeks.",
  "I call my grandmother, water the plants, and consider the day a success.",
  "I play five-a-side football on a turf at night, then eat dosa at a place that never seems to close.",
  "I tend eleven plants on a small balcony. Nine are alive, which is a personal best.",
  "I write a little. Nothing is published; mostly letters to friends, which I do sometimes post.",
  "Window-shopping for cameras I will not buy, then taking pictures on my phone anyway.",
];

/** Something about me that surprises people. */
export const ABOUT_SURPRISE: readonly string[] = [
  "I know the railway timetable between my home town and this city by heart, delays included.",
  "I played kho-kho for my district in school. I have not run since.",
  "I read the terms and conditions. All of them. I have opinions.",
  "I learnt to cook over video calls with my mother, and now she asks me for recipes.",
  "I have kept a diary every day since the tenth standard, and nobody has read a page of it.",
  "I am scared of dogs and I am working on it, one street at a time.",
  "I cry at advertisements. The one with the old man and the scooter finishes me every time.",
  "I can solve a Rubik's cube in under a minute, and I do nothing else that fast.",
  "I failed my driving test three times and passed on the fourth, with the same examiner.",
  "I sang on local radio when I was nine. The recording exists and it is locked away.",
  "I do my own taxes for fun, and then I do my friends' as well.",
  "I am the quiet one in meetings and the loudest one at weddings.",
  "I have never watched a single episode of the show everyone keeps quoting at me.",
  "I can sew. Buttons, hems, a torn bag: people at work bring me their emergencies.",
  "I was the school quiz captain, and I still cannot remember where I left my keys.",
  "I write with my left hand, bat with my right, and cannot explain either.",
  "I once repaired a ceiling fan with advice from three uncles on a single phone call.",
  "I know basic sign language. I learnt it for a classmate and have kept it up.",
  "I taught myself to code on a shared computer with a timetable taped to its side.",
  "My childhood comic books moved to this city before my furniture did.",
  "I ask auto drivers about their routes, and I now carry a map in my head that nobody else would want.",
  "I am an engineer who cannot assemble flat-pack furniture without screws left over.",
  "I remember birthdays without reminders, including those of people I no longer speak to.",
  "I ran a small tuition class through college, and two of my students are engineers themselves now.",
  "I have a perfect record of falling asleep in cinemas, whatever the film.",
  "I can do cricket commentary in two languages, usually while washing the dishes.",
  "I wanted to be a pilot until the tenth standard, when I found out about the eyesight rule.",
  "I plan holidays in great detail and happily abandon the plan on the first day.",
  "I have donated blood eleven times and I still look away from the needle.",
  "I like ironing clothes. It is the one job where the result is instant and nobody argues with it.",
  "I learnt to ride a bicycle at nineteen, on a hostel road, with an audience.",
  "I still carry the fifty-rupee note I won at a school science fair.",
  "I am better at remembering song lyrics than anything I studied for four years.",
  "I have never slept through a morning alarm, and I resent every single one of them.",
];

/** What I am looking for. */
export const ABOUT_LOOKING_FOR: readonly string[] = [
  "Someone who is kind to waiters and honest with me, in that order.",
  "A person with their own plans for Saturday who sometimes makes room for mine.",
  "Someone I can sit beside in silence on a long train journey without it feeling like work.",
  "Somebody curious. I do not mind about what, as long as they can talk about it for an hour.",
  "A partner, not an audience. I want us to be able to disagree and still share dinner.",
  "Someone who laughs easily and says what they mean. I am bad at guessing.",
  "A person who is close to their family without being run by them.",
  "Someone who will tell me when I am wrong, and tell me gently.",
  "Somebody steady. I have had enough of exciting; I would like dependable and funny.",
  "A person who reads, or cooks, or fixes things: anything they do with their full attention.",
  "Someone who notices small things, like which side of the road I prefer to walk on.",
  "A friend first. If we cannot make each other laugh in a queue, nothing else will help.",
  "Someone ambitious about their own work and relaxed about mine.",
  "A person who keeps their word on small things, like calling back when they said they would.",
  "Someone who will try my cooking, tell me the truth about it, and still come back.",
  "Somebody who likes people. I come with a large, noisy set of friends and cousins.",
  "A person happy to split everything: the bills, the chores and the last piece of cake.",
  "Someone who is settled in themselves, even if nothing else in life is settled yet.",
  "Somebody who would rather take a walk and talk than stare at two phones on one sofa.",
  "A person I can be boring with. Most of life is Tuesday evenings, after all.",
  "Someone who asks questions back. A conversation should not feel like an interview.",
  "A person who has thought, even roughly, about the kind of life they want in five years.",
  "Someone patient. I take time to open up and, I am told, I am worth the wait.",
  "Somebody who is good to their parents and would be good to mine.",
  "A person with a hobby they are slightly embarrassed by. I want to hear all about it.",
  "Someone who can do nothing with me on a Sunday and call it a good day.",
  "Somebody direct. If something is wrong, say it by evening; do not save it for a month.",
  "A person who is serious about the future and not too serious about themselves.",
  "Someone who will learn a few words of my language and laugh when I get theirs wrong.",
  "A person who travels light, in luggage and in grudges.",
  "Someone who respects that my work matters to me, and whose own work matters to them.",
  "Somebody whose idea of a good evening is a home-cooked meal and a long conversation.",
  "A person I would be proud to introduce to my oldest friends, and who would like them too.",
  "Someone looking for what I am looking for: one person, properly known, over time.",
];
