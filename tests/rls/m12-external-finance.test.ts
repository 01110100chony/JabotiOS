import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { runtimePool } from "../support/outbox";
import { runTestSql } from "../support/postgres";
import {
  externalFinanceFixture,
  seedAttempt,
} from "../support/external-finance";
import { financeMember, financeIdentity as identity } from "../support/finance";
import { obligation, pay } from "../support/corrections";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import {
  connectedAccountMetadata,
  inboxEvidence,
  pendingReconciliation,
  attemptHistory,
} from "../../src/server/finance/external-payment-queries";
import {
  inboxContext,
  readClaimedInbox,
} from "../../src/server/platform/inbox";

const pool = runtimePool("user", 1),
  sys = runtimePool("system", 1),
  pub = runtimePool("public", 1);
afterAll(() => Promise.all([pool.end(), sys.end(), pub.end()]));
const tables = [
  "integration_accounts",
  "payment_attempts",
  "payment_observations",
  "reconciliation_cases",
  "webhook_inbox",
  "external_references",
] as const;
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

async function fixture() {
  const f = await externalFinanceFixture(pool),
    receivableId = await obligation(pool, f),
    attemptId = await seedAttempt(pool, f, receivableId),
    payment = await pay(pool, f),
    inboxId = randomUUID(),
    resource = randomUUID();
  runTestSql(`
    INSERT INTO app.payment_observations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,integration_account_id,kind,observed_at,effective_at,fee_minor,evidence_reference)
    VALUES(gen_random_uuid(),'${f.organizationId}','PROVIDER',gen_random_uuid(),gen_random_uuid(),'${payment.paymentId}','${f.accountId}','FEE_KNOWN',now(),now(),0,'fee-zero');
    INSERT INTO app.external_references(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,resource_kind,external_resource_id,payment_id)
    VALUES(gen_random_uuid(),'${f.organizationId}','PROVIDER',gen_random_uuid(),gen_random_uuid(),'${f.accountId}','PAYMENT','${resource}','${payment.paymentId}');
    INSERT INTO app.reconciliation_cases(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,external_resource_id,status,reason_code,evidence_summary)
    VALUES(gen_random_uuid(),'${f.organizationId}','PROVIDER',gen_random_uuid(),gen_random_uuid(),'${f.accountId}','pending-${resource}','PENDING','DUPLICATE_CANDIDATE','verified minimum evidence');
    INSERT INTO app.webhook_inbox(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,external_event_key,event_type,raw_payload,payload_sha256,minimal_evidence,raw_purge_after)
    VALUES('${inboxId}','${f.organizationId}','PROVIDER',gen_random_uuid(),gen_random_uuid(),'${f.accountId}','${randomUUID()}','OBSERVATION','{"privateMarker":"m12-raw-must-stay-private"}',decode(repeat('01',32),'hex'),'{}',now()+interval '30 days');
  `);
  return {
    ...f,
    receivableId,
    attemptId,
    paymentId: payment.paymentId,
    inboxId,
    resource,
  };
}

test("O/M DTOs expose scoped account/attempt/inbox/case evidence without secret or raw payload", async () => {
  const f = await fixture(),
    manager = financeMember(f.organizationId, "MANAGER"),
    b = await externalFinanceFixture(pool);
  for (const verifiedUserId of [f.userId, manager.userId]) {
    const user = { organizationId: f.organizationId, verifiedUserId };
    const metadata = await connectedAccountMetadata(pool, user),
      inbox = await inboxEvidence(pool, { ...user, inboxId: f.inboxId }),
      attempts = await attemptHistory(pool, {
        ...user,
        receivableId: f.receivableId,
      }),
      cases = await pendingReconciliation(pool, user);
    expect(JSON.stringify(metadata)).toContain(f.accountId);
    expect(JSON.stringify(attempts)).toContain(f.attemptId);
    expect(JSON.stringify(cases)).toContain("DUPLICATE_CANDIDATE");
    expect(JSON.stringify(inbox)).toContain(f.inboxId);
    const serialized = JSON.stringify({ metadata, inbox, attempts, cases });
    for (const privateValue of [
      "secret_locator",
      "secretLocator",
      `test-only/m12/${f.accountId}`,
      "raw_payload",
      "rawPayload",
      "m12-raw-must-stay-private",
    ])
      expect(serialized).not.toContain(privateValue);
  }
  expect(
    await attemptHistory(pool, {
      ...identity(b),
      receivableId: f.receivableId,
    }),
  ).toEqual([]);
  expect(await pendingReconciliation(pool, identity(b))).toEqual([]);
  expect(
    await inboxEvidence(pool, { ...identity(b), inboxId: f.inboxId }),
  ).toBeNull();
});

