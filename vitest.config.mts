import path from "node:path";

import { defineConfig } from "vitest/config";

const root = import.meta.dirname;

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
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
