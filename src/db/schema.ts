import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Relative imports on purpose: the migration tool reads this file directly
// and does not understand the "@/..." shortcut used elsewhere.
import {
  ANSWER_TAGS,
  DECISIONS,
  FEE_BASES,
  GENDERS,
  INTENTS,
  INTRODUCTION_STATUSES,
  MEMBER_STATUSES,
  ORDER_STATUSES,
  REPORT_ACTIONS,
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  SEEKING,
  VERIFICATIONS,
} from "../config/options";

/** A moment in time, always stored with its time zone. */
const moment = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => moment("created_at").notNull().defaultNow();

// ======================================================================
// Accounts
// ======================================================================

/**
 * Small key/value table for app-level bookkeeping (for example whether the
 * demo data has been seeded, or how far the demo clock has been moved).
 */
export const appMeta = pgTable("app_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: moment("updated_at").notNull().defaultNow(),
});

/**
 * An account: who can sign in. Deliberately holds nothing about dating.
 * Everything a person shares about themselves lives in separate tables, so
 * sign-in data and profile data can be exported, hidden or deleted separately.
 */
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Always stored trimmed and lower-cased. */
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  role: text("role", { enum: ["member", "founder"] }).notNull().default("member"),
  /** True for seeded demo personas. The interface labels these clearly. */
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

/**
 * A signed-in browser. The browser holds a random token in a cookie; the
 * database stores only the SHA-256 hash of that token as the row id, so a
 * leaked database cannot be used to impersonate anyone.
 */
export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  expiresAt: moment("expires_at").notNull(),
});

// ======================================================================
// Members
// ======================================================================

/**
 * A member's profile. One row per account that has started joining.
 *
 * Note what is absent: there is no column for a test score, a salary, a
 * caste or a religion. They cannot leak or be filtered on because they are
 * never stored. A test in the suite checks that no such column appears.
 */
export const members = pgTable(
  "members",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Short code shown to support staff and used as a watermark. Not secret. */
    memberCode: text("member_code").notNull().unique(),

    gender: text("gender", { enum: GENDERS }).notNull(),
    seeking: text("seeking", { enum: SEEKING }).notNull(),
    /** Only the year is stored: enough to check adulthood and show an age, and less to lose. */
    birthYear: integer("birth_year").notNull(),
    city: text("city").notNull(),
    homeState: text("home_state").notNull(),
    languages: text("languages").array().notNull().default(sql`'{}'::text[]`),
    intent: text("intent", { enum: INTENTS }).notNull(),

    /** What they do, in their own words ("Backend engineer"). Never the employer's name. */
    roleTitle: text("role_title"),
    degree: text("degree"),
    college: text("college"),
    gradYear: integer("grad_year"),
    /** College is shown on the profile only if the member chooses. */
    showCollege: boolean("show_college").notNull().default(false),
    /** Never displayed to anyone. Kept only so that colleagues can be excluded. */
    employer: text("employer"),

    /** Three short lines in the member's own words. */
    aboutWeekend: text("about_weekend").notNull().default(""),
    aboutSurprise: text("about_surprise").notNull().default(""),
    aboutLookingFor: text("about_looking_for").notNull().default(""),

    verification: text("verification", { enum: VERIFICATIONS }).notNull().default("none"),
    verifiedAt: moment("verified_at"),
    /** When the member signed the statement that they are not married or engaged. */
    singleDeclaredAt: moment("single_declared_at"),

    /** Roles follow the city's numbers (see src/lib/roles.ts), not gender. */
    canAsk: boolean("can_ask").notNull().default(false),
    canAnswer: boolean("can_answer").notNull().default(false),
    /** Answerers are admitted only while the city has reading capacity. Null means waiting for a place. */
    admittedAt: moment("admitted_at"),

    status: text("status", { enum: MEMBER_STATUSES }).notNull().default("onboarding"),
    /** Set when an introduction was left to lapse; no new answers until then. */
    lockedOutUntil: moment("locked_out_until"),
    /** Set automatically by certain reports until a person has reviewed them. */
    hiddenPendingReview: boolean("hidden_pending_review").notNull().default(false),
    /**
     * The last time this member stopped being shown to anyone: paused, hidden
     * while a report is reviewed, or suspended. An introduction she made that
     * he could not answer for part of its time costs him no lockout.
     */
    lastOutOfViewAt: moment("last_out_of_view_at"),

    /**
     * When his free first introduction and his latest yearly waiver were used.
     * His introductions normally show both. These are written only when those
     * introductions are gone: the other person deleted their account, taking
     * the introduction with it, or he joined again after deleting his own.
     */
    firstFreeUsedAt: moment("first_free_used_at"),
    waiverUsedAt: moment("waiver_used_at"),

    /** "Never show me to, or show me, people from my..." */
    hideFromCollege: boolean("hide_from_college").notNull().default(false),
    hideFromEmployer: boolean("hide_from_employer").notNull().default(false),
    hideFromHomeState: boolean("hide_from_home_state").notNull().default(false),

    createdAt: createdAt(),
  },
  (table) => [index("members_city_status_idx").on(table.city, table.status)],
);

