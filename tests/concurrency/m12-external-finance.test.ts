import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Pool } from "pg";
import { runtimePool } from "../support/outbox";
import { runTestSql, testDatabaseUrl } from "../support/postgres";
import { financeRace } from "../support/finance-race";
import { FakePaymentProvider } from "../support/fake-payment-provider";
import {
  externalFinanceFixture,
  seedAttempt,
  type ExternalFinanceFixture,
} from "../support/external-finance";
import {
  financeIdentity as identity,
  obligation,
  tuple,
} from "../support/corrections";
import { recordManualPayment } from "../../src/server/finance/payments";
import { recordEffectiveReversal } from "../../src/server/finance/payment-effects";
import { voidDuplicatePayment } from "../../src/server/finance/corrections";
import { resolveCanonicalPayment } from "../../src/server/finance/external-payment-queries";
import {
  confirmExternalPayment,
  observePayment,
} from "../../src/server/finance/external-payments";
import {
  linkVerifiedPayment,
  confirmDistinctPayment,
  bindExternalIdentity,
} from "../../src/server/finance/reconciliation";
import {
  applyWebhookFacts,
  claimInbox,
  finalizeInbox,
  inboxContext,
  persistVerifiedWebhook,
  replayInbox,
  type InboxClaim,
} from "../../src/server/platform/inbox";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import type {
  Confirmation,
  Observation,
  ProviderFact,
  ProviderReversal,
  ProviderRestoration,
} from "../../src/server/finance/payment-provider";

const user = runtimePool("user", 4),
  system = runtimePool("system", 4);
beforeAll(async () => {
  // Prior files may intentionally leave failed fixture messages. Drain them via
  // the runtime finalizer so this file's queue assertions have a fixed boundary.
  for (let batch = 0; batch < 30; batch++) {
    const claims = await claimInbox(system);
    if (!claims.length) return;
    for (const claim of claims)
      await finalizeInbox(system, claim, "PERMANENT", "TEST_QUEUE_DRAIN");
  }
  throw Error("FIXTURE_QUEUE_NOT_DRAINED");
});
afterAll(() => Promise.all([user.end(), system.end()]));

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
function confirmation(
  f: ExternalFinanceFixture,
  fields: Partial<Confirmation> = {},
): Confirmation {
  return {
    kind: "CONFIRMATION",
    paymentResourceId: randomUUID(),
    customerId: f.customerId,
    currency: "BRL",
    grossMinor: "10000",
    confirmedAt: "2026-09-01T12:00:00Z",
    method: "PIX",
    payerName: "Cliente",
    evidenceReference: randomUUID(),
    ...fields,
  };
}
function settlement(fact: Confirmation): Observation {
  return {
    kind: "OBSERVATION",
    paymentResourceId: fact.paymentResourceId,
    observationKind: "SETTLEMENT",
    evidenceReference: randomUUID(),
    effectiveAt: "2026-09-02T12:00:00Z",
    availableAt: "2026-09-03T12:00:00Z",
  };
}
async function persist(f: ExternalFinanceFixture, fact: ProviderFact) {
  const signed = f.provider.sign(fact);
  return persistVerifiedWebhook(
    system,
    f.provider,
    signed.raw,
    signed.signature,
  );
}
async function claimSpecific(id: string): Promise<InboxClaim> {
  for (let batch = 0; batch < 30; batch++) {
    const claims = await claimInbox(system);
    const target = claims.find((claim) => claim.id === id);
    for (const claim of claims)
      if (claim.id !== id)
        await finalizeInbox(system, claim, "PERMANENT", "TEST_QUEUE_DRAIN");
    if (target) return target;
    if (!claims.length) break;
  }
  throw Error("FIXTURE_INBOX_CLAIM_NOT_FOUND");
}
async function deliver(f: ExternalFinanceFixture, fact: ProviderFact) {
  const inbox = await persist(f, fact),
    claim = await claimSpecific(inbox.id),
    result = await applyWebhookFacts(system, claim, f.provider);
  return { inbox, claim, result };
}
function paymentFor(f: ExternalFinanceFixture, resourceId: string): string {
  const id = runTestSql(
    `SELECT payment_id FROM app.external_references WHERE organization_id='${f.organizationId}' AND integration_account_id='${f.accountId}' AND resource_kind='PAYMENT' AND external_resource_id=${quote(resourceId)}`,
  );
  if (!/^[0-9a-f-]{36}$/u.test(id)) throw Error("FIXTURE_PAYMENT_NOT_FOUND");
  return id;
}
function caseFor(f: ExternalFinanceFixture, resourceId: string): string {
  const id = runTestSql(
    `SELECT id FROM app.reconciliation_cases WHERE organization_id='${f.organizationId}' AND integration_account_id='${f.accountId}' AND external_resource_id=${quote(resourceId)}`,
  );
  if (!/^[0-9a-f-]{36}$/u.test(id)) throw Error("FIXTURE_CASE_NOT_FOUND");
  return id;
}
function paymentCount(f: ExternalFinanceFixture): string {
  return runTestSql(
    `SELECT count(*) FROM app.payments WHERE organization_id='${f.organizationId}'`,
  );
}
async function manual(
  f: ExternalFinanceFixture,
  confirmedAt: string,
  grossMinor = "10000",
) {
  return recordManualPayment(user, {
    ...identity(f),
    customerId: f.customerId,
    currency: "BRL",
    grossMinor,
    confirmedAt,
    method: "TRANSFER",
    payerName: "Cliente",
  });
}
async function bindProven(
  f: ExternalFinanceFixture,
  paymentId: string,
  fact: Confirmation,
  provider = f.provider,
  integrationAccountId = f.accountId,
) {
  provider.authorizeProof(
    {
      paymentResourceId: fact.paymentResourceId,
      paymentId,
      decision: "LINKED",
      evidenceReference: fact.evidenceReference,
    },
    fact,
  );
  return bindExternalIdentity(
    user,
    {
      ...identity(f),
      integrationAccountId,
      paymentResourceId: fact.paymentResourceId,
      paymentId,
      evidenceReference: fact.evidenceReference,
    },
    provider,
  );
}
async function candidate() {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f),
    payment = await manual(f, fact.confirmedAt);
  await deliver(f, fact);
  return {
    f,
    fact,
    paymentId: payment.paymentId,
    caseId: caseFor(f, fact.paymentResourceId),
  };
}

