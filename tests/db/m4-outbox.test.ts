import { expect, test } from "vitest";
import { runTestSql } from "../support/postgres";
test("T45 exact authorized columns, indexes, root FK and no extra table", () => {
  expect(
    runTestSql(
      `SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename='outbox_messages'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT string_agg(column_name,',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='app' AND table_name='outbox_messages'`,
    ),
  ).toBe(
    "id,organization_id,created_at,provenance_source,correlation_id,client_operation_id,version,updated_at,scope,message_type,payload_version,payload,idempotency_key,status,available_at,attempts,retry_limit,claim_token,claim_generation,lease_until,completed_at,last_error_code",
  );
  expect(
    runTestSql(
      `SELECT count(*) FROM pg_indexes WHERE schemaname='app' AND tablename='outbox_messages'`,
    ),
  ).toBe("6");
  expect(
    runTestSql(
      `SELECT count(*) FROM pg_constraint WHERE conrelid='app.outbox_messages'::regclass AND contype='f' AND confrelid='app.organizations'::regclass AND confdeltype='r' AND confupdtype='r'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT has_table_privilege('app_system_runtime','app.outbox_messages','DELETE') OR has_table_privilege('app_public_runtime','app.outbox_messages','SELECT')`,
    ),
  ).toBe("f");
});
