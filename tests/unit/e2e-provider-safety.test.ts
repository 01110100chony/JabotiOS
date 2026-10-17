import { afterEach, expect, test, vi } from "vitest";
vi.mock("node:child_process", () => ({
  execFileSync: vi.fn(() =>
    Buffer.from(
      JSON.stringify({
        API_URL: "http://127.0.0.1:55321",
        SECRET_KEY: "synthetic",
      }),
    ),
  ),
  spawnSync: vi.fn(() => {
    throw Error("UNEXPECTED_DATABASE_MUTATION");
  }),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => {
    throw Error("PROVIDER_MUTATION_BEFORE_VALIDATION");
  }),
}));
import globalSetup from "../e2e/global-setup";
const saved = {
  auth: process.env.JABOTIOS_E2E_AUTH,
  provider: process.env.JABOTIOS_E2E_PROVIDER_CONTAINER,
  workdir: process.env.JABOTIOS_TEST_SUPABASE_WORKDIR,
};
afterEach(() => {
  for (const [key, value] of [
    ["JABOTIOS_E2E_AUTH", saved.auth],
    ["JABOTIOS_E2E_PROVIDER_CONTAINER", saved.provider],
    ["JABOTIOS_TEST_SUPABASE_WORKDIR", saved.workdir],
  ])
    if (key) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
});
test("invalid E2E container is rejected before provider client, reset or byte deletion", async () => {
  process.env.JABOTIOS_E2E_AUTH = "1";
  process.env.JABOTIOS_E2E_PROVIDER_CONTAINER = "supabase_db_another-project";
  await expect(globalSetup()).rejects.toThrow(
    "UNEXPECTED_E2E_DATABASE_CONTAINER",
  );
});
test("syntactically valid but mismatched project is rejected before provider client or reset", async () => {
  process.env.JABOTIOS_E2E_AUTH = "1";
  process.env.JABOTIOS_E2E_PROVIDER_CONTAINER =
    "supabase_db_jabotios-not-this-project";
  delete process.env.JABOTIOS_TEST_SUPABASE_WORKDIR;
  await expect(globalSetup()).rejects.toThrow(
    "UNEXPECTED_E2E_PROVIDER_PROJECT",
  );
});