test("settlement preceding initial confirmation resolves one payment and OWNER replay applies its evidence", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f),
    settled = await deliver(f, settlement(fact));
  expect(settled.result.outcome).toBe("RECONCILIATION");
  const caseId = caseFor(f, fact.paymentResourceId);
  expect(paymentCount(f)).toBe("0");
  expect((await deliver(f, fact)).result.outcome).toBe("PROCESSED");
  const paymentId = paymentFor(f, fact.paymentResourceId);
  expect(paymentCount(f)).toBe("1");
  expect(
    runTestSql(
      `SELECT status||':'||resolved_payment_id::text FROM app.reconciliation_cases WHERE id='${caseId}'`,
    ),
  ).toBe(`DISTINCT:${paymentId}`);
  await replayInbox(user, {
    ...identity(f),
    inboxId: settled.inbox.id,
    expectedVersion: runTestSql(
      `SELECT version FROM app.webhook_inbox WHERE id='${settled.inbox.id}'`,
    ),
    reason: "Identidade confirmada por evidência autoritativa posterior",
  });
  const replay = await applyWebhookFacts(
    system,
    await claimSpecific(settled.inbox.id),
    f.provider,
  );
  expect(replay.outcome).toBe("PROCESSED");
  expect(paymentCount(f)).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_observations WHERE payment_id='${paymentId}' AND kind='SETTLEMENT'`,
    ),
  ).toBe("1");
  expect(await tuple(user, f, paymentId)).toEqual(["10000", "0", "0", "10000"]);
});

test("attempt identity does not bypass manual duplicate reconciliation or count a second payment", async () => {
  const f = await externalFinanceFixture(user),
    receivableId = await obligation(user, f),
    attemptId = await seedAttempt(user, f, receivableId),
    fact = confirmation(f, { attemptId }),
    payment = await manual(f, fact.confirmedAt),
    applied = await deliver(f, fact);
  expect(applied.result.outcome).toBe("RECONCILIATION");
  expect(paymentCount(f)).toBe("1");
  expect(
    runTestSql(
      `SELECT status||':'||candidate_payment_id::text FROM app.reconciliation_cases WHERE id='${caseFor(f, fact.paymentResourceId)}'`,
    ),
  ).toBe(`PENDING:${payment.paymentId}`);
  expect(
    runTestSql(
      `SELECT status FROM app.payment_attempts WHERE id='${attemptId}'`,
    ),
  ).toBe("EXPIRED");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.external_references WHERE organization_id='${f.organizationId}'`,
    ),
  ).toBe("0");
});

