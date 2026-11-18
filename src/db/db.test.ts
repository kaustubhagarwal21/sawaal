import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createTestDb } from "../../test/test-db";
import * as schema from "./schema";

describe("database", () => {
  it("applies migrations to an empty in-memory Postgres and round-trips a row", async () => {
    const db = await createTestDb();

    await db.insert(schema.appMeta).values({ key: "seeded", value: "no" });
    await db.update(schema.appMeta).set({ value: "yes" }).where(eq(schema.appMeta.key, "seeded"));

    const rows = await db.select().from(schema.appMeta);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: "seeded", value: "yes" });
    expect(rows[0].updatedAt).toBeInstanceOf(Date);
  });
});
