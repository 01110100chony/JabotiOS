import { randomUUID } from "node:crypto";
import { beforeAll, expect, test } from "vitest";
import { runTestSql } from "../support/postgres";
const org = randomUUID(),
  customer = randomUUID(),
  seriesA = randomUUID(),
  seriesB = randomUUID(),
  quoteA = randomUUID(),
  quoteB = randomUUID();
beforeAll(() =>
  runTestSql(`BEGIN;
 INSERT INTO app.organizations(id,organization_id,provenance_source,correlation_id,client_operation_id,name,slug,timezone,currency,status,field_enabled,textile_enabled,plan_label,access_state,member_limit,object_quota_bytes)
 VALUES('${org}','${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'Quote schema','quote-schema-${org}','UTC','BRL','ACTIVE',true,false,'MANUAL','ENABLED',5,1000000);
 INSERT INTO app.customers(id,organization_id,provenance_source,correlation_id,client_operation_id,display_name,kind,status) VALUES('${customer}','${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'Schema customer','PERSON','ACTIVE');
 INSERT INTO app.quote_series(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number) VALUES
 ('${seriesA}','${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${customer}','schema-A'),('${seriesB}','${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${customer}','schema-B');
 INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,status,currency,total_minor,terms,customer_name_snapshot,template_version) VALUES
 ('${quoteA}','${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesA}',1,'DRAFT','BRL',0,'','Schema customer','v1'),('${quoteB}','${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesB}',1,'DRAFT','BRL',0,'','Schema customer','v1');
 COMMIT;`),
);
test("M5.1 retains its17 tables before file/Field additions and five FORCE RLS tables owned by migrator", () => {
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename NOT IN ('stored_objects','quote_attachments','jobs','visits','job_assignments','visit_assignments','checklist_items','material_usages','job_attachments','visit_attachments','production_orders','production_items','production_operations','production_quantity_events','production_order_attachments','production_operation_attachments','receivables','payments','payment_allocations','payment_attachments','financial_corrections','allocation_reversals','receivable_adjustments','payment_reversals','payment_restorations','payment_attempts','payment_observations','reconciliation_cases','webhook_inbox','external_references','integration_accounts','recurrence_rules','recurrence_occurrences')",
    ),
  ).toBe("17");
  expect(
    runTestSql(
      `SELECT count(*) FROM pg_class WHERE relnamespace='app'::regnamespace AND relname IN ('quote_series','quotes','quote_items','quote_acceptances','public_capabilities') AND relrowsecurity AND relforcerowsecurity AND relowner='app_migrator'::regrole`,
    ),
  ).toBe("5");
  expect(
    runTestSql(
      `SELECT count(*) FROM information_schema.columns WHERE table_schema='app' AND column_name IN ('converted_job_id','converted_order_id','recurrence_occurrence_id') AND table_name IN ('service_requests','quote_series','quote_acceptances')`,
    ),
  ).toBe("6"); // Four execution destinations plus the two M13 recurrence links.
});
test("same-series supersedes and acceptance links reject another series even inside one tenant", () => {
  expect(
    runTestSql(`DO $t$ BEGIN
 BEGIN INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,supersedes_id,status,currency,total_minor,terms,customer_name_snapshot,template_version)
 VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesA}',2,'${quoteB}','DRAFT','BRL',0,'','Schema customer','v1'); RAISE EXCEPTION 'SUPERSEDES_NOT_ENFORCED'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN INSERT INTO app.quote_acceptances(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,quote_id,accepted_at,channel,acceptor_name,snapshot_sha256,presented_snapshot)
 VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesA}','${quoteB}',now(),'MANUAL','Customer',sha256(convert_to('snapshot','UTF8')),'{}');RAISE EXCEPTION 'ACCEPTANCE_NOT_ENFORCED';EXCEPTION WHEN foreign_key_violation THEN NULL;END;
 END $t$;SELECT 'SAME_SERIES_ENFORCED';`),
  ).toBe("SAME_SERIES_ENFORCED");
});
test("only one SENT revision, valid snapshot shape, positive quantities and exact line formula are enforced", () => {
  expect(
    runTestSql(`DO $t$ BEGIN
 BEGIN INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,status,currency,total_minor,terms,customer_name_snapshot,template_version)
 VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesA}',2,'SENT','BRL',0,'','Schema customer','v1');RAISE EXCEPTION 'SHAPE_NOT_ENFORCED';EXCEPTION WHEN check_violation THEN NULL;END;
 INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,status,currency,total_minor,terms,customer_name_snapshot,template_version,sent_at,valid_until,presented_snapshot,snapshot_sha256)
 VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesA}',2,'SENT','BRL',0,'','Schema customer','v1',now(),now()+interval '1 day','{}',sha256(convert_to('snapshot','UTF8')));
 BEGIN INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,status,currency,total_minor,terms,customer_name_snapshot,template_version,sent_at,valid_until,presented_snapshot,snapshot_sha256)
 VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesA}',3,'SENT','BRL',0,'','Schema customer','v1',now(),now()+interval '1 day','{}',sha256(convert_to('snapshot','UTF8')));RAISE EXCEPTION 'SENT_NOT_UNIQUE';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN INSERT INTO app.quote_items(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,position,description,unit,quantity_scale,quantity,unit_price_minor,discount_minor,line_total_minor,currency)
 VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${quoteA}',1,'Bad quantity','UN',0,0,100,0,0,'BRL');RAISE EXCEPTION 'POSITIVE_NOT_ENFORCED';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN INSERT INTO app.quote_items(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,position,description,unit,quantity_scale,quantity,unit_price_minor,discount_minor,line_total_minor,currency)
 VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${quoteA}',1,'Bad formula','M',3,0.125,100,1,11,'BRL');RAISE EXCEPTION 'FORMULA_NOT_ENFORCED';EXCEPTION WHEN check_violation THEN NULL;END;
 END $t$;SELECT 'SHAPE_AND_MATH_ENFORCED';`),
  ).toBe("SHAPE_AND_MATH_ENFORCED");
});
test("T43 PUBLIC_LINK provenance and exact public actor union reference capability with tenant FK", () => {
  expect(
    runTestSql(`DO $t$ DECLARE cap uuid:=gen_random_uuid();policy uuid:=gen_random_uuid();BEGIN
 INSERT INTO app.public_capabilities(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,token_hash,action,expires_at) VALUES(cap,'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${quoteA}',sha256(convert_to(cap::text,'UTF8')),'ACCEPT_QUOTE',now()+interval '1 hour');
 INSERT INTO app.retention_policies(id,organization_id,provenance_source,correlation_id,client_operation_id,data_class,policy_version,status) VALUES(policy,'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'AUDIT',1,'DRAFT');
 INSERT INTO app.audit_events(id,organization_id,provenance_source,correlation_id,client_operation_id,principal_mode,capability_id,command_name,target_kind,target_id,occurred_at,source,after_summary,retention_policy_id)
 VALUES(gen_random_uuid(),'${org}','PUBLIC_LINK',gen_random_uuid(),gen_random_uuid(),'PUBLIC_CAPABILITY',cap,'AcceptQuote','quote','${quoteA}',now(),'schema.public_actor','{}',policy);
 BEGIN INSERT INTO app.audit_events(id,organization_id,provenance_source,correlation_id,client_operation_id,principal_mode,capability_id,system_operation,command_name,target_kind,target_id,occurred_at,source,after_summary,retention_policy_id)
 VALUES(gen_random_uuid(),'${org}','PUBLIC_LINK',gen_random_uuid(),gen_random_uuid(),'PUBLIC_CAPABILITY',cap,'OUTBOX_DELIVER','AcceptQuote','quote','${quoteA}',now(),'schema.invalid_actor','{}',policy);RAISE EXCEPTION 'ACTOR_NOT_EXCLUSIVE';EXCEPTION WHEN check_violation THEN NULL;END;
 END $t$;SELECT 'PUBLIC_ACTOR_SHAPE_ENFORCED';`),
  ).toBe("PUBLIC_ACTOR_SHAPE_ENFORCED");
});
test("every new tenant-owned parent link rejects a real foreign-tenant parent", () => {
  const otherOrg = randomUUID(),
    otherCustomer = randomUUID(),
    otherSeries = randomUUID(),
    otherQuote = randomUUID();
  expect(
    runTestSql(`BEGIN;
 INSERT INTO app.organizations(id,organization_id,provenance_source,correlation_id,client_operation_id,name,slug,timezone,currency,status,field_enabled,textile_enabled,plan_label,access_state,member_limit,object_quota_bytes)
 VALUES('${otherOrg}','${otherOrg}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'Other quote tenant','other-${otherOrg}','UTC','BRL','ACTIVE',true,false,'MANUAL','ENABLED',5,1000000);
 INSERT INTO app.customers(id,organization_id,provenance_source,correlation_id,client_operation_id,display_name,kind,status) VALUES('${otherCustomer}','${otherOrg}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'Other customer','PERSON','ACTIVE');
 INSERT INTO app.quote_series(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number) VALUES('${otherSeries}','${otherOrg}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${otherCustomer}','other-series');
 INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,status,currency,total_minor,terms,customer_name_snapshot,template_version) VALUES('${otherQuote}','${otherOrg}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${otherSeries}',1,'DRAFT','BRL',0,'','Other customer','v1');
 DO $t$ BEGIN
 BEGIN INSERT INTO app.quote_series(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number) VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${otherCustomer}','invalid-other');RAISE EXCEPTION 'SERIES_TENANT_FK_MISSING';EXCEPTION WHEN foreign_key_violation THEN NULL;END;
 BEGIN INSERT INTO app.quotes(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,revision_no,status,currency,total_minor,terms,customer_name_snapshot,template_version) VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${otherSeries}',10,'DRAFT','BRL',0,'','Other customer','v1');RAISE EXCEPTION 'QUOTE_TENANT_FK_MISSING';EXCEPTION WHEN foreign_key_violation THEN NULL;END;
 BEGIN INSERT INTO app.quote_items(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,position,description,unit,quantity_scale,quantity,unit_price_minor,discount_minor,line_total_minor,currency) VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${otherQuote}',1,'Foreign parent','UN',0,1,100,0,100,'BRL');RAISE EXCEPTION 'ITEM_TENANT_FK_MISSING';EXCEPTION WHEN foreign_key_violation THEN NULL;END;
 BEGIN INSERT INTO app.quote_acceptances(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,quote_id,accepted_at,channel,acceptor_name,snapshot_sha256,presented_snapshot) VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesA}','${otherQuote}',now(),'MANUAL','Other customer',sha256(convert_to('snapshot','UTF8')),'{}');RAISE EXCEPTION 'ACCEPTANCE_TENANT_FK_MISSING';EXCEPTION WHEN foreign_key_violation THEN NULL;END;
 BEGIN INSERT INTO app.public_capabilities(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,token_hash,action,expires_at) VALUES(gen_random_uuid(),'${org}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${otherQuote}',sha256(convert_to(gen_random_uuid()::text,'UTF8')),'VIEW_QUOTE',now()+interval '1 hour');RAISE EXCEPTION 'CAP_TENANT_FK_MISSING';EXCEPTION WHEN foreign_key_violation THEN NULL;END;
 END $t$;COMMIT;SELECT 'ALL_FIVE_TENANT_FKS_ENFORCED';`),
  ).toBe("ALL_FIVE_TENANT_FKS_ENFORCED");
});