/**
 * A member's picture. Stored apart from the profile and served only through
 * a route that applies the same visibility rule as the profile itself.
 */
export const memberPhotos = pgTable("member_photos", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull(),
  /** SVG markup for illustrated avatars, or base64 for an uploaded image. */
  data: text("data").notNull(),
  updatedAt: moment("updated_at").notNull().defaultNow(),
});

/**
 * People a member never wants to meet here (an ex, a relative, a manager).
 * Only a salted hash of each email is kept, so the list reveals nothing if
 * read, yet can still be matched against members' emails.
 */
export const avoidList = pgTable(
  "avoid_list",
  {
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emailHash: text("email_hash").notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.emailHash] })],
);

// ======================================================================
// Verification and consent
// ======================================================================

/**
 * SIMULATED. Stands in for eLitmus's candidate records, which this prototype
 * has no access to. Only the fields a member could choose to import exist
 * here; there is no score column.
 */
export const elitmusDirectory = pgTable("elitmus_directory", {
  candidateId: text("candidate_id").primaryKey(),
  email: text("email").notNull(),
  fullName: text("full_name").notNull(),
  college: text("college").notNull(),
  degree: text("degree").notNull(),
  gradYear: integer("grad_year").notNull(),
  /** One record can verify one account. */
  claimedBy: uuid("claimed_by")
    .unique()
    .references(() => users.id, { onDelete: "set null" }),
});

/**
 * Every yes or no a member has given, one row each, never edited. The latest
 * row for an item is the member's current choice; the history is the proof.
 */
export const consents = pgTable(
  "consents",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** For example "import:degree" or "email:product_news". */
    item: text("item").notNull(),
    granted: boolean("granted").notNull(),
    /** Which wording of the notice the member saw. */
    noticeVersion: text("notice_version").notNull(),
    at: moment("at").notNull().defaultNow(),
  },
  (table) => [index("consents_user_idx").on(table.userId, table.item)],
);

// ======================================================================
// Questions and answers
// ======================================================================

export const questions = pgTable(
  "questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    askerId: uuid("asker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    city: text("city").notNull(),
    /** Set when the question came from the library; null for one in her own words. */
    cardId: text("card_id"),
    text: text("text").notNull(),

    // Who may answer. Caste, religion and salary can never be filters: there are no such columns.
    minAge: integer("min_age").notNull(),
    maxAge: integer("max_age").notNull(),
    /** Allowed intents. Empty means any. */
    intents: text("intents").array().notNull().default(sql`'{}'::text[]`),
    requireSharedLanguage: boolean("require_shared_language").notNull().default(false),
    requireSameHomeState: boolean("require_same_home_state").notNull().default(false),
    /** Whether the stub shown to answerers mentions her languages. */
    showLanguagesInStub: boolean("show_languages_in_stub").notNull().default(false),

    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    openedAt: moment("opened_at").notNull().defaultNow(),
    closedAt: moment("closed_at"),
  },
  (table) => [
    index("questions_asker_idx").on(table.askerId, table.status),
    index("questions_city_idx").on(table.city, table.status, table.openedAt),
  ],
);

/** The fair draw: who is offered a question during its first hours. */
export const questionOffers = pgTable(
  "question_offers",
  {
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.questionId, table.memberId] })],
);

