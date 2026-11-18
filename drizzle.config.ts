import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    // Only needed for commands that talk to a real database (migrate, studio).
    // `drizzle-kit generate` works without it.
    url: process.env.DATABASE_URL ?? "",
  },
});