test("all six new tables deny WORKER, wrong tenant, absent/empty/invalid context and public runtime", async () => {
  const f = await fixture(),
    b = await externalFinanceFixture(pool),
    worker = financeMember(f.organizationId);
  for (const user of [
    { organizationId: f.organizationId, userId: worker.userId },
    { organizationId: b.organizationId, userId: f.userId },
  ])
    await withTransactionContext(
      pool,
      { mode: "USER", ...user, commandName: "AttemptHistory" },
      async (c) => {
        for (const table of tables)
          expect((await c.query(`SELECT id FROM app.${table}`)).rows).toEqual(
            [],
          );
      },
    );
  await expect(
    connectedAccountMetadata(pool, {
      organizationId: f.organizationId,
      verifiedUserId: worker.userId,
    }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    withTransactionContext(
      pool,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: worker.userId,
        commandName: "ObserveFee",
      },
      (c) =>
        c.query(
          "INSERT INTO app.payment_observations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,kind,observed_at,effective_at,fee_minor,evidence_reference) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,'FEE_KNOWN',now(),now(),0,'worker-write-denied')",
          [
            randomUUID(),
            f.organizationId,
            randomUUID(),
            randomUUID(),
            f.paymentId,
          ],
        ),
    ),
  ).rejects.toThrow("row-level security");
  for (const table of tables) {
    expect((await pool.query(`SELECT id FROM app.${table}`)).rows).toEqual([]);
    expect((await sys.query(`SELECT id FROM app.${table}`)).rows).toEqual([]);
    await expect(pub.query(`SELECT id FROM app.${table}`)).rejects.toThrow(
      "permission denied",
    );
  }
  for (const organization of ["", "invalid"]) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.mode','USER',true),set_config('app.organization_id',$1,true),set_config('app.user_id',$2,true),set_config('app.command_name','AttemptHistory',true)",
        [organization, f.userId],
      );
      for (const table of tables)
        expect((await c.query(`SELECT id FROM app.${table}`)).rows).toEqual([]);
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
  }
});

test("single pooled connection clears tenant authority after commit, savepoint and full rollback", async () => {
  const f = await fixture(),
    b = await fixture();
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: f.userId,
      commandName: "AttemptHistory",
    },
    async (c) => {
      expect(
        (await c.query("SELECT id FROM app.payment_attempts")).rows,
      ).toEqual([{ id: f.attemptId }]);
      await c.query("SAVEPOINT before_tenant_switch");
      await c.query("SELECT set_config('app.organization_id',$1,true)", [
        b.organizationId,
      ]);
      expect(
        (await c.query("SELECT id FROM app.payment_attempts")).rows,
      ).toEqual([]);
      await c.query("ROLLBACK TO SAVEPOINT before_tenant_switch");
      expect(
        (await c.query("SELECT id FROM app.payment_attempts")).rows,
      ).toEqual([{ id: f.attemptId }]);
    },
  );
  expect(
    (await pool.query("SELECT id FROM app.payment_attempts")).rows,
  ).toEqual([]);
  await expect(
    withTransactionContext(
      pool,
      {
        mode: "USER",
        organizationId: b.organizationId,
        userId: b.userId,
        commandName: "AttemptHistory",
      },
      async (c) => {
        expect(
          (await c.query("SELECT id FROM app.payment_attempts")).rows,
        ).toEqual([{ id: b.attemptId }]);
        throw Error("M12_ROLLBACK_PROBE");
      },
    ),
  ).rejects.toThrow("M12_ROLLBACK_PROBE");
  for (const table of tables)
    expect((await pool.query(`SELECT id FROM app.${table}`)).rows).toEqual([]);
});

