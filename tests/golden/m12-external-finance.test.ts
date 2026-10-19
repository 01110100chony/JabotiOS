import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { runTestSql } from "../support/postgres";
import {
  externalFinanceFixture,
  seedAttempt,
  type ExternalFinanceFixture,
} from "../support/external-finance";
import {
  financeIdentity as identity,
  manualObligation,
} from "../support/finance";
import { tuple, debt } from "../support/corrections";
import { issueReceivable } from "../../src/server/finance/receivables";
import {
  allocatePayment,
  recordManualPayment,
} from "../../src/server/finance/payments";
import { canonicalPayments } from "../../src/server/finance/payment-queries";
import { confirmExternalPayment } from "../../src/server/finance/external-payments";
import { feeCoverage } from "../../src/server/finance/external-payment-queries";
import {
  linkVerifiedPayment,
  confirmDistinctPayment,
} from "../../src/server/finance/reconciliation";
import {
  persistVerifiedWebhook,
  claimInbox,
  applyWebhookFacts,
  finalizeInbox,
} from "../../src/server/platform/inbox";
import type {
  Confirmation,
  Observation,
  ProviderFact,
  ProviderReversal,
} from "../../src/server/finance/payment-provider";

const user = runtimePool("user", 8);
const system = runtimePool("system", 8);
afterAll(async () => {
  await Promise.all([user.end(), system.end()]);
});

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
function observation(
  fact: Confirmation,
  fields: Partial<Observation> = {},
): Observation {
  return {
    kind: "OBSERVATION",
    paymentResourceId: fact.paymentResourceId,
    observationKind: "SETTLEMENT",
    effectiveAt: "2026-09-02T12:00:00Z",
    availableAt: "2026-09-03T12:00:00Z",
    evidenceReference: randomUUID(),
    ...fields,
  };
}
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const now = () =>
  runTestSql(
    `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
  );
const paymentFor = (f: ExternalFinanceFixture, resourceId: string) => {
  const id = runTestSql(
    `SELECT payment_id FROM app.external_references WHERE organization_id='${f.organizationId}' AND integration_account_id='${f.accountId}' AND resource_kind='PAYMENT' AND external_resource_id=${quote(resourceId)}`,
  );
  if (!/^[0-9a-f-]{36}$/u.test(id)) throw Error("FIXTURE_PAYMENT_NOT_FOUND");
  return id;
};
const caseFor = (f: ExternalFinanceFixture, resourceId: string) => {
  const id = runTestSql(
    `SELECT id FROM app.reconciliation_cases WHERE organization_id='${f.organizationId}' AND integration_account_id='${f.accountId}' AND external_resource_id=${quote(resourceId)}`,
  );
  if (!/^[0-9a-f-]{36}$/u.test(id)) throw Error("FIXTURE_CASE_NOT_FOUND");
  return id;
};
const countAudit = (f: ExternalFinanceFixture, source: string) =>
  runTestSql(
    `SELECT count(*) FROM app.audit_events WHERE organization_id='${f.organizationId}' AND source=${quote(source)}`,
  );
const counts = (f: ExternalFinanceFixture) =>
  runTestSql(
    `SELECT concat_ws(',',(SELECT count(*) FROM app.payments WHERE organization_id='${f.organizationId}'),(SELECT count(*) FROM app.payment_allocations WHERE organization_id='${f.organizationId}'),(SELECT count(*) FROM app.payment_reversals WHERE organization_id='${f.organizationId}'),(SELECT count(*) FROM app.allocation_reversals WHERE organization_id='${f.organizationId}'))`,
  );
async function claimSpecific(id: string) {
  // Earlier suites intentionally leave queue fixtures. Use real bounded claims
  // and finalization, rather than assuming this delivery is in the first batch.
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
async function persist(
  f: ExternalFinanceFixture,
  fact: ProviderFact,
  eventKey: string = randomUUID(),
) {
  const signed = f.provider.sign(fact, eventKey);
  return persistVerifiedWebhook(
    system,
    f.provider,
    signed.raw,
    signed.signature,
  );
}
async function deliver(
  f: ExternalFinanceFixture,
  fact: ProviderFact,
  eventKey: string = randomUUID(),
) {
  const inbox = await persist(f, fact, eventKey);
  const claim = await claimSpecific(inbox.id);
  const result = await applyWebhookFacts(system, claim, f.provider);
  return { inbox, claim, result };
}
async function paid(f: ExternalFinanceFixture) {
  const receivableId = (await issueReceivable(user, manualObligation(f)))
    .entityId;
  const fact = confirmation(f);
  await deliver(f, fact);
  const paymentId = paymentFor(f, fact.paymentResourceId);
  const allocation = await allocatePayment(user, {
    ...identity(f),
    paymentId,
    currency: "BRL",
    allocations: [{ receivableId, amountMinor: "10000" }],
  });
  const allocationId = allocation.allocationIds[0];
  if (!allocationId) throw Error("FIXTURE_ALLOCATION_NOT_FOUND");
  return { receivableId, paymentId, allocationId, fact };
}
async function candidate() {
  const f = await externalFinanceFixture(user);
  const fact = confirmation(f);
  const manual = await recordManualPayment(user, {
    ...identity(f),
    customerId: f.customerId,
    currency: "BRL",
    grossMinor: "10000",
    confirmedAt: fact.confirmedAt,
    method: "TRANSFER",
    payerName: "Cliente",
  });
  const delivery = await deliver(f, fact);
  return {
    f,
    fact,
    paymentId: manual.paymentId,
    caseId: caseFor(f, fact.paymentResourceId),
    delivery,
  };
}

test("FG-008 duplicate authenticated delivery persists once and applies one economic payment", async () => {
  const f = await externalFinanceFixture(user);
  const fact = confirmation(f);
  const signed = f.provider.sign(fact, "confirmed-e1");
  await expect(
    persistVerifiedWebhook(system, f.provider, signed.raw, "invalid"),
  ).rejects.toThrow("INVALID_WEBHOOK_SIGNATURE");
  const persisted = await Promise.all([
    persistVerifiedWebhook(system, f.provider, signed.raw, signed.signature),
    persistVerifiedWebhook(system, f.provider, signed.raw, signed.signature),
  ]);
  const first = persisted[0];
  if (!first) throw Error("FIXTURE_INBOX_NOT_FOUND");
  expect(persisted.map((row) => row.id)).toEqual([first.id, first.id]);
  expect(persisted.map((row) => row.duplicate).sort()).toEqual([false, true]);
  expect(counts(f)).toBe("0,0,0,0");
  const claim = await claimSpecific(first.id);
  const applied = await applyWebhookFacts(system, claim, f.provider);
  expect(applied.outcome).toBe("PROCESSED");
  expect(await applyWebhookFacts(system, claim, f.provider)).toEqual({
    ...applied,
    replayed: true,
  });
  const paymentId = paymentFor(f, fact.paymentResourceId);
  expect(await tuple(user, f, paymentId)).toEqual(["10000", "0", "0", "10000"]);
  expect(counts(f)).toBe("1,0,0,0");
  expect(
    runTestSql(
      `SELECT count(*)||':'||min(status) FROM app.webhook_inbox WHERE organization_id='${f.organizationId}'`,
    ),
  ).toBe("1:PROCESSED");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.external_references WHERE organization_id='${f.organizationId}' AND resource_kind='PAYMENT'`,
    ),
  ).toBe("1");
  expect(countAudit(f, "EXTERNAL_PAYMENT_CONFIRMED")).toBe("1");
});

