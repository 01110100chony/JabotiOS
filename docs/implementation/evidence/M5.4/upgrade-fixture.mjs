import { readFile } from "node:fs/promises";
import { runSql } from "../../../../scripts/db/docker-postgres.mjs";
await import("../M5.3/upgrade-fixture.mjs");
for (const file of [
  "202610160006_m5_3_quote_lifecycle.sql",
  "202610160007_m5_3_pdf_delivery.sql",
]) {
  runSql(await readFile("supabase/migrations/" + file, "utf8"));
  runSql(
    "INSERT INTO supabase_migrations.schema_migrations(version)VALUES('" +
      file +
      "')",
  );
}
runSql(
  "ALTER ROLE app_user_runtime PASSWORD 'jabotios_test';ALTER ROLE app_system_runtime PASSWORD 'jabotios_test';ALTER ROLE app_public_runtime PASSWORD 'jabotios_test';",
);
console.log("M5_4_UPGRADE_PREFIX=PASS migrations=14");
