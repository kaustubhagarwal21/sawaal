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
 *
 * Each database is a whole Postgres held in memory, so every one opened
 * during a test is closed again when that test ends (see test/setup.ts).
 * Without that, a few hundred tests run the machine out of memory.
 */
let template: Promise<File | Blob> | undefined;
const open: PGlite[] = [];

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

  // Closing twice is an error in the database library, and some tests close
  // their own database before the shared cleanup runs. Make a second close do
  // nothing, so that either may come first.
  const closeOnce = client.close.bind(client);
  let closing: Promise<void> | undefined;
  client.close = () => (closing ??= closeOnce());

  open.push(client);
  return drizzle(client, { schema });
}

/**
 * Some test files open one database for the whole file and others open one
 * per test. To serve both, a mark is taken as each test starts: when the test
 * ends, only the databases opened after the mark are closed, and whatever a
 * file opened for itself is closed when the file ends.
 */
let mark = 0;

export function markTestStart(): void {
  mark = open.length;
}

async function closeFrom(index: number): Promise<void> {
  const clients = open.splice(index, open.length - index);
  await Promise.all(clients.map((client) => client.close().catch(() => undefined)));
}

/** Closes the databases opened during the test that just ended. */
export function closeTestDbsSinceMark(): Promise<void> {
  return closeFrom(mark);
}

/** Closes every database still open. Run when a test file ends. */
export function closeAllTestDbs(): Promise<void> {
  return closeFrom(0);
}
