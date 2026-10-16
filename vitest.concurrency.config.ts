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
    setupFiles: ["tests/support/invitation-environment.ts"],
    fileParallelism: false,
    include: ["tests/concurrency/**/*.test.ts"],
    testTimeout: 20_000,
  },
});