test("FG-009 different settlement event resolves the same payment without a second receipt of money", async () => {
  const f = await externalFinanceFixture(user);
  const fact = confirmation(f);
  await deliver(f, fact, "confirmed-e1");
  const settled = observation(fact);
  const delivered = await deliver(f, settled, "settled-e2");
  expect(delivered.result.outcome).toBe("PROCESSED");
  expect((await persist(f, settled, "settled-e2")).duplicate).toBe(true);
  expect(
    (await applyWebhookFacts(system, delivered.claim, f.provider)).replayed,
  ).toBe(true);
  const paymentId = paymentFor(f, fact.paymentResourceId);
  expect(await tuple(user, f, paymentId)).toEqual(["10000", "0", "0", "10000"]);
  expect(counts(f)).toBe("1,0,0,0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.webhook_inbox WHERE organization_id='${f.organizationId}' AND status='PROCESSED'`,
    ),
  ).toBe("2");
  expect(
    runTestSql(
      `SELECT count(*)||':'||bool_and(available_at='2026-09-03T12:00:00Z') FROM app.payment_observations WHERE payment_id='${paymentId}' AND kind='SETTLEMENT'`,
    ),
  ).toBe("1:true");
  expect(countAudit(f, "SETTLEMENT_OBSERVED")).toBe("1");
});

