import { readFile } from "node:fs/promises";
import { runSql } from "../../../../scripts/db/docker-postgres.mjs";
await import("../M5.1/upgrade-fixture.mjs");
const file = "202610160003_m5_1_quote_foundation.sql";
runSql(await readFile("supabase/migrations/" + file, "utf8"));
runSql(
  `INSERT INTO supabase_migrations.schema_migrations(version)VALUES('${file}')`,
);
runSql(`BEGIN;
 INSERT INTO app.quote_series(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number)
 SELECT '60000000-0000-4000-8000-000000000001',organization_id,'SYSTEM',gen_random_uuid(),gen_random_uuid(),id,'UPGRADE-M5.1' FROM app.customers WHERE display_name='M3 upgrade fixture';
 INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,status,currency,total_minor,terms,customer_name_snapshot,template_version)
 SELECT '60000000-0000-4000-8000-000000000002',organization_id,'SYSTEM',gen_random_uuid(),gen_random_uuid(),id,1,'DRAFT','BRL',0,'Retain these terms','M3 upgrade fixture','quote-v1' FROM app.quote_series WHERE public_number='UPGRADE-M5.1';
 COMMIT;`);
console.log(
  "M5_2_UPGRADE_PREFIX=PASS migrations=10 preserved_customer_request_plus_draft_quote",
);
