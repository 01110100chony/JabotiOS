import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { repositoryRoot, runSql } from "./docker-postgres.mjs";

const migrationDirectory = join(repositoryRoot, "supabase", "migrations");
const migrationFiles = (await readdir(migrationDirectory))
  .filter((fileName) => fileName.endsWith(".sql"))
  .sort();

runSql(`
  CREATE SCHEMA IF NOT EXISTS supabase_migrations;
  REVOKE ALL ON SCHEMA supabase_migrations FROM PUBLIC;
  CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT transaction_timestamp()
  );
  REVOKE ALL ON TABLE supabase_migrations.schema_migrations FROM PUBLIC;
`);

for (const migrationFile of migrationFiles) {
  const alreadyApplied = runSql(`
    SELECT EXISTS (
      SELECT 1
      FROM supabase_migrations.schema_migrations
      WHERE version = '${migrationFile.replaceAll("'", "''")}'
    );
  `);

  if (alreadyApplied === "t") continue;

  const migrationSql = await readFile(
    join(migrationDirectory, migrationFile),
    "utf8",
  );
  runSql(migrationSql);
  runSql(`
    INSERT INTO supabase_migrations.schema_migrations(version)
    VALUES ('${migrationFile.replaceAll("'", "''")}');
  `);
}

const appliedCount = runSql(
  "SELECT count(*) FROM supabase_migrations.schema_migrations;",
);

process.stdout.write(
  `DB_MIGRATE_TEST=PASS migrations=${String(appliedCount)} files=${String(migrationFiles.length)}\n`,
);