test("manual duplicate matching uses the organization civil day across UTC midnight", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f, { confirmedAt: "2026-09-01T15:00:00Z" }),
    payment = await manual(f, "2026-09-02T01:00:00Z");
  expect(
    runTestSql(
      `SELECT timezone FROM app.organizations WHERE id='${f.organizationId}'`,
    ),
  ).toBe("America/Sao_Paulo");
  expect((await deliver(f, fact)).result.outcome).toBe("RECONCILIATION");
  expect(paymentCount(f)).toBe("1");
  expect(
    runTestSql(
      `SELECT candidate_payment_id FROM app.reconciliation_cases WHERE id='${caseFor(f, fact.paymentResourceId)}'`,
    ),
  ).toBe(payment.paymentId);
});

test("positive LINKED proof may precede the manually recorded confirmation timestamp", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f),
    payment = await manual(f, "2026-09-01T12:05:00Z");
  expect((await deliver(f, fact)).result.outcome).toBe("RECONCILIATION");
  const evidenceReference = randomUUID(),
    caseId = caseFor(f, fact.paymentResourceId);
  f.provider.authorizeProof(
    {
      paymentResourceId: fact.paymentResourceId,
      paymentId: payment.paymentId,
      decision: "LINKED",
      evidenceReference,
    },
    fact,
  );
  await linkVerifiedPayment(
    user,
    {
      ...identity(f),
      caseId,
      expectedVersion: "1",
      paymentId: payment.paymentId,
      evidenceReference,
      resolutionNote: "Comprovante identifica o registro manual existente",
    },
    f.provider,
  );
  expect(paymentFor(f, fact.paymentResourceId)).toBe(payment.paymentId);
  expect(paymentCount(f)).toBe("1");
  expect(
    runTestSql(
      `SELECT status FROM app.reconciliation_cases WHERE id='${caseId}'`,
    ),
  ).toBe("LINKED");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_observations WHERE payment_id='${payment.paymentId}' AND kind='CONFIRMATION_EVIDENCE'`,
    ),
  ).toBe("1");
  expect(await tuple(user, f, payment.paymentId)).toEqual([
    "10000",
    "0",
    "0",
    "10000",
  ]);
});

test("SYSTEM identity inserts reject forged resources and unrelated reversal origins under a current claim", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f);
  await deliver(f, fact);
  const paymentId = paymentFor(f, fact.paymentResourceId),
    unrelated = await manual(f, fact.confirmedAt, "5000"),
    unrelatedReversal = await recordEffectiveReversal(user, {
      ...identity(f),
      paymentId: unrelated.paymentId,
      currency: "BRL",
      amountMinor: "1000",
      kind: "REFUND",
      withdrawals: [],
      evidenceReference: randomUUID(),
      reason: "Estorno de outro pagamento",
    }),
    observedInbox = await persist(f, settlement(fact)),
    observedClaim = await claimSpecific(observedInbox.id);
  await expect(
    withTransactionContext(
      system,
      inboxContext(observedClaim, "ApplyWebhookFacts"),
      (c) =>
        c.query(
          "INSERT INTO app.external_references(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,resource_kind,external_resource_id,payment_id) VALUES($1,$2,'PROVIDER',$3,$4,$5,'PAYMENT',$6,$7)",
          [
            randomUUID(),
            f.organizationId,
            randomUUID(),
            observedClaim.token,
            f.accountId,
            "forged-resource",
            paymentId,
          ],
        ),
    ),
  ).rejects.toThrow("row-level security");
  await applyWebhookFacts(system, observedClaim, f.provider);
  const reversal: ProviderReversal = {
    kind: "REVERSAL",
    paymentResourceId: fact.paymentResourceId,
    resourceId: randomUUID(),
    currency: "BRL",
    amountMinor: "1000",
    reversalKind: "REFUND",
    withdrawals: [],
    effectiveAt: "2026-09-04T12:00:00Z",
    evidenceReference: randomUUID(),
    reason: "Estorno comprovado do recurso autorizado",
  };
  const inbox = await persist(f, reversal),
    claim = await claimSpecific(inbox.id);
  await expect(
    withTransactionContext(
      system,
      inboxContext(claim, "ApplyWebhookFacts"),
      (c) =>
        c.query(
          "INSERT INTO app.external_references(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,resource_kind,external_resource_id,reversal_id) VALUES($1,$2,'PROVIDER',$3,$4,$5,'REVERSAL',$6,$7)",
          [
            randomUUID(),
            f.organizationId,
            randomUUID(),
            claim.token,
            f.accountId,
            reversal.resourceId,
            unrelatedReversal.entityId,
          ],
        ),
    ),
  ).rejects.toThrow("row-level security");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.external_references WHERE external_resource_id IN ('forged-resource',${quote(reversal.resourceId)}) AND organization_id='${f.organizationId}'`,
    ),
  ).toBe("0");
  await applyWebhookFacts(system, claim, f.provider);
  expect(await tuple(user, f, paymentId)).toEqual([
    "10000",
    "1000",
    "0",
    "9000",
  ]);
  expect(await tuple(user, f, unrelated.paymentId)).toEqual([
    "5000",
    "1000",
    "0",
    "4000",
  ]);
});

