import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Uses an already seeded disposable local provider. Never resets or provisions data.
const workdir = process.env.JABOTIOS_TEST_SUPABASE_WORKDIR;
if (!workdir) throw Error("LOCAL_PREVIEW_WORKDIR_REQUIRED");
const config = readFileSync(join(workdir, "supabase/config.toml"), "utf8");
if (!/^project_id\s*=\s*"jabotios[-a-z0-9]+"/mu.test(config))
  throw Error("UNEXPECTED_LOCAL_PREVIEW_PROJECT");
const local = JSON.parse(
  execFileSync(
    process.execPath,
    [
      "node_modules/supabase/dist/supabase.js",
      "--workdir",
      workdir,
      "status",
      "--output",
      "json",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ),
);
const database = new URL(local.DB_URL),
  api = new URL(local.API_URL);
if (database.hostname !== "127.0.0.1" || api.hostname !== "127.0.0.1")
  throw Error("LOCAL_PREVIEW_REQUIRES_LOOPBACK");
function connection(mode) {
  const url = new URL(database);
  url.username = `app_${mode}_runtime`;
  url.password = "jabotios_test";
  return url.toString();
}
const child = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    process.env.JABOTIOS_PREVIEW_DEV === "1" ? "dev" : "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    process.env.JABOTIOS_PREVIEW_PORT ?? "3100",
  ],
  {
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      DATABASE_URL: connection("user"),
      SYSTEM_DATABASE_URL: connection("system"),
      PUBLIC_DATABASE_URL: connection("public"),
      SUPABASE_URL: local.API_URL,
      SUPABASE_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY,
      STORAGE_ADMIN_KEY: local.SERVICE_ROLE_KEY,
      CRON_SECRET: "jabotios-local-e2e-cron-secret-2026",
    },
  },
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
