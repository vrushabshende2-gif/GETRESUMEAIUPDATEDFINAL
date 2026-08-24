import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Several database tests deliberately replace process-wide DATABASE_PATH.
    // Run files serially so their isolated SQLite fixtures cannot race each other.
    fileParallelism: false,
  },
});