test("two real blocked confirmations resolve one canonical payment and one semantic confirmation", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f),
    results = await financeRace(
      f,
      (pool) =>
        confirmExternalPayment(
          pool,
          { ...identity(f), integrationAccountId: f.accountId, fact },
          f.provider,
        ),
      (pool) =>
        confirmExternalPayment(
          pool,
          { ...identity(f), integrationAccountId: f.accountId, fact },
          f.provider,
        ),
    ),
    ids = results.flatMap((result) =>
      result.status === "fulfilled" ? [result.value.entityId] : [],
    );
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
  expect(paymentCount(f)).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.external_references WHERE organization_id='${f.organizationId}' AND resource_kind='PAYMENT'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_observations WHERE organization_id='${f.organizationId}' AND kind='CONFIRMATION_EVIDENCE'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE organization_id='${f.organizationId}' AND source='EXTERNAL_PAYMENT_CONFIRMED'`,
    ),
  ).toBe("1");
});

test("concurrent LINKED and DISTINCT proof decisions resolve a case once without loser effects", async () => {
  const c = await candidate(),
    linked = {
      ...identity(c.f),
      caseId: c.caseId,
      expectedVersion: "1",
      paymentId: c.paymentId,
      evidenceReference: randomUUID(),
      resolutionNote: "Prova positiva do pagamento manual",
    },
    distinct = {
      ...identity(c.f),
      caseId: c.caseId,
      expectedVersion: "1",
      paymentId: c.paymentId,
      evidenceReference: randomUUID(),
      resolutionNote: "Prova positiva de transferência distinta",
    };
  for (const [input, decision] of [
    [linked, "LINKED"],
    [distinct, "DISTINCT"],
  ] as const)
    c.f.provider.authorizeProof(
      {
        paymentResourceId: c.fact.paymentResourceId,
        paymentId: c.paymentId,
        decision,
        evidenceReference: input.evidenceReference,
      },
      c.fact,
    );
  const results = await financeRace(
    c.f,
    (pool) => linkVerifiedPayment(pool, linked, c.f.provider),
    (pool) => confirmDistinctPayment(pool, distinct, c.f.provider),
  );
  expect(
    results.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toHaveLength(
    1,
  );
  const rejected = results.find((result) => result.status === "rejected");
  if (rejected?.status !== "rejected")
    throw Error("FIXTURE_RACE_LOSER_MISSING");
  expect(rejected.reason).toMatchObject({ code: "STALE_VERSION" });
  const status = runTestSql(
      `SELECT status FROM app.reconciliation_cases WHERE id='${c.caseId}'`,
    ),
    resolvedId = paymentFor(c.f, c.fact.paymentResourceId),
    loser = status === "LINKED" ? distinct : linked;
  expect(["LINKED", "DISTINCT"]).toContain(status);
  expect(paymentCount(c.f)).toBe(status === "LINKED" ? "1" : "2");
  expect(resolvedId === c.paymentId).toBe(status === "LINKED");
  expect(
    runTestSql(
      `SELECT version FROM app.reconciliation_cases WHERE id='${c.caseId}'`,
    ),
  ).toBe("2");
  expect(
    runTestSql(
      `SELECT (SELECT count(*) FROM app.audit_events WHERE client_operation_id='${loser.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${loser.clientOperationId}')+(SELECT count(*) FROM app.payments WHERE client_operation_id='${loser.clientOperationId}')`,
    ),
  ).toBe("0");
  expect(await tuple(user, c.f, c.paymentId)).toEqual([
    "10000",
    "0",
    "0",
    "10000",
  ]);
});

test("two superseding observations of the same current head produce one successor without a fork", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f);
  await confirmExternalPayment(
    user,
    { ...identity(f), integrationAccountId: f.accountId, fact },
    f.provider,
  );
  const paymentId = paymentFor(f, fact.paymentResourceId),
    root: Observation = {
      kind: "OBSERVATION",
      paymentResourceId: fact.paymentResourceId,
      observationKind: "FEE_KNOWN",
      effectiveAt: "2026-09-02T12:00:00Z",
      feeMinor: "0",
      evidenceReference: randomUUID(),
    };
  await observePayment(
    user,
    { ...identity(f), integrationAccountId: f.accountId, fact: root },
    f.provider,
  );
  const first: Observation = {
      ...root,
      feeMinor: "100",
      evidenceReference: randomUUID(),
      supersedesEvidence: root.evidenceReference,
      effectiveAt: "2026-09-03T12:00:00Z",
    },
    second: Observation = {
      ...root,
      feeMinor: "200",
      evidenceReference: randomUUID(),
      supersedesEvidence: root.evidenceReference,
      effectiveAt: "2026-09-04T12:00:00Z",
    },
    observe = (pool: Pool, next: Observation) =>
      observePayment(
        pool,
        { ...identity(f), integrationAccountId: f.accountId, fact: next },
        f.provider,
      ),
    results = await financeRace(
      f,
      (pool) => observe(pool, first),
      (pool) => observe(pool, second),
    );
  expect(
    results.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toHaveLength(
    1,
  );
  const rejected = results.find((result) => result.status === "rejected");
  if (rejected?.status !== "rejected")
    throw Error("FIXTURE_RACE_LOSER_MISSING");
  expect(rejected.reason).toMatchObject({ code: "STALE_OBSERVATION_HEAD" });
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_observations WHERE payment_id='${paymentId}' AND kind='FEE_KNOWN'`,
    ),
  ).toBe("2");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_observations WHERE payment_id='${paymentId}' AND supersedes_id=(SELECT id FROM app.payment_observations WHERE payment_id='${paymentId}' AND evidence_reference=${quote(root.evidenceReference)})`,
    ),
  ).toBe("1");
  expect(["100", "200"]).toContain(
    runTestSql(
      `SELECT fee_minor FROM app_read.current_payment_observations WHERE payment_id='${paymentId}' AND kind='FEE_KNOWN'`,
    ),
  );
  expect(await tuple(user, f, paymentId)).toEqual(["10000", "0", "0", "10000"]);
});

test("failure at the final inbox update rolls back payment, identity, observation, audit and receipt atomically", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f),
    inbox = await persist(f, fact),
    claim = await claimSpecific(inbox.id),
    suffix = randomUUID().replaceAll("-", ""),
    functionName = `m12_finalization_fault_${suffix}`,
    triggerName = `zz_m12_finalization_fault_${suffix}`;
  runTestSql(`
    CREATE FUNCTION app_private.${functionName}() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $fault$
    BEGIN
      IF NEW.id='${claim.id}'::uuid AND NEW.status='PROCESSED' THEN
        RAISE EXCEPTION 'M12_FINALIZATION_FAULT';
      END IF;
      RETURN NEW;
    END $fault$;
    CREATE TRIGGER ${triggerName} BEFORE UPDATE ON app.webhook_inbox FOR EACH ROW EXECUTE FUNCTION app_private.${functionName}();
  `);
  try {
    await expect(applyWebhookFacts(system, claim, f.provider)).rejects.toThrow(
      "M12_FINALIZATION_FAULT",
    );
    expect(paymentCount(f)).toBe("0");
    expect(
      runTestSql(
        `SELECT (SELECT count(*) FROM app.external_references WHERE organization_id='${f.organizationId}')+(SELECT count(*) FROM app.payment_observations WHERE organization_id='${f.organizationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${claim.token}' AND command_name='ApplyWebhookFacts')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${claim.token}' AND command_name='ApplyWebhookFacts')`,
      ),
    ).toBe("0");
    expect(
      runTestSql(
        `SELECT status||':'||claim_token::text||':'||claim_generation FROM app.webhook_inbox WHERE id='${claim.id}'`,
      ),
    ).toBe(`CLAIMED:${claim.token}:${claim.generation}`);
  } finally {
    runTestSql(
      `DROP TRIGGER IF EXISTS ${triggerName} ON app.webhook_inbox; DROP FUNCTION IF EXISTS app_private.${functionName}();`,
    );
  }
  expect((await applyWebhookFacts(system, claim, f.provider)).outcome).toBe(
    "PROCESSED",
  );
  expect(paymentCount(f)).toBe("1");
  expect(await tuple(user, f, paymentFor(f, fact.paymentResourceId))).toEqual([
    "10000",
    "0",
    "0",
    "10000",
  ]);
});

