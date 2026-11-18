import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { financeFixture } from "./finance";
import { FakePaymentProvider } from "./fake-payment-provider";
import { runTestSql } from "./postgres";

export type AttemptStatus =
  "CREATED" | "PENDING" | "SUCCEEDED" | "FAILED" | "EXPIRED" | "CANCELLED";

function fixtureUuid(value: string): string {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(
      value,
    )
  )
    throw Error("INVALID_FIXTURE_UUID");
  return value;
}

export async function externalFinanceFixture(userPool: Pool) {
  const f = await financeFixture(userPool);
  const accountId = randomUUID();
  const provider = new FakePaymentProvider({
    environment: "LIVE",
    providerKey: "fake-m12",
    externalAccountId: randomUUID(),
  });
  // Only setup uses the migration/admin role. Commands run through runtime pools.
  runTestSql(
    `INSERT INTO app.integration_accounts(id,organization_id,provenance_source,correlation_id,client_operation_id,environment,provider_key,external_account_id,status,secret_locator,connected_at) VALUES('${accountId}','${fixtureUuid(f.organizationId)}','USER_ENTRY','${randomUUID()}','${randomUUID()}','LIVE','fake-m12','${provider.account.externalAccountId}','ACTIVE','test-only/m12/${accountId}',clock_timestamp())`,
  );
  return { ...f, accountId, provider };
}

export type ExternalFinanceFixture = Awaited<
  ReturnType<typeof externalFinanceFixture>
>;

export async function seedAttempt(
  _userPool: Pool,
  f: ExternalFinanceFixture,
  receivableId: string,
  status: AttemptStatus = "EXPIRED",
): Promise<string> {
  if (
    ![
      "CREATED",
      "PENDING",
      "SUCCEEDED",
      "FAILED",
      "EXPIRED",
      "CANCELLED",
    ].includes(status)
  )
    throw Error("INVALID_FIXTURE_ATTEMPT_STATUS");
  const id = randomUUID();
  // M15 owns attempt lifecycle commands; this creates only a test prerequisite.
  const inserted = runTestSql(
    `INSERT INTO app.payment_attempts(id,organization_id,provenance_source,correlation_id,client_operation_id,receivable_id,integration_account_id,currency,requested_minor,method,status,expires_at,external_resource_id,provider_idempotency_key) SELECT '${id}',r.organization_id,'USER_ENTRY','${randomUUID()}','${randomUUID()}',r.id,'${fixtureUuid(f.accountId)}',r.currency,r.principal_minor,'PIX','${status}','2026-08-31T12:00:00Z','attempt-${id}','${randomUUID()}' FROM app.receivables r WHERE r.organization_id='${fixtureUuid(f.organizationId)}' AND r.id='${fixtureUuid(receivableId)}' RETURNING id`,
  );
  if (inserted !== id) throw Error("FIXTURE_RECEIVABLE_NOT_FOUND");
  return id;
}
