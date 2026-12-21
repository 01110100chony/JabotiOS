import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

import pg from "pg";

// Explicitly scoped to the synthetic homologation project. Never reuse this
// script against a production project by changing only an environment variable.
const projectRef = "lgewsgynlgeowuyofnzi";
const poolerHost = "aws-1-us-west-2.pooler.supabase.com";
const root = fileURLToPath(new URL("../..", import.meta.url));
const migrationDirectory = join(root, "supabase", "migrations");
const bootstrapName = "202611180000_hosted_role_bootstrap.sql";
const bootstrapPath = join(root, "scripts", "db", "cloud", bootstrapName);
const helperRoles =
  "app_authz_reader, app_bootstrap, app_row_locker, app_queue_claim, app_storage_reader";
const apply = process.argv.length === 3 && process.argv[2] === "--apply";
if (!apply && process.argv.length !== 2)
  throw Error("USAGE: node scripts/db/migrate-hosted-hml.mjs [--apply]");

function checksum(sql) {
  return createHash("sha256").update(sql).digest("hex");
}

function quotedFilename(filename) {
  if (!/^[0-9]{12}_[a-z0-9_]+\.sql$/u.test(filename))
    throw Error(`INVALID_MIGRATION_FILENAME: ${filename}`);
  return `'${filename}'`;
}

async function readPassword() {
  const value = await readFile(join(root, ".env.cloud.local"), "utf8");
  const prefix = "SUPABASE_HML_DB_PASSWORD=";
  if (!value.startsWith(prefix) || value.trim().split("\n").length !== 1)
    throw Error("HML_PASSWORD_FILE_INVALID");
  const password = value.trim().slice(prefix.length);
  if (!password) throw Error("HML_PASSWORD_MISSING");
  return password;
}

function migrationBody(sql, filename) {
  // Hosted postgres has CREATEROLE but cannot execute ALTER ROLE statements
  // that mention superuser/replication/BYPASSRLS attributes, even to set them
  // false. All roles are created with the exact flags in those statements;
  // assert that invariant in the same migration transaction before commit.
  const roleHardening = [...sql.matchAll(/^ALTER ROLE app_.*;\r?$/gmu)];
  const expectedHardening = new Map([
    ["202609150001_m1_1_tenancy_kernel.sql", 4],
    ["202609150002_m1_2_context_and_rls.sql", 3],
    ["202610160004_m5_2_private_objects.sql", 1],
  ]);
  if (roleHardening.length !== (expectedHardening.get(filename) ?? 0))
    throw Error(`ROLE_HARDENING_SHAPE_CHANGED: ${filename}`);
  for (const match of roleHardening)
    if (
      !/^ALTER ROLE app_[a-z_]+ (?:NO)?LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;\r?$/u.test(
        match[0],
      )
    )
      throw Error(`ROLE_HARDENING_SHAPE_CHANGED: ${filename}`);
  const trimmed = sql.replace(/^ALTER ROLE app_.*;\r?$/gmu, "").trim();
  if (/^BEGIN\s*;/iu.test(trimmed)) {
    if (!/COMMIT\s*;$/iu.test(trimmed))
      throw Error(`MIGRATION_TRANSACTION_SHAPE_INVALID: ${filename}`);
    return trimmed.replace(/^BEGIN\s*;/iu, "").replace(/COMMIT\s*;$/iu, "");
  }
  if (/\b(?:BEGIN|COMMIT)\s*;/iu.test(trimmed))
    throw Error(`MIGRATION_TRANSACTION_SHAPE_INVALID: ${filename}`);
  // One historical M3 correction file has no outer BEGIN and was run by the
  // privileged local migrator. Its app-owned ALTERs run as app_migrator here.
  return `SET LOCAL ROLE app_migrator;\n${trimmed}\nRESET ROLE;`;
}

const roleAttributeGuard = `
DO $role_guard$
BEGIN
  IF (SELECT count(*) FROM pg_catalog.pg_roles WHERE rolname IN
    ('app_migrator','app_authz_reader','app_bootstrap','app_row_locker',
     'app_queue_claim','app_storage_reader','app_user_runtime',
     'app_public_runtime','app_system_runtime')) <> 9
  OR EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles WHERE rolname IN
    ('app_migrator','app_authz_reader','app_bootstrap','app_row_locker',
     'app_queue_claim','app_storage_reader','app_user_runtime',
     'app_public_runtime','app_system_runtime')
    AND (rolcanlogin <> (rolname IN
      ('app_user_runtime','app_public_runtime','app_system_runtime'))
      OR rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit
      OR rolreplication OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'HOSTED_APP_ROLE_ATTRIBUTES_INVALID';
  END IF;
END
$role_guard$;`;

