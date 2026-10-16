import { expect, test } from "vitest";
import { runTestSql } from "../support/postgres";
test("M5.2 prefix has19 tables, new tables FORCE RLS, tenant-safe FKs and no later execution attachments", () => {
  expect(
    runTestSql("SELECT count(*) FROM pg_tables WHERE schemaname='app'"),
  ).toBe("19");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app'::regnamespace AND relname IN ('stored_objects','quote_attachments') AND relrowsecurity AND relforcerowsecurity AND relowner='app_migrator'::regrole",
    ),
  ).toBe("2");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_constraint WHERE conrelid IN ('app.stored_objects'::regclass,'app.quote_attachments'::regclass) AND contype='f' AND cardinality(conkey)=2",
    ),
  ).toBe("5");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename IN ('job_attachments','visit_attachments','production_order_attachments','production_operation_attachments','payment_attachments')",
    ),
  ).toBe("0");
});
test("lock/storage helpers fixed search_path, revoked PUBLIC execution and no assumable helper roles", () => {
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_proc WHERE oid IN ('app_private.lock_stored_object(uuid)'::regprocedure,'app_private.storage_can_insert(text,text,text,text)'::regprocedure,'app_private.storage_can_select(text,text)'::regprocedure) AND prosecdef AND proconfig=ARRAY['search_path=pg_catalog']",
    ),
  ).toBe("3");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_roles WHERE rolname IN ('app_row_locker','app_storage_reader') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls",
    ),
  ).toBe("2");
  expect(
    runTestSql(
      "SELECT has_function_privilege('public','app_private.lock_stored_object(uuid)','EXECUTE') OR pg_has_role('app_user_runtime','app_storage_reader','MEMBER') OR pg_has_role('app_user_runtime','app_row_locker','MEMBER')",
    ),
  ).toBe("f");
  expect(
    runTestSql(
      "SELECT has_table_privilege('app_user_runtime','app.quote_attachments','UPDATE') OR has_table_privilege('app_user_runtime','app.quote_attachments','DELETE') OR has_table_privilege('app_system_runtime','app.stored_objects','INSERT')",
    ),
  ).toBe("f");
});
test("stored-object uploader, replacement and retention references reject another tenant in actual PostgreSQL", async () => {
  const { runtimePool, outboxFixture } = await import("../support/outbox");
  const { createCustomer } =
    await import("../../src/server/customers-sales/crm-commands");
  const { createQuoteSeries } =
    await import("../../src/server/customers-sales/quote-commands");
  const { reserveUpload } =
    await import("../../src/server/files/object-commands");
  const { randomUUID } = await import("node:crypto");
  const pool = runtimePool("user");
  try {
    const objects: string[] = [];
    for (let i = 0; i < 2; i++) {
      const f = await outboxFixture(pool),
        identity = {
          organizationId: f.organizationId,
          verifiedUserId: f.userId,
          clientOperationId: randomUUID(),
          correlationId: randomUUID(),
        };
      const customer = await createCustomer(pool, {
          ...identity,
          displayName: "Object FK",
          kind: "PERSON",
        }),
        quote = await createQuoteSeries(pool, {
          ...identity,
          clientOperationId: randomUUID(),
          customerId: customer.entityId,
          templateVersion: "quote-v1",
        }),
        object = await reserveUpload(pool, {
          ...identity,
          clientOperationId: randomUUID(),
          quoteId: quote.quoteId,
          expectedQuoteVersion: "1",
          declaredMime: "image/png",
          reservedBytes: "1000",
          purpose: "EVIDENCE",
        });
      objects.push(object.objectId);
    }
    const [a, b] = objects;
    if (!a || !b) throw Error("FIXTURE_MISSING");
    for (const [field, value] of [
      [
        "uploader_membership_id",
        `(SELECT uploader_membership_id FROM app.stored_objects WHERE id='${b}')`,
      ],
      [
        "retention_policy_id",
        `(SELECT retention_policy_id FROM app.stored_objects WHERE id='${b}')`,
      ],
      ["replacement_of_id", `'${b}'::uuid`],
    ]) {
      expect(
        runTestSql(
          `DO $t$ BEGIN BEGIN INSERT INTO app.stored_objects SELECT(jsonb_populate_record(NULL::app.stored_objects,to_jsonb(o)||jsonb_build_object('id',gen_random_uuid(),'object_key',gen_random_uuid()::text,'${field}',${value}))).* FROM app.stored_objects o WHERE o.id='${a}';RAISE EXCEPTION 'CROSS_TENANT_FK_NOT_ENFORCED';EXCEPTION WHEN foreign_key_violation THEN NULL;END;END $t$;SELECT 'PASS';`,
        ),
      ).toBe("PASS");
    }
  } finally {
    await pool.end();
  }
});