test("suspending membership immediately revokes new finance metadata and all six row sets", async () => {
  const f = await fixture(),
    manager = financeMember(f.organizationId, "MANAGER");
  const user = {
    organizationId: f.organizationId,
    verifiedUserId: manager.userId,
  };
  expect(JSON.stringify(await connectedAccountMetadata(pool, user))).toContain(
    f.accountId,
  );
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${manager.membershipId}'`,
  );
  await expect(connectedAccountMetadata(pool, user)).rejects.toThrow(
    "FORBIDDEN",
  );
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: manager.userId,
      commandName: "AttemptHistory",
    },
    async (c) => {
      for (const table of tables)
        expect((await c.query(`SELECT id FROM app.${table}`)).rows).toEqual([]);
    },
  );
});

test("WEBHOOK_INGEST is limited to authenticated account/inbox and cannot read or insert Finance", async () => {
  const f = await fixture(),
    b = await fixture();
  await withTransactionContext(
    sys,
    {
      mode: "SYSTEM",
      organizationId: f.organizationId,
      systemOperation: "WEBHOOK_INGEST",
      integrationAccountId: f.accountId,
      commandName: "PersistVerifiedWebhook",
    },
    async (c) => {
      expect(
        (await c.query("SELECT id FROM app.integration_accounts")).rows,
      ).toEqual([{ id: f.accountId }]);
      expect((await c.query("SELECT id FROM app.webhook_inbox")).rows).toEqual([
        { id: f.inboxId },
      ]);
      for (const table of [
        "payments",
        "payment_allocations",
        "payment_reversals",
        "payment_restorations",
        "payment_observations",
        "payment_attempts",
        "reconciliation_cases",
        "external_references",
      ])
        expect((await c.query(`SELECT id FROM app.${table}`)).rows).toEqual([]);
      await c.query("SAVEPOINT ingest_denied");
      await expect(
        c.query(
          "INSERT INTO app.payments(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,currency,gross_minor,confirmed_at,source,method,payer_name_snapshot) VALUES($1,$2,'PROVIDER',$3,$4,$5,'BRL',10000,now(),'PSP','PIX','Cliente')",
          [
            randomUUID(),
            f.organizationId,
            randomUUID(),
            randomUUID(),
            f.customerId,
          ],
        ),
      ).rejects.toThrow("row-level security");
      await c.query("ROLLBACK TO SAVEPOINT ingest_denied");
      await c.query("SAVEPOINT wrong_inbox_account");
      await expect(
        c.query(
          "INSERT INTO app.webhook_inbox(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,external_event_key,event_type,payload_sha256,minimal_evidence,raw_purge_after) VALUES($1,$2,'PROVIDER',$3,$4,$5,$6,'CONFIRMATION',decode(repeat('01',32),'hex'),'{}',now()+interval '30 days')",
          [
            randomUUID(),
            b.organizationId,
            randomUUID(),
            randomUUID(),
            b.accountId,
            randomUUID(),
          ],
        ),
      ).rejects.toThrow("row-level security");
      await c.query("ROLLBACK TO SAVEPOINT wrong_inbox_account");
    },
  );
});