export const answers = pgTable(
  "answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    answererId: uuid("answerer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    /** True if any of it was pasted in. Shown to the asker as a small note. */
    pasted: boolean("pasted").notNull().default(false),
    createdAt: createdAt(),

    /** When she first decided anything about it. He is shown only "read". */
    readAt: moment("read_at"),
    decision: text("decision", { enum: DECISIONS }),
    decidedAt: moment("decided_at"),
    tags: text("tags", { enum: ANSWER_TAGS }).array().notNull().default(sql`'{}'::text[]`),

    /** One follow-up she may ask on a kept answer, and his reply. */
    followupText: text("followup_text"),
    followupAskedAt: moment("followup_asked_at"),
    followupReply: text("followup_reply"),
    followupRepliedAt: moment("followup_replied_at"),

    /**
     * Set when the answer left her hands: an undecided answer timed out and
     * the writer got his slot back, or the writer took it back ("Stop showing
     * my profile to this person") and his slot stays used. Which of the two is
     * told by one test, `howAnswerReturned` in src/lib/answer-return.ts.
     */
    slotReturnedAt: moment("slot_returned_at"),
  },
  (table) => [
    uniqueIndex("answers_one_per_question_idx").on(table.questionId, table.answererId),
    index("answers_answerer_idx").on(table.answererId, table.createdAt),
  ],
);

// ======================================================================
// Introductions and conversation
// ======================================================================

