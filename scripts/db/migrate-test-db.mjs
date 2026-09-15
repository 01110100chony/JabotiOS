import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { repositoryRoot, runSql } from "./docker-postgres.mjs";

const migrationDirectory = join(repositoryRoot, "supabase", "migrations");
const migrationFiles = (await readdir(migrationDirectory))
  .filter((fileName) => fileName.endsWith(".sql"))
  .sort();

if (migrationFiles.length !== 0) {
  throw new Error(
    `M0 requires an empty migration chain; found: ${migrationFiles.join(", ")}`,
  );
}

const publicRelationCount = runSql(`
  SELECT count(*)
  FROM pg_catalog.pg_class AS relation
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
    AND relation.relkind IN ('r', 'p', 'v', 'm', 'S', 'f');
`);

if (publicRelationCount !== "0") {
  throw new Error(
    `Expected zero relations after the empty migration chain, got ${publicRelationCount}`,
  );
}

process.stdout.write("DB_MIGRATE_TEST=PASS migrations=0 public_relations=0\n");
