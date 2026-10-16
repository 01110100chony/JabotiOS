import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { runSql } from "../../../../scripts/db/docker-postgres.mjs";
const files = (await readdir("supabase/migrations"))
  .filter((f) => f.endsWith(".sql") && f < "202610160001")
  .sort();
for (const file of files)
  runSql(await readFile("supabase/migrations/" + file, "utf8"));
runSql(`CREATE SCHEMA supabase_migrations;REVOKE ALL ON SCHEMA supabase_migrations FROM PUBLIC;
 CREATE TABLE supabase_migrations.schema_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT transaction_timestamp());
 REVOKE ALL ON supabase_migrations.schema_migrations FROM PUBLIC;`);
for (const file of files)
  runSql(
    `INSERT INTO supabase_migrations.schema_migrations(version) VALUES('${file}')`,
  );
const org = randomUUID(),
  user = randomUUID(),
  customer = randomUUID(),
  request = randomUUID();
runSql(`INSERT INTO auth.users(id,email) VALUES('${user}','upgrade-${user}@example.test');
INSERT INTO app.organizations(id,organization_id,provenance_source,correlation_id,client_operation_id,name,slug,timezone,currency,status,field_enabled,textile_enabled,plan_label,access_state,member_limit,object_quota_bytes)
 VALUES('${org}','${org}','SYSTEM','${randomUUID()}','${randomUUID()}','Upgrade fixture','upgrade-${org}','America/Sao_Paulo','BRL','ACTIVE',true,false,'MANUAL','ENABLED',5,1073741824);
INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at)
 VALUES('${randomUUID()}','${org}','SYSTEM','${randomUUID()}','${randomUUID()}','${user}','OWNER','ACTIVE','Upgrade owner',now());
INSERT INTO app.customers(id,organization_id,provenance_source,correlation_id,client_operation_id,display_name,kind,status)
 VALUES('${customer}','${org}','SYSTEM','${randomUUID()}','${randomUUID()}','M3 upgrade fixture','PERSON','ACTIVE');
INSERT INTO app.service_requests(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,description,source,status,qualified_at)
 VALUES('${request}','${org}','SYSTEM','${randomUUID()}','${randomUUID()}','${customer}','M3 preserved request','MANUAL','QUALIFIED',now());`);
console.log(
  "M4_UPGRADE_PREFIX=PASS migrations=" +
    files.length +
    " existing_customer_and_request=1",
);
