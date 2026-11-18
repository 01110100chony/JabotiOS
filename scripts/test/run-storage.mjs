import { spawnSync } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
const selectedPort = process.env.JABOTIOS_STORAGE_TEST_API_PORT ?? "56321";
if (
  !/^[1-9][0-9]{3,4}$/u.test(selectedPort) ||
  Number(selectedPort) < 1024 ||
  Number(selectedPort) > 65533
)
  throw Error("INVALID_STORAGE_TEST_PORT");
const apiPort = Number(selectedPort),
  databasePort = apiPort + 1;
const project =
  apiPort === 56321
    ? "jabotios-m5-storage-cd3d"
    : `jabotios-storage-test-${apiPort}`;
const workdir = join(tmpdir(), project);
await mkdir(join(workdir, "supabase"), { recursive: true });
const config = (await readFile("supabase/config.toml", "utf8"))
  .replace("jabotios-m0-auth-storage", project)
  .replace("port = 54321", `port = ${apiPort}`)
  .replace("port = 54322", `port = ${databasePort}`)
  .replace("shadow_port = 54320", `shadow_port = ${apiPort - 1}`);
if (!config.includes(`project_id = "${project}"`))
  throw Error("UNEXPECTED_STORAGE_TEST_PROJECT");
await writeFile(join(workdir, "supabase/config.toml"), config);
const cli = "node_modules/supabase/dist/supabase.js";
function run(args, options = {}) {
  return spawnSync(process.execPath, args, { encoding: "utf8", ...options });
}
const scope = [cli, "--workdir", workdir];
const start = run([
  ...scope,
  "start",
  "-x",
  "realtime,studio,mailpit,imgproxy,edge-runtime,logflare,vector",
]);
if (start.status !== 0) {
  process.stderr.write(start.stderr);
  process.exit(start.status ?? 1);
}
let exit = 1;
try {
  const status = run([...scope, "status", "--output", "json"]);
  if (status.status !== 0) throw Error("STORAGE_TEST_STATUS_FAILED");
  const local = JSON.parse(status.stdout);
  const migrationUrl = new URL(local.DB_URL);
  if (
    migrationUrl.hostname !== "127.0.0.1" ||
    migrationUrl.port !== String(databasePort) ||
    new URL(local.API_URL).hostname !== "127.0.0.1" ||
    new URL(local.API_URL).port !== String(apiPort)
  )
    throw Error("UNEXPECTED_STORAGE_TEST_PROJECT");
  migrationUrl.username = "supabase_admin";
  const admin = new Pool({ connectionString: migrationUrl.toString() });
  try {
    // Only this disposable project's application schemas. Provider Auth/Storage stay real.
    await admin.query("DROP SCHEMA IF EXISTS app,app_private,app_read CASCADE");
    for (const file of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await admin.query(
        await readFile(join("supabase/migrations", file), "utf8"),
      );
    await admin.query(
      "ALTER ROLE app_user_runtime PASSWORD 'jabotios_storage_test'; ALTER ROLE app_system_runtime PASSWORD 'jabotios_storage_test'",
    );
  } finally {
    await admin.end();
  }
  const test = run(
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "--config",
      "vitest.storage.config.ts",
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        JABOTIOS_STORAGE_TEST_DATABASE_URL: migrationUrl.toString(),
        JABOTIOS_STORAGE_TEST_URL: local.API_URL,
        JABOTIOS_STORAGE_TEST_PUBLISHABLE_KEY:
          local.PUBLISHABLE_KEY ?? local.ANON_KEY,
        JABOTIOS_STORAGE_TEST_SERVICE_KEY: local.SERVICE_ROLE_KEY,
      },
    },
  );
  exit = test.status ?? 1;
} finally {
  const stop = run([...scope, "stop", "--no-backup"]);
  if (stop.status !== 0) {
    process.stderr.write(stop.stderr);
    exit = exit || 1;
  }
}
process.exit(exit);
