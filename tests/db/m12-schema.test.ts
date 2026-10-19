import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { runtimePool } from "../support/outbox";
import { runTestSql } from "../support/postgres";
import {
  externalFinanceFixture,
  seedAttempt,
} from "../support/external-finance";
import {
  financeIdentity as identity,
  obligation,
  pay,
  proof,
} from "../support/corrections";
import {
  recordEffectiveReversal,
  restorePayment,
} from "../../src/server/finance/payment-effects";

const pool = runtimePool("user");
afterAll(() => pool.end());
const tables = [
  "integration_accounts",
  "payment_attempts",
  "payment_observations",
  "reconciliation_cases",
  "webhook_inbox",
  "external_references",
] as const;
type Table = (typeof tables)[number];
type Fields = Record<string, string | null>;
const quote = (value: string | null) =>
  value === null ? "NULL" : `'${value.replaceAll("'", "''")}'`;

// Administrator SQL only builds fixtures and probes physical constraints.
// The application commands above always run with the actual USER runtime role.
function insert(table: Table, organizationId: string, fields: Fields) {
  const id = randomUUID();
  const row = {
    id,
    organization_id: organizationId,
    provenance_source: "PROVIDER",
    correlation_id: randomUUID(),
    client_operation_id: randomUUID(),
    ...fields,
  };
  runTestSql(
    `INSERT INTO app.${table}(${Object.keys(row).join(",")}) VALUES(${Object.values(row).map(quote).join(",")})`,
  );
  return id;
}
const accountFields = (): Fields => ({
  environment: "LIVE",
  provider_key: "m12-schema",
  external_account_id: randomUUID(),
  status: "DISABLED",
  secret_locator: "test-only/schema-secret",
  connected_at: "2026-08-01T12:00:00Z",
});
const attemptFields = (accountId: string, receivableId: string): Fields => ({
  integration_account_id: accountId,
  receivable_id: receivableId,
  currency: "BRL",
  requested_minor: "10000",
  method: "PIX",
  status: "CREATED",
  provider_idempotency_key: randomUUID(),
});
const observationFields = (paymentId: string): Fields => ({
  payment_id: paymentId,
  kind: "FEE_KNOWN",
  observed_at: "2026-09-01T12:00:00Z",
  effective_at: "2026-09-01T12:00:00Z",
  fee_minor: "0",
  evidence_reference: randomUUID(),
});

test("M12 six exact tables force RLS, keep facts append-only and protect helper grants", () => {
  expect(
    runTestSql(
      `SELECT count(*) FROM pg_class WHERE relnamespace='app'::regnamespace AND relname IN (${tables.map(quote).join(",")}) AND relrowsecurity AND relforcerowsecurity AND relowner='app_migrator'::regrole`,
    ),
  ).toBe("6");
  expect(
    runTestSql(
      "SELECT is_nullable FROM information_schema.columns WHERE table_schema='app' AND table_name='payments' AND column_name='attempt_id' AND data_type='uuid'",
    ),
  ).toBe("YES");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app_read'::regnamespace AND relname IN ('payment_balances','receivable_balances','canonical_payment_facts') AND reloptions@>ARRAY['security_invoker=true']",
    ),
  ).toBe("3");
  for (const role of ["app_user_runtime", "app_system_runtime"])
    for (const fact of ["payment_observations", "external_references"])
      expect(
        runTestSql(
          `SELECT has_table_privilege('${role}','app.${fact}','UPDATE') OR has_table_privilege('${role}','app.${fact}','DELETE')`,
        ),
      ).toBe("f");
  for (const helper of [
    "app_private.claim_inbox(integer)",
    "app_private.resolve_authenticated_webhook_account(text,text,text)",
    "app_private.lock_financial_rows(text,uuid[])",
  ])
    expect(
      runTestSql(
        `SELECT has_function_privilege('public','${helper}','EXECUTE')`,
      ),
    ).toBe("f");
  expect(
    runTestSql(
      "SELECT rolcanlogin OR rolbypassrls OR rolsuper FROM pg_roles WHERE rolname='app_queue_claim'",
    ),
  ).toBe("f");
});

test("account tuple is globally unique and only one account can be active per organization", async () => {
  const f = await externalFinanceFixture(pool),
    b = await externalFinanceFixture(pool),
    original = {
      ...accountFields(),
      provider_key: f.provider.account.providerKey,
      external_account_id: f.provider.account.externalAccountId,
    };
  expect(() =>
    insert("integration_accounts", b.organizationId, original),
  ).toThrow("unique constraint");
  expect(() =>
    insert("integration_accounts", f.organizationId, {
      ...accountFields(),
      status: "ACTIVE",
    }),
  ).toThrow("one_active_psp_per_org");
  expect(
    insert("integration_accounts", f.organizationId, accountFields()),
  ).toMatch(/^[0-9a-f-]{36}$/u);
  for (const fields of [
    { environment: "SANDBOX" },
    { status: "REVOKED", revoked_at: null },
    { connected_at: "infinity" },
  ])
    expect(() =>
      insert("integration_accounts", f.organizationId, {
        ...accountFields(),
        ...fields,
      }),
    ).toThrow("check constraint");
});