export const introductions = pgTable(
  "introductions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The answer that earned it. One answer can lead to one introduction. */
    answerId: uuid("answer_id")
      .notNull()
      .unique()
      .references(() => answers.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    askerId: uuid("asker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    answererId: uuid("answerer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    openingLine: text("opening_line").notNull(),

    status: text("status", { enum: INTRODUCTION_STATUSES }).notNull().default("offered"),
    createdAt: createdAt(),
    /** When he said yes or stepped back. */
    respondedAt: moment("responded_at"),
    /** Why this introduction cost him nothing, or that he paid. Set at his yes. */
    feeBasis: text("fee_basis", { enum: FEE_BASES }),
    endedAt: moment("ended_at"),
    endedBy: uuid("ended_by").references(() => users.id, { onDelete: "set null" }),
    endReason: text("end_reason"),

    /** Each side can say "we met". The number of first meetings is the measure that matters most. */
    metAskerAt: moment("met_asker_at"),
    metAnswererAt: moment("met_answerer_at"),
  },
  (table) => [
    index("introductions_asker_idx").on(table.askerId, table.status),
    index("introductions_answerer_idx").on(table.answererId, table.status),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    introductionId: uuid("introduction_id")
      .notNull()
      .references(() => introductions.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("messages_introduction_idx").on(table.introductionId, table.id)],
);

/** Each time someone opens a profile they are allowed to see. Feeds the "Seen by" list. */
export const profileViews = pgTable(
  "profile_views",
  {
    id: serial("id").primaryKey(),
    viewerId: uuid("viewer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    at: moment("at").notNull().defaultNow(),
  },
  (table) => [index("profile_views_subject_idx").on(table.subjectId, table.viewerId)],
);

// ======================================================================
// Safety
// ======================================================================

export const blocks = pgTable(
  "blocks",
  {
    blockerId: uuid("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: uuid("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    at: moment("at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.blockerId, table.blockedId] })],
);

/**
 * A complaint. It outlives the accounts involved: if the reported member
 * deletes their account the link is cleared but `subjectRef` (a salted hash)
 * remains, so deleting an account is not a way to escape review.
 */
export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: uuid("reporter_id").references(() => users.id, { onDelete: "set null" }),
    subjectId: uuid("subject_id").references(() => users.id, { onDelete: "set null" }),
    subjectRef: text("subject_ref").notNull(),
    introductionId: uuid("introduction_id").references(() => introductions.id, { onDelete: "set null" }),
    category: text("category", { enum: REPORT_CATEGORIES }).notNull(),
    details: text("details").notNull().default(""),
    status: text("status", { enum: REPORT_STATUSES }).notNull().default("open"),
    action: text("action", { enum: REPORT_ACTIONS }),
    createdAt: createdAt(),
    acknowledgedAt: moment("acknowledged_at"),
    resolvedAt: moment("resolved_at"),
  },
  (table) => [index("reports_status_idx").on(table.status, table.createdAt)],
);

/**
 * What outlives a deleted account that was verified with an eLitmus record,
 * keyed by that record's candidate id. If the same person joins again with
 * the same record, the new account takes it over: deleting an account must
 * not lift a suspension, undo a block, or give back a free first introduction,
 * a used waiver or a lockout.
 *
 * It holds no name, no email and nothing from the profile. The privacy page
 * says that it is kept, and why.
 */
export const tombstones = pgTable("tombstones", {
  candidateId: text("candidate_id").primaryKey(),
  /** The reference that reports about the deleted account carry, so they can follow the person to a new account. */
  subjectRef: text("subject_ref").notNull(),
  /** Set when the account was suspended, before or after it was deleted. Joining again is then refused. */
  suspendedAt: moment("suspended_at"),
  firstFreeUsedAt: moment("first_free_used_at"),
  waiverUsedAt: moment("waiver_used_at"),
  lockedOutUntil: moment("locked_out_until"),
  deletedAt: moment("deleted_at").notNull(),
});

/**
 * The blocks a deleted account had, in either direction, kept beside its
 * tombstone. The other person is held by their account while they have one,
 * and by their own candidate id when it is known, so that a block between two
 * people who both leave and both come back is not lost.
 */
export const tombstoneBlocks = pgTable(
  "tombstone_blocks",
  {
    id: serial("id").primaryKey(),
    /** The deleted member's candidate id. */
    candidateId: text("candidate_id").notNull(),
    otherUserId: uuid("other_user_id").references(() => users.id, { onDelete: "set null" }),
    otherCandidateId: text("other_candidate_id"),
    /** True when the deleted member made the block; false when the other person did. */
    madeByDeleted: boolean("made_by_deleted").notNull(),
    at: moment("at").notNull(),
  },
  (table) => [
    index("tombstone_blocks_candidate_idx").on(table.candidateId),
    index("tombstone_blocks_other_candidate_idx").on(table.otherCandidateId),
  ],
);

// ======================================================================
// Money (simulated: no payment gateway is connected, and the interface says so)
// ======================================================================

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Kept when an account is deleted, with the link cleared: accounts must survive. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    introductionId: uuid("introduction_id").references(() => introductions.id, { onDelete: "set null" }),
    amountInr: integer("amount_inr").notNull(),
    status: text("status", { enum: ORDER_STATUSES }).notNull().default("paid"),
    /** Always "test" in this prototype. */
    method: text("method").notNull().default("test"),
    createdAt: createdAt(),
    refundedAt: moment("refunded_at"),
    refundReason: text("refund_reason"),
  },
  (table) => [index("orders_user_idx").on(table.userId, table.createdAt)],
);

// ======================================================================
// Bookkeeping
// ======================================================================

/**
 * Things that happened, each with its moment. No published figure is counted
 * from them, and they are never shown to other members.
 *
 * Some kinds of line are read back and decide what the service does, so to
 * stop writing one, or to delete old ones, changes the service. Every reader
 * is listed here (src/content/content.test.ts checks the list against the
 * code):
 *   - src/server/apart.ts reads privacy_choices_set, avoid_list_cleared,
 *     profile_updated and joined, to judge a question by the choices each
 *     person had when it reached them;
 *   - src/app/(site)/join/progress.ts reads privacy_choices_set, to know
 *     whether a member has sent the privacy step of joining;
 *   - src/server/safety.ts reads report_filed, to know whether a report hid
 *     its subject at once: only a report that did keeps a profile hidden
 *     while it waits for review, and only such a report uses up its
 *     reporter's one immediate hide of that person;
 *   - src/server/lapses.ts reads paused and report_filed, to know whether an
 *     asker went out of view during an answerer's time to respond to her
 *     introduction: if she did, letting it lapse does not lock him out.
 */
export const events = pgTable(
  "events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    at: moment("at").notNull().defaultNow(),
    meta: jsonb("meta"),
  },
  (table) => [index("events_type_idx").on(table.type, table.at)],
);

/**
 * Messages the product would send by email. Nothing is actually sent in this
 * prototype: each one is written here and shown to its recipient in the app.
 */
export const outbox = pgTable(
  "outbox",
  {
    id: serial("id").primaryKey(),
    toUserId: uuid("to_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    /** Where in the app this notice should take the reader. */
    link: text("link"),
    createdAt: createdAt(),
    readAt: moment("read_at"),
  },
  (table) => [index("outbox_user_idx").on(table.toUserId, table.createdAt)],
);