test("two independent simultaneous inbox claimers skip a locked row and claim every remaining message once", async () => {
  const f = await externalFinanceFixture(user),
    inboxes: Array<Awaited<ReturnType<typeof persist>>> = [];
  for (let n = 0; n < 5; n++) inboxes.push(await persist(f, confirmation(f)));
  const firstInbox = inboxes.at(0);
  if (!firstInbox) throw Error("FIXTURE_INBOX_CLAIM_NOT_FOUND");
  const blockerPool = new Pool({
      connectionString: testDatabaseUrl("jabotios_test"),
      max: 1,
    }),
    first = runtimePool("system", 1),
    second = runtimePool("system", 1),
    blocker = await blockerPool.connect(),
    blockedId = firstInbox.id,
    expectedIds = new Set(inboxes.slice(1).map((inbox) => inbox.id)),
    claims: InboxClaim[] = [];
  try {
    await blocker.query("BEGIN");
    const locked = await blocker.query<{ id: string }>(
      "SELECT id FROM app.webhook_inbox WHERE organization_id=$1 AND id=$2 FOR UPDATE",
      [f.organizationId, blockedId],
    );
    expect(locked.rows.map((row) => row.id)).toEqual([blockedId]);
    const seen = new Set<string>();
    // The queue is global: older fixtures can become due while this file runs.
    // Finalize those claims and continue until all four local rows are claimed.
    for (let batch = 0; batch < 30 && claims.length < 4; batch++) {
      const round = (
        await Promise.all([claimInbox(first, 2), claimInbox(second, 2)])
      ).flat();
      if (!round.length) break;
      for (const claim of round) {
        expect(seen.has(claim.id)).toBe(false);
        seen.add(claim.id);
        expect(claim.id).not.toBe(blockedId);
        if (expectedIds.has(claim.id)) claims.push(claim);
        else
          await finalizeInbox(system, claim, "PERMANENT", "TEST_QUEUE_DRAIN");
      }
    }
    expect(new Set(claims.map((claim) => claim.id))).toEqual(expectedIds);
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
    await Promise.all([blockerPool.end(), first.end(), second.end()]);
  }
  claims.push(await claimSpecific(blockedId));
  for (const claim of claims)
    await applyWebhookFacts(system, claim, f.provider);
  expect(paymentCount(f)).toBe("5");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.webhook_inbox WHERE organization_id='${f.organizationId}' AND status='PROCESSED' AND attempts=1 AND claim_generation=1`,
    ),
  ).toBe("5");
});

test("a proven duplicate preserves its external reference while later fee and refund resolve the canonical payment", async () => {
  // 04 FIN-08: VOID_DUPLICATE keeps historical identities immutable, resolves
  // their proven alias to the canonical record, and forbids new invalid aliases.
  const f = await externalFinanceFixture(user),
    fact = confirmation(f),
    canonical = await manual(f, fact.confirmedAt),
    duplicate = await manual(f, fact.confirmedAt),
    evidenceReference = randomUUID();
  f.provider.authorizeProof(
    {
      paymentResourceId: fact.paymentResourceId,
      paymentId: duplicate.paymentId,
      decision: "LINKED",
      evidenceReference,
    },
    fact,
  );
  await bindExternalIdentity(
    user,
    {
      ...identity(f),
      integrationAccountId: f.accountId,
      paymentResourceId: fact.paymentResourceId,
      paymentId: duplicate.paymentId,
      evidenceReference,
    },
    f.provider,
  );
  await voidDuplicatePayment(user, {
    ...identity(f),
    kind: "VOID_DUPLICATE",
    paymentId: duplicate.paymentId,
    canonicalPaymentId: canonical.paymentId,
    currency: "BRL",
    amountMinor: "10000",
    reason: "Comprovante identifica o segundo registro do mesmo recebimento",
    evidenceReference: randomUUID(),
  });
  expect(paymentFor(f, fact.paymentResourceId)).toBe(duplicate.paymentId);
  expect(
    await resolveCanonicalPayment(user, {
      ...identity(f),
      integrationAccountId: f.accountId,
      resourceId: fact.paymentResourceId,
    }),
  ).toEqual({
    payment_id: duplicate.paymentId,
    canonical_payment_id: canonical.paymentId,
  });
  const fee: Observation = {
    kind: "OBSERVATION",
    paymentResourceId: fact.paymentResourceId,
    observationKind: "FEE_KNOWN",
    feeMinor: "200",
    effectiveAt: new Date().toISOString(),
    evidenceReference: randomUUID(),
  };
  expect((await deliver(f, fee)).result.outcome).toBe("PROCESSED");
  const refund: ProviderReversal = {
    kind: "REVERSAL",
    paymentResourceId: fact.paymentResourceId,
    resourceId: randomUUID(),
    currency: "BRL",
    amountMinor: "3000",
    effectiveAt: new Date().toISOString(),
    reversalKind: "REFUND",
    evidenceReference: randomUUID(),
    reason: "Devolução efetiva comprovada após correção do registro duplicado",
    withdrawals: [],
  };
  expect((await deliver(f, refund)).result.outcome).toBe("PROCESSED");
  expect(await tuple(user, f, canonical.paymentId)).toEqual([
    "10000",
    "3000",
    "0",
    "7000",
  ]);
  expect(await tuple(user, f, duplicate.paymentId)).toEqual([
    "0",
    "0",
    "0",
    "0",
  ]);
  expect(paymentCount(f)).toBe("2");
  expect(paymentFor(f, fact.paymentResourceId)).toBe(duplicate.paymentId);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_observations WHERE payment_id='${canonical.paymentId}' AND kind='FEE_KNOWN' AND fee_minor=200`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_observations WHERE payment_id='${duplicate.paymentId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_reversals WHERE payment_id='${canonical.paymentId}' AND amount_minor=3000`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_reversals WHERE payment_id='${duplicate.paymentId}'`,
    ),
  ).toBe("0");
  const invalidResourceId = randomUUID(),
    invalidEvidenceReference = randomUUID(),
    invalidProof: Confirmation = {
      ...fact,
      paymentResourceId: invalidResourceId,
      evidenceReference: invalidEvidenceReference,
    };
  f.provider.authorizeProof(
    {
      paymentResourceId: invalidResourceId,
      paymentId: duplicate.paymentId,
      decision: "LINKED",
      evidenceReference: invalidEvidenceReference,
    },
    invalidProof,
  );
  await expect(
    bindExternalIdentity(
      user,
      {
        ...identity(f),
        integrationAccountId: f.accountId,
        paymentResourceId: invalidResourceId,
        paymentId: duplicate.paymentId,
        evidenceReference: invalidEvidenceReference,
      },
      f.provider,
    ),
  ).rejects.toThrow("PAYMENT_INVALIDATED");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.external_references WHERE organization_id='${f.organizationId}' AND resource_kind='PAYMENT'`,
    ),
  ).toBe("1");
});

test("VOID_DUPLICATE rejects individually proven identities from different same-tenant accounts and environments atomically", async () => {
  const f = await externalFinanceFixture(user),
    canonicalFact = confirmation(f),
    duplicateFact = confirmation(f),
    canonical = await manual(f, canonicalFact.confirmedAt),
    duplicate = await manual(f, duplicateFact.confirmedAt),
    otherAccountId = randomUUID(),
    otherProvider = new FakePaymentProvider({
      environment: "TEST",
      providerKey: f.provider.account.providerKey,
      externalAccountId: randomUUID(),
    });
  // A disabled TEST account is a valid historical account, independently
  // authenticated by its adapter; it must not alias the LIVE account's money.
  runTestSql(
    `INSERT INTO app.integration_accounts(id,organization_id,provenance_source,correlation_id,client_operation_id,environment,provider_key,external_account_id,status,secret_locator,connected_at) VALUES('${otherAccountId}','${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'TEST',${quote(otherProvider.account.providerKey)},${quote(otherProvider.account.externalAccountId)},'DISABLED','test-only/m12-alias-other-account',clock_timestamp())`,
  );
  await bindProven(f, canonical.paymentId, canonicalFact);
  await bindProven(
    f,
    duplicate.paymentId,
    duplicateFact,
    otherProvider,
    otherAccountId,
  );
  const correction = {
    ...identity(f),
    kind: "VOID_DUPLICATE" as const,
    paymentId: duplicate.paymentId,
    canonicalPaymentId: canonical.paymentId,
    currency: "BRL",
    amountMinor: "10000",
    reason: "Tentativa de unir registros de contas diferentes",
    evidenceReference: randomUUID(),
  };
  await expect(voidDuplicatePayment(user, correction)).rejects.toThrow(
    "ACCOUNT_IDENTITY_MISMATCH",
  );
  expect(paymentFor(f, canonicalFact.paymentResourceId)).toBe(
    canonical.paymentId,
  );
  expect(
    runTestSql(
      `SELECT payment_id FROM app.external_references WHERE organization_id='${f.organizationId}' AND integration_account_id='${otherAccountId}' AND resource_kind='PAYMENT' AND external_resource_id=${quote(duplicateFact.paymentResourceId)}`,
    ),
  ).toBe(duplicate.paymentId);
  for (const paymentId of [canonical.paymentId, duplicate.paymentId])
    expect(await tuple(user, f, paymentId)).toEqual([
      "10000",
      "0",
      "0",
      "10000",
    ]);
  expect(paymentCount(f)).toBe("2");
  expect(
    runTestSql(
      `SELECT (SELECT count(*) FROM app.financial_corrections WHERE organization_id='${f.organizationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${correction.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${correction.clientOperationId}')`,
    ),
  ).toBe("0");
});

