import { readFile } from "node:fs/promises";
import { runSql } from "../../../../scripts/db/docker-postgres.mjs";
await import("../M5.2/upgrade-fixture.mjs");
for (const file of [
  "202610160004_m5_2_private_objects.sql",
  "202610160005_m5_2_storage_policies.sql",
]) {
  runSql(await readFile("supabase/migrations/" + file, "utf8"));
  runSql(
    "INSERT INTO supabase_migrations.schema_migrations(version)VALUES('" +
      file +
      "')",
  );
}
runSql(`INSERT INTO app.retention_policies(id,organization_id,provenance_source,correlation_id,client_operation_id,data_class,policy_version,status)SELECT gen_random_uuid(),organization_id,'SYSTEM',gen_random_uuid(),gen_random_uuid(),'ISSUED_DOCUMENT',1,'DRAFT' FROM app.quotes WHERE id='60000000-0000-4000-8000-000000000002';
 INSERT INTO app.stored_objects(id,organization_id,provenance_source,correlation_id,client_operation_id,provider_key,bucket,object_key,declared_mime,reserved_bytes,status,intended_use,visibility,expires_at,retention_policy_id)
 SELECT '60000000-0000-4000-8000-000000000003',q.organization_id,'SYSTEM',gen_random_uuid(),gen_random_uuid(),'SUPABASE','jabotios-private',q.organization_id||'/60000000-0000-4000-8000-000000000003','image/png',100,'PENDING','OPERATIONAL_EVIDENCE','MANAGEMENT',now()+interval '15 minutes',p.id FROM app.quotes q JOIN app.retention_policies p ON p.organization_id=q.organization_id AND p.data_class='ISSUED_DOCUMENT' WHERE q.id='60000000-0000-4000-8000-000000000002';
 INSERT INTO app.quote_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,stored_object_id,purpose)SELECT gen_random_uuid(),organization_id,'SYSTEM',gen_random_uuid(),gen_random_uuid(),id,'60000000-0000-4000-8000-000000000003','EVIDENCE' FROM app.quotes WHERE id='60000000-0000-4000-8000-000000000002';`);
console.log(
  "M5_3_UPGRADE_PREFIX=PASS migrations=12 customer_request_draft_object_link",
);
