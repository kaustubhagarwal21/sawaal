import { sql } from "drizzle-orm";

import { databaseMode, getDb } from "@/db";

/** Liveness check: confirms the server can reach its database. */
export async function GET() {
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