async function main() {
  const password = await readPassword();
  const ca = await readFile(join(root, ".env.cloud.ca.local"), "utf8");
  if (!ca.includes("-----BEGIN CERTIFICATE-----"))
    throw Error("HML_CA_FILE_INVALID");
  const client = new pg.Client({
    host: poolerHost,
    port: 5432,
    database: "postgres",
    user: `postgres.${projectRef}`,
    password,
    ssl: { ca, rejectUnauthorized: true },
    connectionTimeoutMillis: 10_000,
    application_name: "jabotios-hml-migrator",
  });
  try {
    await client.connect();
    const identity = await client.query(
      "SELECT current_database() AS db, current_user AS role, to_regclass('app.organizations') IS NOT NULL AS app_exists, to_regclass('jabotios_deploy.schema_migrations') IS NOT NULL AS ledger_exists",
    );
    const state = identity.rows[0];
    if (state.db !== "postgres" || state.role !== "postgres")
      throw Error("UNEXPECTED_HOSTED_DATABASE_IDENTITY");

    const bootstrapSql = await readFile(bootstrapPath, "utf8");
    const bootstrapHash = checksum(bootstrapSql);
    const files = (await readdir(migrationDirectory))
      .filter((filename) => filename.endsWith(".sql"))
      .sort();
    const migrations = await Promise.all(
      files.map(async (filename) => {
        const sql = await readFile(join(migrationDirectory, filename), "utf8");
        return { filename, sql, hash: checksum(sql) };
      }),
    );

    if (!state.ledger_exists) {
      if (state.app_exists)
        throw Error("APP_SCHEMA_EXISTS_WITHOUT_HOSTED_LEDGER");
      const roles = await client.query(
        "SELECT count(*)::int AS count FROM pg_roles WHERE rolname IN ('app_migrator','app_authz_reader','app_bootstrap','app_row_locker','app_queue_claim','app_storage_reader','app_user_runtime','app_public_runtime','app_system_runtime')",
      );
      if (roles.rows[0].count !== 0)
        throw Error("APPLICATION_ROLES_EXIST_WITHOUT_HOSTED_LEDGER");
      if (apply) {
        await client.query(
          `BEGIN;\n${bootstrapSql}\nINSERT INTO jabotios_deploy.schema_migrations(filename,sha256) VALUES (${quotedFilename(bootstrapName)},'${bootstrapHash}');\nCOMMIT;`,
        );
        process.stdout.write(`APPLIED ${bootstrapName}\n`);
      }
    }

    const applied = new Map();
    if (state.ledger_exists || apply) {
      const result = await client.query(
        "SELECT filename, sha256 FROM jabotios_deploy.schema_migrations ORDER BY filename",
      );
      for (const row of result.rows)
        applied.set(row.filename, row.sha256.trim());
      if (applied.get(bootstrapName) !== bootstrapHash)
        throw Error("HOSTED_BOOTSTRAP_CHECKSUM_MISMATCH");
    }
    const expectedNames = new Set([bootstrapName, ...files]);
    for (const filename of applied.keys())
      if (!expectedNames.has(filename))
        throw Error(`UNKNOWN_HOSTED_MIGRATION: ${filename}`);
    for (const { filename, hash } of migrations)
      if (applied.has(filename) && applied.get(filename) !== hash)
        throw Error(`HOSTED_MIGRATION_CHECKSUM_MISMATCH: ${filename}`);

    const pending = migrations.filter(({ filename }) => !applied.has(filename));
    process.stdout.write(
      `HML_MIGRATIONS project=${projectRef} existing=${applied.size} pending=${pending.length} mode=${apply ? "apply" : "plan"}\n`,
    );
    if (!apply) return;

    for (const { filename, sql, hash } of pending) {
      const first = filename === files[0];
      if (!first && !applied.has(files[0]))
        throw Error("FIRST_MIGRATION_NOT_APPLIED");
      const helperGrant = first
        ? ""
        : `GRANT CREATE ON SCHEMA app_private TO ${helperRoles};`;
      const helperRevoke = first
        ? ""
        : `REVOKE CREATE ON SCHEMA app_private FROM ${helperRoles};`;
      const body = migrationBody(sql, filename);
      try {
        await client.query(
          `BEGIN;\n${helperGrant}\n${body}\nRESET ROLE;\n${roleAttributeGuard}\n${helperRevoke}\nINSERT INTO jabotios_deploy.schema_migrations(filename,sha256) VALUES (${quotedFilename(filename)},'${hash}');\nCOMMIT;`,
        );
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw new Error(
          `HOSTED_MIGRATION_FAILED ${filename} SQLSTATE=${error.code ?? "unknown"}: ${error.message}`,
        );
      }
      applied.set(filename, hash);
      process.stdout.write(`APPLIED ${filename}\n`);
    }
    const result = await client.query(
      "SELECT (SELECT count(*)::int FROM jabotios_deploy.schema_migrations) AS applied, (SELECT count(*)::int FROM information_schema.tables WHERE table_schema='app' AND table_type='BASE TABLE') AS app_tables, (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' AND c.relkind IN ('r','p') AND c.relrowsecurity AND c.relforcerowsecurity) AS forced_rls",
    );
    process.stdout.write(
      `HML_MIGRATE_RESULT=${JSON.stringify(result.rows[0])}\n`,
    );
  } finally {
    await client.end().catch(() => {});
  }
}

await main();
