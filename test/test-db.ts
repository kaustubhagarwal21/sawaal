import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

import type { Db } from "@/db";
import * as schema from "@/db/schema";

/**
 * A fresh in-memory Postgres, migrated to the current schema.
 * Each test creates its own, so tests cannot affect one another and the
 * migrations themselves are exercised on every run.
 */
export async function createTestDb(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db;
}