test("FG-010 late old confirmation cannot erase a completed refund or recreate allocations", async () => {
  const f = await externalFinanceFixture(user);
  const p = await paid(f);
  const reversal: ProviderReversal = {
    kind: "REVERSAL",
    paymentResourceId: p.fact.paymentResourceId,
    resourceId: randomUUID(),
    currency: "BRL",
    amountMinor: "10000",
    effectiveAt: now(),
    reversalKind: "REFUND",
    evidenceReference: randomUUID(),
    reason: "Refund comprovado",
    withdrawals: [{ allocationId: p.allocationId, amountMinor: "10000" }],
  };
  await deliver(f, reversal);
  const old = { ...p.fact, evidenceReference: "old-confirmation-evidence" };
  f.provider.overrideAuthoritative(old, {
    ...p.fact,
    evidenceReference: "authoritative-after-refund",
  });
  const result = await deliver(f, old);
  expect(result.result.outcome).toBe("PROCESSED");
  expect(await tuple(user, f, p.paymentId)).toEqual([
    "10000",
    "10000",
    "0",
    "0",
  ]);
  expect(await debt(user, f, p.receivableId)).toMatchObject({
    outstanding_minor: "10000",
    status: "OPEN",
  });
  expect(counts(f)).toBe("1,1,1,1");
  expect(
    runTestSql(
      `SELECT status FROM app_read.payment_balances WHERE payment_id='${p.paymentId}'`,
    ),
  ).toBe("REVERSED");
  expect(countAudit(f, "STALE_EVENT_IGNORED")).toBe("1");
});

test("FG-011 manual match heuristic opens one pending case without merging or counting new money", async () => {
  const c = await candidate();
  expect(c.delivery.result.outcome).toBe("RECONCILIATION");
  expect(
    runTestSql(
      `SELECT status||':'||candidate_payment_id::text FROM app.reconciliation_cases WHERE id='${c.caseId}'`,
    ),
  ).toBe(`PENDING:${c.paymentId}`);
  expect(
    runTestSql(
      `SELECT status FROM app.webhook_inbox WHERE id='${c.delivery.inbox.id}'`,
    ),
  ).toBe("RECONCILIATION");
  expect(await tuple(user, c.f, c.paymentId)).toEqual([
    "10000",
    "0",
    "0",
    "10000",
  ]);
  const repeated = await deliver(c.f, c.fact);
  expect(repeated.result.outcome).toBe("RECONCILIATION");
  expect(caseFor(c.f, c.fact.paymentResourceId)).toBe(c.caseId);
  expect(counts(c.f)).toBe("1,0,0,0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.external_references WHERE organization_id='${c.f.organizationId}' AND resource_kind='PAYMENT'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.reconciliation_cases WHERE organization_id='${c.f.organizationId}'`,
    ),
  ).toBe("1");
  expect(countAudit(c.f, "DUPLICATE_CANDIDATE")).toBe("1");
});