test("VOID_DUPLICATE rejects an externally proven 5000 source alias to a 10000 canonical payment without changing either record", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f, { grossMinor: "5000" }),
    canonical = await manual(f, fact.confirmedAt),
    duplicate = await manual(f, fact.confirmedAt, "5000");
  await bindProven(f, duplicate.paymentId, fact);
  const correction = {
    ...identity(f),
    kind: "VOID_DUPLICATE" as const,
    paymentId: duplicate.paymentId,
    canonicalPaymentId: canonical.paymentId,
    currency: "BRL",
    amountMinor: "5000",
    reason: "Tentativa de unir principal externo de valor divergente",
    evidenceReference: randomUUID(),
  };
  await expect(voidDuplicatePayment(user, correction)).rejects.toThrow(
    "EXTERNAL_IDENTITY_CONFLICT",
  );
  expect(paymentFor(f, fact.paymentResourceId)).toBe(duplicate.paymentId);
  expect(
    await resolveCanonicalPayment(user, {
      ...identity(f),
      integrationAccountId: f.accountId,
      resourceId: fact.paymentResourceId,
    }),
  ).toEqual({
    payment_id: duplicate.paymentId,
    canonical_payment_id: duplicate.paymentId,
  });
  expect(await tuple(user, f, canonical.paymentId)).toEqual([
    "10000",
    "0",
    "0",
    "10000",
  ]);
  expect(await tuple(user, f, duplicate.paymentId)).toEqual([
    "5000",
    "0",
    "0",
    "5000",
  ]);
  expect(paymentCount(f)).toBe("2");
  expect(
    runTestSql(
      `SELECT (SELECT count(*) FROM app.financial_corrections WHERE organization_id='${f.organizationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${correction.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${correction.clientOperationId}')`,
    ),
  ).toBe("0");
});

