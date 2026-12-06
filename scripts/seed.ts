/**
 * Seeds the demo city into the database the app uses: hosted Postgres when
 * DATABASE_URL is set (run `npm run db:migrate` first), otherwise the local
 * PGlite folder, which is brought up to date on its own.
 *
 *   npm run db:seed
 *
 * Safe to run more than once: a second run finds the city there and changes
 * nothing. The app seeds itself on first use in demo mode as well; this is
 * for seeding ahead of time, so the first visitor does not wait.
 */
import { DEMO_MODE } from "@/config/demo";
import { getDb, type Db } from "@/db";
import { seedCity } from "@/demo/seed";
import { appNow } from "@/server/clock";

/** Lets the process end: a Postgres pool or an open PGlite would otherwise keep it waiting. */
async function closeConnection(db: Db): Promise<void> {
  const client = (db as unknown as { $client?: { close?: () => Promise<void>; end?: () => Promise<void> } }).$client;
  if (client?.close) await client.close();
  else if (client?.end) await client.end();
}

async function main(): Promise<number> {
  if (!DEMO_MODE) {
    console.error("Demo mode is off (DEMO_MODE=off), so the demo city was not seeded.");
    return 1;
  }

  const db = await getDb();
  try {
    const now = await appNow(db);
    const started = Date.now();
    const result = await seedCity(db, now);
    if (!result.seeded) {
      console.log("The demo city is already seeded. Nothing was changed.");
      return 0;
    }
    console.log(`Seeded the demo city as it stands at ${now.toISOString()}, in ${Date.now() - started} ms:`);
    console.log(`  ${result.accounts} accounts`);
    console.log(`  ${result.questions} questions and ${result.answers} answers`);
    console.log(`  ${result.introductions} introductions and ${result.messages} messages`);
    console.log(`  ${result.orders} test payments and ${result.reports} reports`);
    return 0;
  } finally {
    await closeConnection(db);
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error("Seeding the demo city failed, and none of it was written.");
    console.error(error);
    process.exitCode = 1;
  });
