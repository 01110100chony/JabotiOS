import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: {
    alias: {
      "server-only": resolve(process.cwd(), "tests/support/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    fileParallelism: false,
    include: ["tests/storage/**/*.test.ts"],
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