test("FG-012 verified linking preserves manual source, gross and payment identity", async () => {
  const c = await candidate();
  const input = {
    ...identity(c.f),
    caseId: c.caseId,
    expectedVersion: "1",
    paymentId: c.paymentId,
    evidenceReference: "verified-manual-transfer",
    resolutionNote: "Comprovante identifica a mesma transferência",
  };
  await expect(linkVerifiedPayment(user, input, c.f.provider)).rejects.toThrow(
    "INVALID_RECONCILIATION_PROOF",
  );
  c.f.provider.authorizeProof(
    {
      paymentResourceId: c.fact.paymentResourceId,
      paymentId: c.paymentId,
      decision: "LINKED",
      evidenceReference: input.evidenceReference,
    },
    { ...c.fact, evidenceReference: input.evidenceReference },
  );
  const linked = await linkVerifiedPayment(user, input, c.f.provider);
  expect(await linkVerifiedPayment(user, input, c.f.provider)).toEqual({
    ...linked,
    replayed: true,
  });
  expect(paymentFor(c.f, c.fact.paymentResourceId)).toBe(c.paymentId);
  expect(
    runTestSql(
      `SELECT status||':'||resolved_payment_id::text FROM app.reconciliation_cases WHERE id='${c.caseId}'`,
    ),
  ).toBe(`LINKED:${c.paymentId}`);
  expect(
    runTestSql(
      `SELECT source||':'||gross_minor::text FROM app.payments WHERE id='${c.paymentId}'`,
    ),
  ).toBe("MANUAL:10000");
  expect(await tuple(user, c.f, c.paymentId)).toEqual([
    "10000",
    "0",
    "0",
    "10000",
  ]);
  await deliver(c.f, c.fact);
  expect(counts(c.f)).toBe("1,0,0,0");
  expect(countAudit(c.f, "PAYMENT_IDENTITY_LINKED")).toBe("1");
});

test("FG-013 positive distinct-transfer proof creates exactly one second payment and seals resolution", async () => {
  const c = await candidate();
  const input = {
    ...identity(c.f),
    caseId: c.caseId,
    expectedVersion: "1",
    paymentId: c.paymentId,
    evidenceReference: "verified-independent-transfer",
    resolutionNote: "Segunda transferência independente comprovada",
  };
  await expect(
    confirmDistinctPayment(user, input, c.f.provider),
  ).rejects.toThrow("INVALID_RECONCILIATION_PROOF");
  c.f.provider.authorizeProof(
    {
      paymentResourceId: c.fact.paymentResourceId,
      paymentId: c.paymentId,
      decision: "DISTINCT",
      evidenceReference: input.evidenceReference,
    },
    { ...c.fact, evidenceReference: input.evidenceReference },
  );
  const result = await confirmDistinctPayment(user, input, c.f.provider);
  expect(await confirmDistinctPayment(user, input, c.f.provider)).toEqual({
    ...result,
    replayed: true,
  });
  const second = paymentFor(c.f, c.fact.paymentResourceId);
  expect(second).not.toBe(c.paymentId);
  expect(await tuple(user, c.f, c.paymentId)).toEqual([
    "10000",
    "0",
    "0",
    "10000",
  ]);
  expect(await tuple(user, c.f, second)).toEqual(["10000", "0", "0", "10000"]);
  expect(
    (await canonicalPayments(user, identity(c.f))).map((p) => p.gross_minor),
  ).toEqual(["10000", "10000"]);
  expect(
    runTestSql(
      `SELECT status||':'||resolved_payment_id::text FROM app.reconciliation_cases WHERE id='${c.caseId}'`,
    ),
  ).toBe(`DISTINCT:${second}`);
  const relink = { ...input, ...identity(c.f), expectedVersion: "2" };
  c.f.provider.authorizeProof(
    {
      paymentResourceId: c.fact.paymentResourceId,
      paymentId: c.paymentId,
      decision: "LINKED",
      evidenceReference: input.evidenceReference,
    },
    c.fact,
  );
  await expect(
    linkVerifiedPayment(user, relink, c.f.provider),
  ).rejects.toThrow();
  expect(counts(c.f)).toBe("2,0,0,0");
  expect(countAudit(c.f, "DISTINCT_PAYMENT_CONFIRMED")).toBe("1");
});

