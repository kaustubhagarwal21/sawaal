import type { Db } from "@/db";
import { answers, introductions, members, questions, users } from "@/db/schema";

/**
 * Builders for test data.
 *
 * They insert rows directly, without going through the product's own rules,
 * so that a test of one rule does not depend on every other rule working.
 * Each takes only what the test cares about and fills in the rest.
 */

/** The moment most tests treat as "now". */
export const NOW = new Date("2026-11-20T12:00:00Z");

let counter = 0;
function next(): number {
  counter += 1;
  return counter;
}

type AccountInput = { name?: string; email?: string; role?: "member" | "founder"; isDemo?: boolean };

async function insertAccount(db: Db, n: number, input: AccountInput, fallback: { name: string; email: string }) {
  const [user] = await db
    .insert(users)
    .values({
      email: input.email ?? fallback.email,
      // Tests never sign in, so a real hash would only slow them down.
      passwordHash: "not-a-real-hash",
      displayName: input.name ?? fallback.name,
      role: input.role ?? "member",
      isDemo: input.isDemo ?? false,
      createdAt: NOW,
    })
    .returning();
  return user;
}

/**
 * An account that can sign in and has not started joining: there is no
 * profile yet. Pass `role: "founder"` for the founder's account.
 */
export async function makeAccount(db: Db, input: AccountInput = {}) {
  const n = next();
  const user = await insertAccount(db, n, input, { name: `Account ${n}`, email: `account${n}@example.com` });
  return { id: user.id, name: user.displayName, email: user.email, role: user.role, isDemo: user.isDemo };
}

type MemberInput = Partial<typeof members.$inferInsert> & { name?: string; email?: string };

async function makeMember(db: Db, defaults: Partial<typeof members.$inferInsert>, input: MemberInput) {
  const n = next();
  const { name, email, ...memberFields } = input;
  const user = await insertAccount(db, n, { name, email }, { name: `Member ${n}`, email: `member${n}@example.com` });

  const [member] = await db
    .insert(members)
    .values({
      userId: user.id,
      memberCode: `T-${String(n).padStart(4, "0")}`,
      gender: "woman",
      seeking: "men",
      birthYear: 2001,
      city: "bengaluru",
      homeState: "Karnataka",
      languages: ["English"],
      intent: "long_term",
      verification: "elitmus",
      verifiedAt: NOW,
      status: "active",
      createdAt: NOW,
      ...defaults,
      ...memberFields,
    })
    .returning();

  return { ...member, id: user.id, name: user.displayName, email: user.email };
}

/** An active, verified woman seeking men, who may ask. 25 years old at NOW. */
export function makeAsker(db: Db, input: MemberInput = {}) {
  return makeMember(db, { gender: "woman", seeking: "men", canAsk: true, canAnswer: false }, input);
}

/** An active, verified man seeking women, who may answer and has a place. 26 years old at NOW. */
export function makeAnswerer(db: Db, input: MemberInput = {}) {
  return makeMember(
    db,
    { gender: "man", seeking: "women", birthYear: 2000, canAsk: false, canAnswer: true, admittedAt: NOW },
    input,
  );
}

export async function makeQuestion(db: Db, askerId: string, input: Partial<typeof questions.$inferInsert> = {}) {
  const [question] = await db
    .insert(questions)
    .values({
      askerId,
      city: "bengaluru",
      text: "What did you learn about money from the home you grew up in?",
      minAge: 24,
      maxAge: 31,
      openedAt: NOW,
      ...input,
    })
    .returning();
  return question;
}

export async function makeAnswer(
  db: Db,
  questionId: string,
  answererId: string,
  input: Partial<typeof answers.$inferInsert> = {},
) {
  const [answer] = await db
    .insert(answers)
    .values({
      questionId,
      answererId,
      text: "My father kept every bill in a steel box. I still photograph mine and never look at them again.",
      createdAt: NOW,
      ...input,
    })
    .returning();
  return answer;
}

/** An introduction arising from an answer. Defaults to `offered`: she has introduced herself, he has not replied. */
export async function makeIntroduction(
  db: Db,
  answer: { id: string; questionId: string; answererId: string },
  askerId: string,
  input: Partial<typeof introductions.$inferInsert> = {},
) {
  const [introduction] = await db
    .insert(introductions)
    .values({
      answerId: answer.id,
      questionId: answer.questionId,
      askerId,
      answererId: answer.answererId,
      openingLine: "I liked your answer.",
      createdAt: NOW,
      ...input,
    })
    .returning();
  return introduction;
}
