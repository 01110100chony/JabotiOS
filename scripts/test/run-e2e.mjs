import { spawnSync } from "node:child_process";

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
    const test = runNode([playwrightCli, "test"], {
      env: {
        ...process.env,
        DATABASE_URL:
          "postgresql://app_user_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
        SYSTEM_DATABASE_URL:
          "postgresql://app_system_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
        PUBLIC_DATABASE_URL:
          "postgresql://app_public_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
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
  const stop = runNode([supabaseCli, ...supabaseScope, "stop", "--no-backup"]);
  if (stop.status !== 0) {
    process.stderr.write(stop.stderr);
    exitCode = exitCode || stop.status || 1;
  }
}

process.exit(exitCode);