test("FG-020 pending dispute is observation evidence and never an effective principal reversal", async () => {
  const f = await externalFinanceFixture(user);
  const p = await paid(f);
  const dispute: Observation = {
    kind: "OBSERVATION",
    paymentResourceId: p.fact.paymentResourceId,
    observationKind: "DISPUTE_OPEN",
    effectiveAt: now(),
    evidenceReference: "dispute-6000-v1",
    disputeReference: "dispute-6000",
  };
  await deliver(f, dispute);
  await deliver(f, dispute);
  expect(await tuple(user, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "10000",
    "0",
  ]);
  expect(await debt(user, f, p.receivableId)).toMatchObject({
    outstanding_minor: "0",
    status: "PAID",
  });
  expect(counts(f)).toBe("1,1,0,0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_observations WHERE payment_id='${p.paymentId}' AND kind='DISPUTE_OPEN'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT status FROM app_read.payment_balances WHERE payment_id='${p.paymentId}'`,
    ),
  ).toBe("CONFIRMED");
  expect(countAudit(f, "DISPUTE_OBSERVED")).toBe("1");
});

test("FG-029 different event for the same refund resource cannot duplicate reversal or withdrawal", async () => {
  const f = await externalFinanceFixture(user);
  const p = await paid(f);
  const refund: ProviderReversal = {
    kind: "REVERSAL",
    paymentResourceId: p.fact.paymentResourceId,
    resourceId: randomUUID(),
    currency: "BRL",
    amountMinor: "3000",
    effectiveAt: now(),
    reversalKind: "REFUND",
    evidenceReference: randomUUID(),
    reason: "Refund parcial comprovado",
    withdrawals: [{ allocationId: p.allocationId, amountMinor: "3000" }],
  };
  await deliver(f, refund, "refund-e1");
  const repeat = await deliver(f, refund, "refund-e9");
  expect(repeat.result.outcome).toBe("PROCESSED");
  const conflicting = await persist(f, {
    ...refund,
    reversalKind: "CHARGEBACK",
  });
  const conflictingClaim = await claimSpecific(conflicting.id);
  await expect(
    applyWebhookFacts(system, conflictingClaim, f.provider),
  ).rejects.toThrow("EXTERNAL_IDENTITY_CONFLICT");
  await finalizeInbox(
    system,
    conflictingClaim,
    "UNCERTAIN",
    "EXTERNAL_IDENTITY_CONFLICT",
  );
  expect(await tuple(user, f, p.paymentId)).toEqual([
    "10000",
    "3000",
    "7000",
    "0",
  ]);
  expect((await debt(user, f, p.receivableId))?.outstanding_minor).toBe("3000");
  expect(counts(f)).toBe("1,1,1,1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.external_references WHERE organization_id='${f.organizationId}' AND resource_kind='REVERSAL' AND external_resource_id=${quote(refund.resourceId)}`,
    ),
  ).toBe("1");
  expect(countAudit(f, "EFFECT_ALREADY_APPLIED")).toBe("1");
});