test("attempt money, account, receivable and idempotency FKs are enforced; manual payment has no attempt", async () => {
  const f = await externalFinanceFixture(pool),
    b = await externalFinanceFixture(pool),
    d = await obligation(pool, f),
    otherDebt = await obligation(pool, b),
    p = await pay(pool, f),
    fields = attemptFields(f.accountId, d);
  const attempt = insert("payment_attempts", f.organizationId, fields);
  expect(() => insert("payment_attempts", f.organizationId, fields)).toThrow(
    "unique constraint",
  );
  for (const changed of [
    { integration_account_id: b.accountId },
    { receivable_id: otherDebt },
  ])
    expect(() =>
      insert("payment_attempts", f.organizationId, {
        ...attemptFields(f.accountId, d),
        ...changed,
      }),
    ).toThrow("foreign key constraint");
  for (const requested_minor of ["0", "-1", "9000000000000001"])
    expect(() =>
      insert("payment_attempts", f.organizationId, {
        ...attemptFields(f.accountId, d),
        requested_minor,
      }),
    ).toThrow("check constraint");
  expect(
    runTestSql(
      `SELECT attempt_id IS NULL FROM app.payments WHERE id='${p.paymentId}'`,
    ),
  ).toBe("t");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_attempts WHERE id='${attempt}' AND currency='BRL'`,
    ),
  ).toBe("1");
  // Fresh inserts exercise the nullable relationship, without editing an immutable payment.
  expect(() =>
    runTestSql(
      `INSERT INTO app.payments(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,currency,gross_minor,confirmed_at,source,method,payer_name_snapshot,attempt_id) VALUES(gen_random_uuid(),'${b.organizationId}','PROVIDER',gen_random_uuid(),gen_random_uuid(),'${b.customerId}','BRL',10000,now(),'PSP','PIX','Cliente','${attempt}')`,
    ),
  ).toThrow("foreign key constraint");
});

test(
  "all four typed external references reject nonexistent/cross-tenant targets and preserve identity",
  { timeout: 90000 },
  async () => {
    const f = await externalFinanceFixture(pool),
      b = await externalFinanceFixture(pool),
      d = await obligation(pool, f),
      p = await pay(pool, f),
      attempt = await seedAttempt(pool, f, d),
      reversal = await recordEffectiveReversal(pool, {
        ...identity(f),
        ...proof,
        paymentId: p.paymentId,
        amountMinor: "1000",
        kind: "REFUND",
        withdrawals: [],
      }),
      restoration = await restorePayment(pool, {
        ...identity(f),
        ...proof,
        paymentId: p.paymentId,
        reversalId: reversal.entityId,
        amountMinor: "500",
      });
    const targets = [
      { kind: "PAYMENT", column: "payment_id", id: p.paymentId },
      { kind: "ATTEMPT", column: "attempt_id", id: attempt },
      { kind: "REVERSAL", column: "reversal_id", id: reversal.entityId },
      {
        kind: "RESTORATION",
        column: "restoration_id",
        id: restoration.entityId,
      },
    ];
    for (const target of targets) {
      const base: Fields = {
        integration_account_id: f.accountId,
        resource_kind: target.kind,
        external_resource_id: randomUUID(),
        [target.column]: target.id,
      };
      const reference = insert("external_references", f.organizationId, base);
      expect(() =>
        insert("external_references", f.organizationId, base),
      ).toThrow("unique constraint");
      expect(() =>
        insert("external_references", f.organizationId, {
          ...base,
          external_resource_id: randomUUID(),
          [target.column]: randomUUID(),
        }),
      ).toThrow("foreign key constraint");
      expect(() =>
        insert("external_references", b.organizationId, {
          ...base,
          integration_account_id: b.accountId,
          external_resource_id: randomUUID(),
        }),
      ).toThrow("foreign key constraint");
      if (target.kind !== "PAYMENT")
        expect(() =>
          insert("external_references", f.organizationId, {
            ...base,
            external_resource_id: randomUUID(),
          }),
        ).toThrow("unique constraint");
      for (const mutation of [
        `UPDATE app.external_references SET external_resource_id='changed' WHERE id='${reference}'`,
        `DELETE FROM app.external_references WHERE id='${reference}'`,
      ])
        expect(() => runTestSql(mutation)).toThrow("append-only");
    }
    for (const fields of [
      { resource_kind: "ATTEMPT", payment_id: p.paymentId },
      {
        resource_kind: "PAYMENT",
        payment_id: p.paymentId,
        attempt_id: attempt,
      },
      { resource_kind: "PAYMENT" },
    ])
      expect(() =>
        insert("external_references", f.organizationId, {
          integration_account_id: f.accountId,
          external_resource_id: randomUUID(),
          ...fields,
        }),
      ).toThrow("check constraint");
  },
);

test("observation roots/successors, same-payment lineage, shape and immutability are physical guarantees", async () => {
  const f = await externalFinanceFixture(pool),
    b = await externalFinanceFixture(pool),
    p = await pay(pool, f),
    other = await pay(pool, f),
    root = insert(
      "payment_observations",
      f.organizationId,
      observationFields(p.paymentId),
    );
  expect(() =>
    insert(
      "payment_observations",
      f.organizationId,
      observationFields(p.paymentId),
    ),
  ).toThrow("observation_root");
  const successor = insert("payment_observations", f.organizationId, {
    ...observationFields(p.paymentId),
    fee_minor: "300",
    supersedes_id: root,
  });
  expect(() =>
    insert("payment_observations", f.organizationId, {
      ...observationFields(p.paymentId),
      fee_minor: "400",
      supersedes_id: root,
    }),
  ).toThrow("observation_successor");
  expect(() =>
    insert("payment_observations", f.organizationId, {
      ...observationFields(other.paymentId),
      supersedes_id: successor,
    }),
  ).toThrow("foreign key constraint");
  expect(() =>
    insert("payment_observations", f.organizationId, {
      ...observationFields(other.paymentId),
      integration_account_id: b.accountId,
    }),
  ).toThrow("foreign key constraint");
  for (const changed of [
    { fee_minor: null },
    { fee_minor: "-1" },
    { fee_minor: "9000000000000001" },
    { available_at: "2026-09-01T12:00:00Z" },
    { kind: "SETTLEMENT", fee_minor: null, available_at: null },
    { kind: "DISPUTE_OPEN", fee_minor: null },
    {
      kind: "CONFIRMATION_EVIDENCE",
      fee_minor: null,
      dispute_reference: "wrong",
    },
  ])
    expect(() =>
      insert("payment_observations", f.organizationId, {
        ...observationFields(other.paymentId),
        ...changed,
      }),
    ).toThrow("check constraint");
  const dispute = insert("payment_observations", f.organizationId, {
    ...observationFields(other.paymentId),
    kind: "DISPUTE_OPEN",
    fee_minor: null,
    dispute_reference: "dispute-1",
  });
  expect(() =>
    insert("payment_observations", f.organizationId, {
      ...observationFields(other.paymentId),
      kind: "DISPUTE_CLOSED",
      fee_minor: null,
      dispute_reference: "dispute-1",
    }),
  ).toThrow("observation_root");
  insert("payment_observations", f.organizationId, {
    ...observationFields(other.paymentId),
    kind: "DISPUTE_CLOSED",
    fee_minor: null,
    dispute_reference: "dispute-1",
    supersedes_id: dispute,
  });
  for (const mutation of [
    `UPDATE app.payment_observations SET fee_minor=1 WHERE id='${root}'`,
    `DELETE FROM app.payment_observations WHERE id='${root}'`,
  ])
    expect(() => runTestSql(mutation)).toThrow("append-only");
});

test("inbox event identity, account FK, claim shape and reconciliation resolution shape fail closed", async () => {
  const f = await externalFinanceFixture(pool),
    b = await externalFinanceFixture(pool);
  const inbox: Fields = {
    integration_account_id: f.accountId,
    external_event_key: randomUUID(),
    event_type: "CONFIRMED",
    payload_sha256: `\\x${"01".repeat(32)}`,
    minimal_evidence: "{}",
    raw_purge_after: "2026-12-01T12:00:00Z",
  };
  insert("webhook_inbox", f.organizationId, inbox);
  expect(() => insert("webhook_inbox", f.organizationId, inbox)).toThrow(
    "unique constraint",
  );
  expect(() =>
    insert("webhook_inbox", b.organizationId, {
      ...inbox,
      external_event_key: randomUUID(),
    }),
  ).toThrow("foreign key constraint");
  for (const changed of [
    { status: "CLAIMED" },
    { claim_token: randomUUID() },
    { processed_at: "2026-09-01T12:00:00Z" },
    { attempts: "-1" },
    { payload_sha256: "\\x01" },
    { minimal_evidence: "[]" },
  ])
    expect(() =>
      insert("webhook_inbox", f.organizationId, {
        ...inbox,
        external_event_key: randomUUID(),
        ...changed,
      }),
    ).toThrow("check constraint");
  const reconciliation: Fields = {
    integration_account_id: f.accountId,
    external_resource_id: randomUUID(),
    status: "PENDING",
    reason_code: "DUPLICATE_CANDIDATE",
    evidence_summary: "verified pending evidence",
  };
  insert("reconciliation_cases", f.organizationId, reconciliation);
  expect(() =>
    insert("reconciliation_cases", f.organizationId, reconciliation),
  ).toThrow("unique constraint");
  expect(() =>
    insert("reconciliation_cases", b.organizationId, {
      ...reconciliation,
      external_resource_id: randomUUID(),
    }),
  ).toThrow("foreign key constraint");
  expect(() =>
    insert("reconciliation_cases", f.organizationId, {
      ...reconciliation,
      external_resource_id: randomUUID(),
      status: "LINKED",
    }),
  ).toThrow("check constraint");
});
