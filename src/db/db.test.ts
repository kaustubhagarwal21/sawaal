import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";

import * as schema from "./schema";

/** Fresh in-memory Postgres per call, migrated to the current schema. */
export async function createTestDb() {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db;
}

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
