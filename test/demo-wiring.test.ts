import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PollReply } from "@/app/(app)/chat/messages";
import { GET as pollMessages } from "@/app/api/chat/[id]/messages/route";
import { DEMO_PASSWORD, demoEmail } from "@/config/demo";
import { getDb } from "@/db";
import { members, messages, users } from "@/db/schema";
import { ensureDemo } from "@/demo/engine";
import { createAccount } from "@/server/auth/accounts";
import { signInAction, signInAsPersonaAction } from "@/server/auth/actions";
import { getCurrentUser, startSession } from "@/server/auth/current-user";
import type { SessionUser } from "@/server/auth/sessions";
import { boardContext, signedInContext, visitorContext } from "@/server/context";

import { NOW, makeAnswer, makeAnswerer, makeAsker, makeIntroduction, makeQuestion } from "./factories";
import { createTestDb } from "./test-db";

/**
 * Where the demo catches up with the clock: at both kinds of sign-in, at the
 * start of every signed-in page and action, on the public pages that show the
 * city's numbers, and when an open conversation asks for new messages.
 *
 * The engine itself is tested in demo-engine.test.ts. Here it is stood in
 * for by a stub that changes the database the way the engine would (seeding
 * a persona, restoring one, writing a reply), and each test checks that the
 * caller saw that change: the proof that the demo caught up before the
 * caller read anything.
 */

vi.mock("@/demo/engine", () => ({ ensureDemo: vi.fn() }));
vi.mock("@/db", () => ({ getDb: vi.fn() }));
vi.mock("@/server/auth/current-user", () => ({ getCurrentUser: vi.fn(), startSession: vi.fn(), endSession: vi.fn() }));
// The real redirect ends the request by throwing; so does this one, saying where it was sent.
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`Redirected to ${path}`);
  }),
}));

const REPLY = "Sorry, I was cooking. Where were we?";

beforeEach(() => {
  vi.clearAllMocks();
});

async function databaseInUse() {
  const db = await createTestDb();
  vi.mocked(getDb).mockResolvedValue(db);
  return db;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function signedInAs(member: { id: string; email: string; name: string }): void {
  const user: SessionUser = { id: member.id, email: member.email, displayName: member.name, role: "member", isDemo: true };
  vi.mocked(getCurrentUser).mockResolvedValue(user);
}

describe("the demo catches up before anything is read", () => {
  it("when a persona's door is opened on an empty database, so the persona exists by the time it is looked for", async () => {
    const db = await databaseInUse();
    vi.mocked(ensureDemo).mockImplementation(async (on) => {
      // Stands in for the first seeding of the city.
      await on
        .insert(users)
        .values({ email: demoEmail("ananya"), passwordHash: "not-a-real-hash", displayName: "Ananya", isDemo: true, createdAt: NOW });
    });

    await expect(signInAsPersonaAction(form({ persona: "ananya" }))).rejects.toThrow("Redirected to /home");

    const [ananya] = await db.select({ id: users.id }).from(users).where(eq(users.email, demoEmail("ananya")));
    expect(startSession).toHaveBeenCalledWith(ananya.id);
    expect(ensureDemo).toHaveBeenCalledWith(db, expect.any(Date));
  });

  it("when someone signs in with the demo password on an empty database, so the account exists by the time it is checked", async () => {
    const db = await databaseInUse();
    let rohitId: string | undefined;
    vi.mocked(ensureDemo).mockImplementation(async (on) => {
      const created = await createAccount(on, {
        email: demoEmail("rohit"),
        password: DEMO_PASSWORD,
        displayName: "Rohit",
        isDemo: true,
      });
      if (created.ok) rohitId = created.userId;
    });

    await expect(signInAction(null, form({ email: demoEmail("rohit"), password: DEMO_PASSWORD }))).rejects.toThrow(
      "Redirected to /home",
    );

    expect(rohitId).toBeDefined();
    expect(startSession).toHaveBeenCalledWith(rohitId);
    expect(ensureDemo).toHaveBeenCalledWith(db, expect.any(Date));
  });

  it("on a signed-in page, so a persona restored after a quiet spell is read as restored, at the same time", async () => {
    const db = await databaseInUse();
    const meera = await makeAsker(db, { name: "Meera", status: "paused" });
    signedInAs(meera);
    vi.mocked(ensureDemo).mockImplementation(async (on) => {
      // Stands in for a restore, which puts a persona back as she started whatever a visitor did.
      await on.update(members).set({ status: "active" }).where(eq(members.userId, meera.id));
    });

    const context = await signedInContext();

    expect(context.member?.status).toBe("active");
    expect(ensureDemo).toHaveBeenCalledWith(db, context.now);
  });

  it("on the Board and its strip on the front page, so a fresh deployment shows a seeded city, at the same time", async () => {
    const db = await databaseInUse();
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    vi.mocked(ensureDemo).mockImplementation(async (on, now) => {
      // Stands in for the first seeding of the city, slowly, as a real seeding is.
      await new Promise((resolve) => setTimeout(resolve, 20));
      await on
        .insert(users)
        .values({ email: demoEmail("ananya"), passwordHash: "not-a-real-hash", displayName: "Ananya", isDemo: true, createdAt: now });
    });

    const context = await boardContext();

    expect(context.user).toBeNull();
    expect(await db.select({ id: users.id }).from(users).where(eq(users.email, demoEmail("ananya")))).toHaveLength(1);
    // Reading the public numbers is not a visit: it never restores the personas after a quiet spell.
    expect(ensureDemo).toHaveBeenCalledWith(db, context.now, { countsAsUse: false });
  });

  it("but not in the demo bar, which is drawn beside a signed-in page and must not take the page's turn", async () => {
    await databaseInUse();
    vi.mocked(getCurrentUser).mockResolvedValue(null);

    await visitorContext();

    expect(ensureDemo).not.toHaveBeenCalled();
  });

  it("when an open conversation polls for new messages, so a persona's reply that has fallen due comes back at once", async () => {
    const db = await databaseInUse();
    const ananya = await makeAsker(db, { name: "Ananya" });
    const karthik = await makeAnswerer(db, { name: "Karthik" });
    const question = await makeQuestion(db, ananya.id);
    const answer = await makeAnswer(db, question.id, karthik.id, { decision: "introduce", decidedAt: NOW, readAt: NOW });
    const introduction = await makeIntroduction(db, answer, ananya.id, {
      status: "open",
      respondedAt: NOW,
      feeBasis: "first_free",
    });
    signedInAs(ananya);
    vi.mocked(ensureDemo).mockImplementation(async (on, now) => {
      await on.insert(messages).values({ introductionId: introduction.id, senderId: karthik.id, body: REPLY, createdAt: now });
    });

    const response = await pollMessages(
      { nextUrl: new URL(`http://localhost/api/chat/${introduction.id}/messages`) } as unknown as NextRequest,
      { params: Promise.resolve({ id: introduction.id }) },
    );

    expect(response.status).toBe(200);
    const reply = (await response.json()) as PollReply;
    expect(reply.messages.map((message) => message.body)).toEqual([REPLY]);
    expect(ensureDemo).toHaveBeenCalledTimes(1);
  });
});
