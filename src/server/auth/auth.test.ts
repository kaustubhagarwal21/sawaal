import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { sessions, users } from "@/db/schema";

import { createTestDb } from "../../../test/test-db";
import { checkCredentials, createAccount } from "./accounts";
import {
  SESSION_DAYS,
  createSession,
  deleteExpiredSessions,
  deleteSession,
  findUserBySessionToken,
  sessionIdFor,
} from "./sessions";

const ananya = { email: "  Ananya@Example.com ", password: "correct horse battery", displayName: " Ananya " };

describe("accounts", () => {
  it("stores a normalised email and a hash, never the password itself", async () => {
    const db = await createTestDb();
    const result = await createAccount(db, ananya);
    expect(result.ok).toBe(true);

    const [row] = await db.select().from(users);
    expect(row.email).toBe("ananya@example.com");
    expect(row.displayName).toBe("Ananya");
    expect(row.passwordHash).not.toContain(ananya.password);
    expect(row.passwordHash.startsWith("$2")).toBe(true); // bcrypt marker
    expect(row.role).toBe("member");
    expect(row.isDemo).toBe(false);
  });

  it("refuses a second account for the same email, whatever its letter case", async () => {
    const db = await createTestDb();
    await createAccount(db, ananya);
    const second = await createAccount(db, { ...ananya, email: "ANANYA@example.com" });
    expect(second).toEqual({ ok: false, error: "email_taken" });
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("accepts the right password and gives the same answer for a wrong password and an unknown email", async () => {
    const db = await createTestDb();
    await createAccount(db, ananya);

    const user = await checkCredentials(db, "ananya@example.com", ananya.password);
    expect(user).toMatchObject({ email: "ananya@example.com", displayName: "Ananya", role: "member" });
    // The password hash must never leave the data layer.
    expect(user).not.toHaveProperty("passwordHash");

    expect(await checkCredentials(db, "ananya@example.com", "wrong password")).toBeNull();
    expect(await checkCredentials(db, "nobody@example.com", ananya.password)).toBeNull();
  });
});

describe("sessions", () => {
  async function setup() {
    const db = await createTestDb();
    const created = await createAccount(db, ananya);
    if (!created.ok) throw new Error("setup failed");
    return { db, userId: created.userId };
  }

  it("finds the signed-in user from the cookie token and stores only the token's hash", async () => {
    const { db, userId } = await setup();
    const { token } = await createSession(db, userId);

    const user = await findUserBySessionToken(db, token);
    expect(user).toMatchObject({ id: userId, email: "ananya@example.com" });

    const [row] = await db.select().from(sessions);
    expect(row.id).toBe(sessionIdFor(token));
    expect(row.id).not.toBe(token);
  });

  it("rejects unknown and expired tokens", async () => {
    const { db, userId } = await setup();
    const signedInAt = new Date("2026-11-01T10:00:00Z");
    const { token, expiresAt } = await createSession(db, userId, signedInAt);

    expect(await findUserBySessionToken(db, "not-a-real-token", signedInAt)).toBeNull();

    const dayMs = 24 * 60 * 60 * 1000;
    expect(expiresAt.getTime() - signedInAt.getTime()).toBe(SESSION_DAYS * dayMs);
    const justBefore = new Date(expiresAt.getTime() - 1000);
    const justAfter = new Date(expiresAt.getTime() + 1000);
    expect(await findUserBySessionToken(db, token, justBefore)).not.toBeNull();
    expect(await findUserBySessionToken(db, token, justAfter)).toBeNull();
  });

  it("signs out one browser without touching another, and clears expired rows", async () => {
    const { db, userId } = await setup();
    const now = new Date("2026-11-01T10:00:00Z");
    const phone = await createSession(db, userId, now);
    const laptop = await createSession(db, userId, now);

    await deleteSession(db, phone.token);
    expect(await findUserBySessionToken(db, phone.token, now)).toBeNull();
    expect(await findUserBySessionToken(db, laptop.token, now)).not.toBeNull();

    const muchLater = new Date(now.getTime() + (SESSION_DAYS + 1) * 24 * 60 * 60 * 1000);
    await deleteExpiredSessions(db, muchLater);
    expect(await db.select().from(sessions)).toHaveLength(0);
  });

  it("removes a person's sessions when their account is deleted", async () => {
    const { db, userId } = await setup();
    await createSession(db, userId);
    await db.delete(users).where(eq(users.id, userId));
    expect(await db.select().from(sessions)).toHaveLength(0);
  });
});
