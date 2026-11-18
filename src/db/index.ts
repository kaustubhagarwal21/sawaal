import "server-only";

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";

import * as schema from "./schema";

/**
 * One database type for the whole app.
 *
 * - Production (DATABASE_URL set): a pooled connection to hosted Postgres.
 * - Local development and tests (no DATABASE_URL): PGlite, a real Postgres
 *   compiled to WebAssembly that runs inside the Node process, so the app
 *   starts with zero setup (no Docker, no account).
 *
 * Both drivers expose the same Drizzle query API, so the rest of the code
 * never needs to know which one it is talking to.
 */
export type Db = PgliteDatabase<typeof schema>;

export const MIGRATIONS_FOLDER = "drizzle";

export function databaseMode(): "postgres" | "pglite" {
  return process.env.DATABASE_URL ? "postgres" : "pglite";
}

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;

  if (url) {
    const pool = new Pool({ connectionString: url, max: 5 });
    return drizzlePg(pool, { schema }) as unknown as Db;
  }

  const dataDir = process.env.PGLITE_DIR ?? ".data/pglite";
  // PGlite creates its own folder but not missing parents.
  mkdirSync(dirname(dataDir), { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  // The embedded database lives on the developer's disk, so it is safe (and
  // convenient) to bring it up to date automatically on first use.
  await migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db;
}

// Cached on globalThis so hot reloads in development reuse one connection
// instead of opening a new database on every code change.
const globalForDb = globalThis as unknown as { __appDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!globalForDb.__appDb) {
    globalForDb.__appDb = createDb().catch((error) => {
      // Do not cache a failed start-up; let the next request try again.
      globalForDb.__appDb = undefined;
      throw error;
    });
  }
  return globalForDb.__appDb;
}

export { schema };