test("FG-032 another authenticated account cannot target the canonical payment named in its payload", async () => {
  const f = await externalFinanceFixture(user);
  const fact = confirmation(f);
  await deliver(f, fact);
  const paymentId = paymentFor(f, fact.paymentResourceId);
  const other = await externalFinanceFixture(user);
  const mismatched = confirmation(other, {
    paymentResourceId: fact.paymentResourceId,
    expectedPaymentId: paymentId,
  });
  await expect(
    confirmExternalPayment(
      user,
      {
        ...identity(other),
        integrationAccountId: other.accountId,
        fact: mismatched,
      },
      other.provider,
    ),
  ).rejects.toThrow("ACCOUNT_IDENTITY_MISMATCH");
  const retained = await persist(other, mismatched);
  const claim = await claimSpecific(retained.id);
  await expect(
    applyWebhookFacts(system, claim, other.provider),
  ).rejects.toThrow("ACCOUNT_IDENTITY_MISMATCH");
  expect(await tuple(user, f, paymentId)).toEqual(["10000", "0", "0", "10000"]);
  expect(counts(f)).toBe("1,0,0,0");
  expect(counts(other)).toBe("0,0,0,0");
  expect(
    runTestSql(
      `SELECT (raw_payload IS NOT NULL)::text||':'||(minimal_evidence IS NOT NULL)::text||':'||(status<>'PROCESSED')::text FROM app.webhook_inbox WHERE id='${retained.id}'`,
    ),
  ).toBe("true:true:true");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.external_references WHERE organization_id='${other.organizationId}'`,
    ),
  ).toBe("0");
});

test("FG-033 fee and later settlement preserve gross allocation and report9700 with complete coverage", async () => {
  const f = await externalFinanceFixture(user);
  const p = await paid(f);
  const fee: Observation = {
    kind: "OBSERVATION",
    paymentResourceId: p.fact.paymentResourceId,
    observationKind: "FEE_KNOWN",
    effectiveAt: "2026-09-02T12:00:00Z",
    evidenceReference: "cumulative-fee-v1",
    feeMinor: "300",
  };
  await deliver(f, fee);
  await deliver(f, observation(p.fact));
  await deliver(f, fee);
  expect(await tuple(user, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "10000",
    "0",
  ]);
  expect(await debt(user, f, p.receivableId)).toMatchObject({
    outstanding_minor: "0",
    status: "PAID",
  });
  expect(
    await feeCoverage(user, {
      ...identity(f),
      from: "2026-09-01T00:00:00Z",
      to: "2026-10-01T00:00:00Z",
      knowledgeCutoff: now(),
    }),
  ).toMatchObject({
    grossMinor: "10000",
    netReversalsMinor: "10000",
    netKnownFeesMinor: "9700",
    coveredCount: "1",
    totalCount: "1",
    coveredGrossMinor: "10000",
  });
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_observations WHERE payment_id='${p.paymentId}' AND kind='FEE_KNOWN'`,
    ),
  ).toBe("1");
  expect(countAudit(f, "FEE_OBSERVED")).toBe("1");
  expect(countAudit(f, "SETTLEMENT_OBSERVED")).toBe("1");
});

test("FG-034 authoritative late payment succeeds after attempt expiry without issuing a new charge", async () => {
  const f = await externalFinanceFixture(user);
  const receivableId = (await issueReceivable(user, manualObligation(f)))
    .entityId;
  const attemptId = await seedAttempt(user, f, receivableId);
  const originalExpiry = runTestSql(
    `SELECT expires_at::text FROM app.payment_attempts WHERE id='${attemptId}'`,
  );
  const fact = confirmation(f, {
    confirmedAt: now(),
    attemptId,
    allocateToAttempt: true,
  });
  const delivery = await deliver(f, fact);
  expect(delivery.result.outcome).toBe("PROCESSED");
  const paymentId = paymentFor(f, fact.paymentResourceId);
  expect(await tuple(user, f, paymentId)).toEqual(["10000", "0", "10000", "0"]);
  expect((await debt(user, f, receivableId))?.outstanding_minor).toBe("0");
  expect(
    runTestSql(
      `SELECT status||':'||(expires_at::text=${quote(originalExpiry)})::text FROM app.payment_attempts WHERE id='${attemptId}'`,
    ),
  ).toBe("SUCCEEDED:true");
  expect(
    runTestSql(
      `SELECT attempt_id::text FROM app.payments WHERE id='${paymentId}'`,
    ),
  ).toBe(attemptId);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_attempts WHERE organization_id='${f.organizationId}'`,
    ),
  ).toBe("1");
  expect(counts(f)).toBe("1,1,0,0");
  expect((await persist(f, fact, "late-payment-replay")).duplicate).toBe(false);
  const repeatInbox = runTestSql(
    `SELECT id FROM app.webhook_inbox WHERE organization_id='${f.organizationId}' AND external_event_key='late-payment-replay'`,
  );
  await applyWebhookFacts(system, await claimSpecific(repeatInbox), f.provider);
  expect(counts(f)).toBe("1,1,0,0");
  expect(countAudit(f, "LATE_PAYMENT_CONFIRMED")).toBe("1");
});

test("FG-044 unknown fee differs from verified zero and incomplete aggregate net remainsNULL", async () => {
  const f = await externalFinanceFixture(user);
  const unknown = confirmation(f);
  const zero = confirmation(f, { grossMinor: "2000" });
  await deliver(f, unknown);
  await deliver(f, zero);
  const zeroFee: Observation = {
    kind: "OBSERVATION",
    paymentResourceId: zero.paymentResourceId,
    observationKind: "FEE_KNOWN",
    effectiveAt: "2026-09-02T12:00:00Z",
    evidenceReference: "verified-zero-fee",
    feeMinor: "0",
  };
  await deliver(f, zeroFee);
  const query = {
    ...identity(f),
    from: "2026-09-01T00:00:00Z",
    to: "2026-10-01T00:00:00Z",
    knowledgeCutoff: now(),
  };
  const before = runTestSql(
    `SELECT count(*) FROM app.audit_events WHERE organization_id='${f.organizationId}'`,
  );
  const coverage = await feeCoverage(user, query);
  expect(coverage).toMatchObject({
    grossMinor: "12000",
    netReversalsMinor: "12000",
    netKnownFeesMinor: null,
    coveredCount: "1",
    totalCount: "2",
    coveredGrossMinor: "2000",
  });
  expect(await feeCoverage(user, query)).toEqual(coverage);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE organization_id='${f.organizationId}'`,
    ),
  ).toBe(before);
  expect(counts(f)).toBe("2,0,0,0");
  expect(
    runTestSql(
      `SELECT count(*)||':'||sum(fee_minor)::text FROM app.payment_observations WHERE organization_id='${f.organizationId}' AND kind='FEE_KNOWN'`,
    ),
  ).toBe("1:0");
});

