import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

if (process.env.JABOTIOS_AI_REAL_SMOKE !== "true")
  throw Error(
    "Paid smoke requires JABOTIOS_AI_REAL_SMOKE=true; never run by default in CI.",
  );
process.loadEnvFile(".env.local");
export default defineConfig({
  resolve: {
    alias: {
      "server-only": resolve(process.cwd(), "tests/support/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/ai-live/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 90_000,
    hookTimeout: 30_000,
  },
});
