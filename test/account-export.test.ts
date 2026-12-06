import { describe, expect, it } from "vitest";

import { exportFile, exportFileName, refusal } from "@/app/api/me/export/export-response";
import { exportMyData } from "@/server/account";

import { NOW, makeAsker } from "./factories";
import { createTestDb } from "./test-db";

describe("the file a member downloads", () => {
  it("is named after the product and the day in India", () => {
    expect(exportFileName(NOW)).toBe("sawaal-my-data-2026-11-20.json");
    // 8 pm in London is already the next day in Bengaluru.
    expect(exportFileName(new Date("2026-11-20T20:00:00Z"))).toBe("sawaal-my-data-2026-11-21.json");
  });

  it("is sent as a private download that nothing may keep", async () => {
    const response = exportFile({ hello: "world" }, NOW);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="sawaal-my-data-2026-11-20.json"');
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(JSON.parse(await response.text())).toEqual({ hello: "world" });
  });

  it("holds exactly what the server exported, with every date written out, and never the password", async () => {
    const db = await createTestDb();
    const member = await makeAsker(db, { name: "Ananya", email: "ananya@example.com" });
    const data = await exportMyData(db, member.id, NOW);
    if (!data) throw new Error("expected an export");

    const text = await exportFile(data, NOW).text();
    const file = JSON.parse(text);
    expect(file).toEqual(JSON.parse(JSON.stringify(data)));
    expect(file.exportedAt).toBe(NOW.toISOString());
    expect(file.account.email).toBe("ananya@example.com");
    // The factories store this in place of a real hash; it must never reach the file.
    expect(text).not.toContain("not-a-real-hash");
    expect(text).not.toMatch(/password/i);
  });
});

describe("a refused download", () => {
  it("says why in a short code and a sentence, and may not be stored either", async () => {
    const response = refusal(401, "signed_out", "Sign in to download your data.");
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "signed_out", message: "Sign in to download your data." });
  });
});
