import { sql } from "drizzle-orm";
import { connection } from "next/server";

import { databaseMode, getDb } from "@/db";

/** Liveness check: confirms the server can reach its database. */
export async function GET() {
  // Only a real request may answer this. Without it the build tries the
  // handler while prerendering, which reaches the database from the build
  // machine, and an answer kept from build time would say nothing about now.
  await connection();
  try {
    const db = await getDb();
    const result = await db.execute(sql`select 1 as ok`);
    return Response.json({
      ok: result.rows.length === 1,
      database: databaseMode(),
    });
  } catch (error) {
    console.error("health check failed", error);
    return Response.json({ ok: false, database: databaseMode() }, { status: 503 });
  }
}
