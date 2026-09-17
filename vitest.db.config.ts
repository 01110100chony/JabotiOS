import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    fileParallelism: false,
    include: ["tests/db/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
