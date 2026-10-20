import { runSql } from "./docker-postgres.mjs";
import { catalogSql, verifyCatalog } from "./catalog-contract.mjs";

const identity = runSql(`
  SELECT current_database() || '|' || current_user || '|' || current_setting('server_version');
`);
const [database, role, serverVersion] = identity.split("|");

if (database !== "jabotios_test" || role !== "jabotios_test") {
  throw new Error(`Unexpected test database identity: ${identity}`);
}

if (!serverVersion?.startsWith("18.6")) {
  throw new Error(
    `Expected PostgreSQL 18.6, got ${serverVersion ?? "missing"}`,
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
  throw new Error(`Unexpected public relation count: ${publicRelationCount}`);
}

const applicationTableCount = runSql(`
  SELECT count(*)
  FROM pg_catalog.pg_class AS relation
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'app'
    AND relation.relkind IN ('r', 'p');
`);

const migrationCount = runSql(
  "SELECT count(*) FROM supabase_migrations.schema_migrations;",
);

const catalog = JSON.parse(runSql(catalogSql));
const schema = verifyCatalog(catalog);
if (schema.status !== "PASS")
  throw Error(`SCHEMA_GATE=FAIL\n${schema.errors.join("\n")}`);

process.stdout.write(
  `DB_CHECK=PASS SCHEMA_GATE=PASS database=${database} role=${role} version=${serverVersion} public_relations=0 app_tables=${applicationTableCount}/50 migrations=${migrationCount}\n`,
);