test("current durable inbox claim restricts account, payment resource and facts; forged/stale claims expose none", async () => {
  const f = await fixture(),
    b = await fixture(),
    unrelated = await pay(pool, f);
  const otherAccountId = randomUUID();
  runTestSql(`
    INSERT INTO app.integration_accounts(id,organization_id,provenance_source,correlation_id,client_operation_id,environment,provider_key,external_account_id,status,secret_locator,connected_at)
    VALUES('${otherAccountId}','${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'LIVE','fake-m12','${randomUUID()}','DISABLED','test-only/other-account',now());
    INSERT INTO app.external_references(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,resource_kind,external_resource_id,payment_id)
    VALUES(gen_random_uuid(),'${f.organizationId}','PROVIDER',gen_random_uuid(),gen_random_uuid(),'${otherAccountId}','PAYMENT','${f.resource}','${unrelated.paymentId}');
  `);
  const claim = {
    organizationId: f.organizationId,
    id: randomUUID(),
    token: randomUUID(),
    generation: "1",
  };
  const minimal = JSON.stringify({
    kind: "OBSERVATION",
    paymentResourceId: f.resource,
    observationKind: "FEE_KNOWN",
    feeMinor: "0",
    evidenceReference: "verified-scope",
    effectiveAt: new Date().toISOString(),
    attemptId: f.attemptId,
  });
  runTestSql(`
    INSERT INTO app.webhook_inbox(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,external_event_key,event_type,payload_sha256,minimal_evidence,raw_purge_after,status,claim_token,claim_generation,lease_until,attempts)
    VALUES('${claim.id}','${f.organizationId}','PROVIDER',gen_random_uuid(),gen_random_uuid(),'${f.accountId}','${randomUUID()}','OBSERVATION',decode(repeat('01',32),'hex'),${quote(minimal)},now()+interval '30 days','CLAIMED','${claim.token}',1,now()+interval '90 seconds',1);
  `);
  expect((await readClaimedInbox(sys, claim)).id).toBe(claim.id);
  await withTransactionContext(
    sys,
    inboxContext(claim, "ApplyWebhookFacts"),
    async (c) => {
      expect(
        (await c.query("SELECT id FROM app.integration_accounts")).rows,
      ).toEqual([{ id: f.accountId }]);
      expect((await c.query("SELECT id FROM app.payments")).rows).toEqual([
        { id: f.paymentId },
      ]);
      expect(
        (await c.query("SELECT id FROM app.payment_attempts")).rows,
      ).toEqual([{ id: f.attemptId }]);
      expect(
        (
          await c.query(
            "SELECT integration_account_id FROM app.external_references",
          )
        ).rows,
      ).toEqual([{ integration_account_id: f.accountId }]);
      expect(
        (await c.query("SELECT payment_id FROM app.payment_observations")).rows,
      ).toEqual([{ payment_id: f.paymentId }]);
      expect(
        (
          await c.query(
            "SELECT id FROM app.payments WHERE id=ANY($1::uuid[])",
            [[unrelated.paymentId, b.paymentId]],
          )
        ).rows,
      ).toEqual([]);
      expect((await c.query("SELECT id FROM app.webhook_inbox")).rows).toEqual([
        { id: claim.id },
      ]);
      await c.query("SAVEPOINT unrelated_effect");
      await expect(
        c.query(
          "INSERT INTO app.payment_observations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,integration_account_id,kind,observed_at,effective_at,fee_minor,evidence_reference) VALUES($1,$2,'PROVIDER',$3,$4,$5,$6,'FEE_KNOWN',now(),now(),0,'unauthorized-target')",
          [
            randomUUID(),
            f.organizationId,
            randomUUID(),
            claim.token,
            unrelated.paymentId,
            f.accountId,
          ],
        ),
      ).rejects.toThrow("row-level security");
      await c.query("ROLLBACK TO SAVEPOINT unrelated_effect");
    },
  );
  for (const forged of [
    { ...claim, token: randomUUID() },
    { ...claim, generation: "2" },
    { ...claim, organizationId: b.organizationId },
  ]) {
    await expect(readClaimedInbox(sys, forged)).rejects.toThrow(
      "STALE_INBOX_CLAIM",
    );
    await withTransactionContext(
      sys,
      inboxContext(forged, "ApplyWebhookFacts"),
      async (c) => {
        for (const table of [
          "payments",
          "external_references",
          "payment_observations",
          "webhook_inbox",
        ])
          expect((await c.query(`SELECT id FROM app.${table}`)).rows).toEqual(
            [],
          );
      },
    );
  }
});
