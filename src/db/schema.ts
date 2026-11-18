import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Small key/value table for app-level bookkeeping (for example whether the
 * demo data has been seeded). Product tables are added alongside it.
 */
export const appMeta = pgTable("app_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
