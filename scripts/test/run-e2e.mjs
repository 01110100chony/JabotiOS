import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const supabaseCli = "node_modules/supabase/dist/supabase.js";
const supabaseScope = process.env.JABOTIOS_TEST_SUPABASE_WORKDIR
  ? ["--workdir", process.env.JABOTIOS_TEST_SUPABASE_WORKDIR]
  : [];
const playwrightCli = "node_modules/@playwright/test/cli.js";

function runNode(arguments_, options = {}) {
  return spawnSync(process.execPath, arguments_, {
    encoding: "utf8",
    ...options,
  });
}

const start = runNode([
  supabaseCli,
  ...supabaseScope,
  "start",
  "-x",
  "realtime,studio,mailpit,imgproxy,edge-runtime,logflare,vector",
]);
if (start.status !== 0) {
  if (start.stdout) process.stderr.write(start.stdout);
  if (start.stderr) process.stderr.write(start.stderr);
  process.exit(start.status ?? 1);
}

let exitCode = 1;
try {
  const status = runNode([
    supabaseCli,
    ...supabaseScope,
    "status",
    "--output",
    "json",
  ]);
  if (status.status !== 0) {
    process.stderr.write(status.stderr);
    process.exitCode = status.status ?? 1;
  } else {
    const local = JSON.parse(status.stdout);
    const config = readFileSync(
        join(
          process.env.JABOTIOS_TEST_SUPABASE_WORKDIR ?? process.cwd(),
          "supabase/config.toml",
        ),
        "utf8",
      ),
      project = /^project_id\s*=\s*"(jabotios[-a-z0-9]+)"/mu.exec(config)?.[1];
    const migrationUrl = new URL(local.DB_URL),
      apiUrl = new URL(local.API_URL);
    if (
      !project ||
      migrationUrl.hostname !== "127.0.0.1" ||
      apiUrl.hostname !== "127.0.0.1"
    )
      throw Error("UNEXPECTED_E2E_PROVIDER_PROJECT");
    function runtimeUrl(mode) {
      const u = new URL(migrationUrl);
      u.username = `app_${mode}_runtime`;
      u.password = "jabotios_test";
      return u.toString();
    }
    const test = runNode([playwrightCli, "test", ...process.argv.slice(2)], {
      env: {
        ...process.env,
        DATABASE_URL: runtimeUrl("user"),
        SYSTEM_DATABASE_URL: runtimeUrl("system"),
        PUBLIC_DATABASE_URL: runtimeUrl("public"),
        JABOTIOS_E2E_PROVIDER_CONTAINER: `supabase_db_${project}`,
        STORAGE_ADMIN_KEY: local.SERVICE_ROLE_KEY,
        CRON_SECRET: "jabotios-local-e2e-cron-secret-2026",
        SUPABASE_URL: local.API_URL,
        SUPABASE_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY,
        JABOTIOS_E2E_AUTH: "1",
      },
      stdio: "inherit",
    });
    exitCode = test.status ?? 1;
  }
} finally {
  if (process.env.JABOTIOS_KEEP_TEST_SUPABASE !== "1") {
    const stop = runNode([
      supabaseCli,
      ...supabaseScope,
      "stop",
      "--no-backup",
    ]);
    if (stop.status !== 0) {
      process.stderr.write(stop.stderr);
      exitCode = exitCode || stop.status || 1;
    }
  }
}

process.exit(exitCode);
