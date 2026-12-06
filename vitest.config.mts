import path from "node:path";

import { defineConfig } from "vitest/config";

const root = import.meta.dirname;

export default defineConfig({
  test: {
    environment: "node",
    // Server and library tests sit beside their code; screen tests live in test/.
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    setupFiles: ["test/setup.ts"],
    // Most tests start a real in-memory Postgres. That is heavier than a
    // typical unit test, so allow more time and run fewer files at once.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    maxWorkers: 4,
  },
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
      // `server-only` throws when imported outside the Next.js server bundle.
      // Unit tests run in plain Node, so point it at an empty module.
      "server-only": path.resolve(root, "test/empty-module.ts"),
    },
  },
});
