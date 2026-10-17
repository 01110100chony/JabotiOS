import { defineConfig, devices } from "@playwright/test";

const port = process.env.JABOTIOS_E2E_PORT ?? "3100";
const baseURL = `http://127.0.0.1:${port}`;
const productionServer =
  Boolean(process.env.CI) || process.env.JABOTIOS_E2E_PRODUCTION === "1";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "line" : "list",
  workers: 1,
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: productionServer
      ? `pnpm start --hostname 127.0.0.1 --port ${port}`
      : `pnpm dev --hostname 127.0.0.1 --port ${port}`,
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      SUPABASE_URL: process.env.SUPABASE_URL ?? "",
      SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY ?? "",
    },
    reuseExistingServer: !productionServer,
    timeout: 120_000,
    url: baseURL,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
