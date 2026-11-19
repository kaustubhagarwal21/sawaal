import { getTableColumns, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import * as schema from "./schema";

/**
 * Some promises are easiest to keep by making them impossible to break.
 * We tell members that test scores, salary, caste and religion are never
 * used. This test fails the build if a column for any of them is ever added.
 */
describe("what the database is not able to hold", () => {
  const forbidden = /score|percentile|marks|rank|salary|ctc|income|caste|religion|gotra|horoscope/i;

  const exported: unknown[] = Object.values(schema);
  const tables = exported.filter((value): value is PgTable => is(value, PgTable));

  it("finds the tables", () => {
    expect(tables.length).toBeGreaterThan(10);
    expect(tables.map((table) => getTableName(table))).toContain("members");
  });

  it("has no column for a test score, salary, caste or religion", () => {
    const offending: string[] = [];
    for (const table of tables) {
      for (const column of Object.values(getTableColumns(table))) {
        if (forbidden.test(column.name)) offending.push(`${getTableName(table)}.${column.name}`);
      }
    }
    expect(offending).toEqual([]);
  });
});
