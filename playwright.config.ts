import { defineConfig, devices } from "@playwright/test";

const productionServer =
  Boolean(process.env.CI) || process.env.JABOTIOS_E2E_PRODUCTION === "1";
const portText = process.env.JABOTIOS_E2E_PORT ?? "3100";
if (!/^[1-9][0-9]{3,4}$/u.test(portText) || Number(portText) > 65535)
  throw Error("INVALID_E2E_PORT");
const testOrigin = `http://127.0.0.1:${portText}`;

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "line" : "list",
  workers: 1,
  expect: { timeout: 15000 },
  use: {
    baseURL: testOrigin,
    trace: "retain-on-failure",
  },
  webServer: {
    command: productionServer
      ? `pnpm start --hostname 127.0.0.1 --port ${portText}`
      : `pnpm dev --hostname 127.0.0.1 --port ${portText}`,
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      SUPABASE_URL: process.env.SUPABASE_URL ?? "",
      SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY ?? "",
    },
    reuseExistingServer: !productionServer,
    timeout: 120_000,
    url: testOrigin,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