test("FG-048 expired claimant cannot write facts or override the winning generation", async () => {
  const f = await externalFinanceFixture(user);
  const fact = confirmation(f);
  const inbox = await persist(f, fact);
  const old = await claimSpecific(inbox.id);
  runTestSql(`BEGIN;
    ALTER TABLE app.webhook_inbox DISABLE TRIGGER inbox_guard;
    UPDATE app.webhook_inbox SET lease_until=clock_timestamp()-interval '1 second',version=version+1 WHERE id='${inbox.id}';
    ALTER TABLE app.webhook_inbox ENABLE TRIGGER inbox_guard;
    COMMIT;`);
  const current = await claimSpecific(inbox.id);
  expect(BigInt(current.generation)).toBe(BigInt(old.generation) + 1n);
  expect(current.token).not.toBe(old.token);
  await expect(applyWebhookFacts(system, old, f.provider)).rejects.toThrow(
    "STALE_INBOX_CLAIM",
  );
  expect(counts(f)).toBe("0,0,0,0");
  expect(
    runTestSql(
      `SELECT (SELECT count(*) FROM app.external_references WHERE organization_id='${f.organizationId}')+(SELECT count(*) FROM app.payment_observations WHERE organization_id='${f.organizationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${old.token}' AND command_name='ApplyWebhookFacts')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${old.token}' AND command_name='ApplyWebhookFacts')`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT claim_token::text FROM app.webhook_inbox WHERE id='${inbox.id}'`,
    ),
  ).toBe(current.token);
  const result = await applyWebhookFacts(system, current, f.provider);
  expect(result.outcome).toBe("PROCESSED");
  expect((await applyWebhookFacts(system, current, f.provider)).replayed).toBe(
    true,
  );
  const paymentId = paymentFor(f, fact.paymentResourceId);
  expect(await tuple(user, f, paymentId)).toEqual(["10000", "0", "0", "10000"]);
  expect(counts(f)).toBe("1,0,0,0");
  expect(
    runTestSql(
      `SELECT status||':'||claim_generation::text||':'||(claim_token IS NULL)::text FROM app.webhook_inbox WHERE id='${inbox.id}'`,
    ),
  ).toBe(`PROCESSED:${current.generation}:true`);
  expect(countAudit(f, "EXTERNAL_PAYMENT_CONFIRMED")).toBe("1");
});