test("restoration received before its reversal resolves its pending case when OWNER replay applies the proven effect", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f);
  await deliver(f, fact);
  const paymentId = paymentFor(f, fact.paymentResourceId),
    reversalResourceId = randomUUID(),
    restoration: ProviderRestoration = {
      kind: "RESTORATION",
      paymentResourceId: fact.paymentResourceId,
      resourceId: randomUUID(),
      reversalResourceId,
      currency: "BRL",
      amountMinor: "3000",
      effectiveAt: "2026-09-04T12:00:00Z",
      evidenceReference: randomUUID(),
      reason: "Restauração comprovada recebida antes da evidência da reversão",
    },
    deferred = await deliver(f, restoration),
    caseId = caseFor(f, fact.paymentResourceId);
  expect(deferred.result.outcome).toBe("RECONCILIATION");
  expect(
    runTestSql(
      `SELECT status||':'||reason_code FROM app.reconciliation_cases WHERE id='${caseId}'`,
    ),
  ).toBe("PENDING:REVERSAL_IDENTITY_UNRESOLVED");
  expect(await tuple(user, f, paymentId)).toEqual(["10000", "0", "0", "10000"]);
  const reversal: ProviderReversal = {
    kind: "REVERSAL",
    paymentResourceId: fact.paymentResourceId,
    resourceId: reversalResourceId,
    currency: "BRL",
    amountMinor: "3000",
    effectiveAt: "2026-09-03T12:00:00Z",
    reversalKind: "REFUND",
    evidenceReference: randomUUID(),
    reason: "Evidência autoritativa da reversão original",
    withdrawals: [],
  };
  expect((await deliver(f, reversal)).result.outcome).toBe("PROCESSED");
  expect(await tuple(user, f, paymentId)).toEqual([
    "10000",
    "3000",
    "0",
    "7000",
  ]);
  await replayInbox(user, {
    ...identity(f),
    inboxId: deferred.inbox.id,
    expectedVersion: runTestSql(
      `SELECT version FROM app.webhook_inbox WHERE id='${deferred.inbox.id}'`,
    ),
    reason: "A identidade da reversão original foi comprovada",
  });
  const current = await claimSpecific(deferred.inbox.id),
    applied = await applyWebhookFacts(system, current, f.provider);
  expect(applied.outcome).toBe("PROCESSED");
  expect((await applyWebhookFacts(system, current, f.provider)).replayed).toBe(
    true,
  );
  expect(
    runTestSql(
      `SELECT status||':'||resolved_payment_id::text FROM app.reconciliation_cases WHERE id='${caseId}'`,
    ),
  ).toBe(`DISTINCT:${paymentId}`);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.reconciliation_cases WHERE organization_id='${f.organizationId}' AND status='PENDING'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_restorations WHERE payment_id='${paymentId}' AND amount_minor=3000`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_reversals WHERE payment_id='${paymentId}' AND amount_minor=3000`,
    ),
  ).toBe("1");
  expect(await tuple(user, f, paymentId)).toEqual(["10000", "0", "0", "10000"]);
  expect(paymentCount(f)).toBe("1");
});
