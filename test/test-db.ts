import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

import type { Db } from "@/db";
import * as schema from "@/db/schema";

/**
 * A fresh in-memory Postgres for one test, migrated to the current schema.
 * Each test gets its own, so tests cannot affect one another.
 *
 * Running every migration for every test would be slow, so the migrations
 * are run once per test file into a template database, and each test starts
 * from a copy of that template.
 */
let template: Promise<File | Blob> | undefined;

async function buildTemplate(): Promise<File | Blob> {
  const client = new PGlite();
  await migrate(drizzle(client, { schema }), { migrationsFolder: "drizzle" });
  const snapshot = await client.dumpDataDir("none");
  await client.close();
  return snapshot;
}

export async function createTestDb(): Promise<Db> {
  template ??= buildTemplate();
  const client = new PGlite({ loadDataDir: await template });
  return drizzle(client, { schema });
}
