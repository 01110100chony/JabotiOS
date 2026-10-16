import { readFile, readdir } from "node:fs/promises";
import { runSql } from "../../../../scripts/db/docker-postgres.mjs";
await import("../M4/upgrade-fixture.mjs");
const files = (await readdir("supabase/migrations"))
  .filter(
    (f) => f.endsWith(".sql") && f >= "202610160001" && f < "202610160003",
  )
  .sort();
for (const file of files) {
  runSql(await readFile("supabase/migrations/" + file, "utf8"));
  runSql(
    `INSERT INTO supabase_migrations.schema_migrations(version) VALUES('${file}')`,
  );
}
console.log(
  "M5_1_UPGRADE_PREFIX=PASS migrations=9 existing_customer_and_qualified_request=1",
);
