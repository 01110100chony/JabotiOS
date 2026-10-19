import { providerRequest } from "./payment-provider";
import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import {
  financeCommand,
  financeId,
  financeText,
  positiveMoney,
  civilDate,
  type FinanceIdentity,
  type FinanceProvenance,
  type FinanceAudit,
} from "./receivables";
import { lockFinance } from "./corrections";
import {
  allocate,
  normalizedAllocations,
  readPaymentBalance,
} from "./payments";
import { parseMoneyMinor } from "./money";
import {
  reversePaymentOnClient,
  restorePaymentOnClient,
} from "./payment-effects";
import type {
  PaymentProvider,
  ProviderAccount,
  ProviderFact,
  Confirmation,
  Observation,
} from "./payment-provider";
export type ExternalEffect = {
  entityId: string;
  kind: string;
  event: string;
  after: Record<string, unknown>;
  additionalIds?: string[];
  auditEvents?: FinanceAudit[];
  outcome?: "PROCESSED" | "RECONCILIATION";
};
export function providerTime(value: string): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?Z$/u.test(
      value,
    ) ||
    !Number.isFinite(Date.parse(value))
  )
    throw new DomainCommandError("INVALID_PROVIDER_TIME");
  civilDate(value.slice(0, 10));
  return value;
}
export function normalizeProviderFact(f: ProviderFact): ProviderFact {
  let normalized = f;
  financeText(f.paymentResourceId, 512);
  if ("expectedPaymentId" in f && f.expectedPaymentId !== undefined)
    financeId(f.expectedPaymentId);
  if (f.kind === "CONFIRMATION") {
    financeId(f.customerId);
    const grossMinor = positiveMoney(f.grossMinor, f.currency);
    normalized = { ...f, grossMinor };
    providerTime(f.confirmedAt);
    financeText(f.payerName, 200);
    financeText(f.evidenceReference, 512);
    if (
      !["PIX", "CASH", "TRANSFER", "BOLETO", "CARD", "OTHER"].includes(f.method)
    )
      throw new DomainCommandError("INVALID_PAYMENT_METHOD");
    if (f.attemptId) financeId(f.attemptId);
    if (
      f.allocateToAttempt !== undefined &&
      typeof f.allocateToAttempt !== "boolean"
    )
      throw new DomainCommandError("INVALID_ALLOCATION_INSTRUCTION");
    if (f.allocateToAttempt && !f.attemptId)
      throw new DomainCommandError("ATTEMPT_REQUIRED");
  } else if (f.kind === "OBSERVATION") {
    if (
      ![
        "SETTLEMENT",
        "FEE_KNOWN",
        "DISPUTE_OPEN",
        "DISPUTE_CLOSED",
        "CONFIRMATION_EVIDENCE",
      ].includes(f.observationKind)
    )
      throw new DomainCommandError("INVALID_OBSERVATION_KIND");
    providerTime(f.effectiveAt);
    financeText(f.evidenceReference, 512);
    if (f.supersedesEvidence) financeText(f.supersedesEvidence, 512);
    if (f.observationKind === "FEE_KNOWN") {
      if (typeof f.feeMinor !== "string")
        throw new DomainCommandError("FEE_REQUIRED");
      normalized = {
        ...f,
        feeMinor: parseMoneyMinor(f.feeMinor, "BRL").toString(),
      };
    } else if (f.feeMinor !== undefined)
      throw new DomainCommandError("INVALID_OBSERVATION_SHAPE");
    if (f.observationKind === "SETTLEMENT") {
      if (!f.availableAt)
        throw new DomainCommandError("SETTLEMENT_TIME_REQUIRED");
      providerTime(f.availableAt);
    } else if (f.availableAt !== undefined)
      throw new DomainCommandError("INVALID_OBSERVATION_SHAPE");
    if (
      f.observationKind === "DISPUTE_OPEN" ||
      f.observationKind === "DISPUTE_CLOSED"
    )
      financeText(f.disputeReference ?? "", 512);
    else if (f.disputeReference !== undefined)
      throw new DomainCommandError("INVALID_OBSERVATION_SHAPE");
  } else if (f.kind === "REVERSAL" || f.kind === "RESTORATION") {
    financeText(f.resourceId, 512);
    normalized = {
      ...f,
      amountMinor: positiveMoney(f.amountMinor, f.currency),
    };
    providerTime(f.effectiveAt);
    financeText(f.evidenceReference, 512);
    financeText(f.reason);
    if (f.kind === "RESTORATION") financeText(f.reversalResourceId, 512);
  } else throw new DomainCommandError("INVALID_PROVIDER_FACT");
  return normalized;
}
export async function verifyAccount(
  c: PoolClient,
  accountId: string,
  account: ProviderAccount,
) {
  const row = (
    await c.query<{
      environment: string;
      provider_key: string;
      external_account_id: string;
      status: string;
    }>(
      "SELECT environment,provider_key,external_account_id,status FROM app.integration_accounts WHERE id=$1",
      [financeId(accountId)],
    )
  ).rows[0];
  if (
    !row ||
    row.environment !== account.environment ||
    row.provider_key !== account.providerKey ||
    row.external_account_id !== account.externalAccountId ||
    row.status === "REVOKED"
  )
    throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
}
export async function externalEffectIdentity(
  c: PoolClient,
  accountId: string,
  kind: "PAYMENT" | "ATTEMPT" | "REVERSAL" | "RESTORATION",
  resourceId: string,
) {
  return (
    await c.query<{
      id: string;
      payment_id: string | null;
      attempt_id: string | null;
      reversal_id: string | null;
      restoration_id: string | null;
    }>(
      "SELECT e.id,coalesce(x.canonical_payment_id,e.payment_id) payment_id,e.attempt_id,e.reversal_id,e.restoration_id FROM app.external_references e LEFT JOIN app.financial_corrections x ON x.organization_id=e.organization_id AND x.payment_id=e.payment_id AND x.kind='VOID_DUPLICATE' WHERE e.integration_account_id=$1 AND e.resource_kind=$2 AND e.external_resource_id=$3",
      [accountId, kind, resourceId],
    )
  ).rows[0];
}
export async function bindIdentityOnClient(
  c: PoolClient,
  i: FinanceProvenance,
  accountId: string,
  kind: "PAYMENT" | "ATTEMPT" | "REVERSAL" | "RESTORATION",
  resourceId: string,
  targetId: string,
) {
  const existing = await externalEffectIdentity(c, accountId, kind, resourceId);
  if (existing) {
    const target =
      kind === "PAYMENT"
        ? existing.payment_id
        : kind === "ATTEMPT"
          ? existing.attempt_id
          : kind === "REVERSAL"
            ? existing.reversal_id
            : existing.restoration_id;
    if (target !== targetId)
      throw new DomainCommandError("EXTERNAL_IDENTITY_CONFLICT");
    return existing.id;
  }
  if (kind === "PAYMENT") {
    if (
      (
        await c.query(
          "SELECT id FROM app.financial_corrections WHERE payment_id=$1 AND kind='VOID_DUPLICATE'",
          [targetId],
        )
      ).rowCount
    )
      throw new DomainCommandError("PAYMENT_INVALIDATED");
    const other = (
      await c.query(
        "SELECT e.id FROM app.external_references e WHERE (e.payment_id=$1 OR EXISTS(SELECT 1 FROM app.financial_corrections x WHERE x.organization_id=e.organization_id AND x.payment_id=e.payment_id AND x.canonical_payment_id=$1 AND x.kind='VOID_DUPLICATE')) AND e.integration_account_id<>$2",
        [targetId, accountId],
      )
    ).rowCount;
    if (other) throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
  }
  const id = randomUUID();
  await c.query(
    "INSERT INTO app.external_references(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,resource_kind,external_resource_id,payment_id,attempt_id,reversal_id,restoration_id) VALUES($1,$2,CASE WHEN app_private.context_mode()='SYSTEM' THEN 'PROVIDER' ELSE 'USER_ENTRY' END,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
    [
      id,
      i.organizationId,
      i.correlationId,
      i.clientOperationId,
      accountId,
      kind,
      resourceId,
      kind === "PAYMENT" ? targetId : null,
      kind === "ATTEMPT" ? targetId : null,
      kind === "REVERSAL" ? targetId : null,
      kind === "RESTORATION" ? targetId : null,
    ],
  );
  return id;
}
export async function observeOnClient(
  c: PoolClient,
  i: FinanceProvenance,
  accountId: string,
  paymentId: string,
  f: Observation,
): Promise<ExternalEffect> {
  normalizeProviderFact(f);
  const payment = (
    await c.query<{ confirmed_at: string }>(
      "SELECT confirmed_at::text FROM app.payments WHERE id=$1",
      [paymentId],
    )
  ).rows[0];
  if (!payment) throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
  const time = (
    await c.query<{ valid: boolean }>(
      "SELECT ($3::boolean OR $1::timestamptz>=$2::timestamptz) AND $1::timestamptz<=statement_timestamp() valid",
      [
        f.effectiveAt,
        payment.confirmed_at,
        f.observationKind === "CONFIRMATION_EVIDENCE",
      ],
    )
  ).rows[0];
  if (!time?.valid)
    throw new DomainCommandError("INVALID_FINANCIAL_CHRONOLOGY");
  const prior = (
    await c.query<{
      id: string;
      kind: string;
      fee_minor: string | null;
      available_at: string | null;
      effective_at: string;
      dispute_reference: string | null;
    }>(
      "SELECT id,kind,fee_minor::text,available_at::text,effective_at::text,dispute_reference FROM app.payment_observations WHERE payment_id=$1 AND kind=$2 AND evidence_reference=$3",
      [paymentId, f.observationKind, f.evidenceReference],
    )
  ).rows[0];
  if (prior) {
    const equal = (
      await c.query<{ valid: boolean }>(
        "SELECT $1::bigint IS NOT DISTINCT FROM $2::bigint AND $3::timestamptz IS NOT DISTINCT FROM $4::timestamptz AND $5::timestamptz=$6::timestamptz AND $7::text IS NOT DISTINCT FROM $8::text valid",
        [
          prior.fee_minor,
          f.feeMinor ?? null,
          prior.available_at,
          f.availableAt ?? null,
          prior.effective_at,
          f.effectiveAt,
          prior.dispute_reference,
          f.disputeReference ?? null,
        ],
      )
    ).rows[0]?.valid;
    if (!equal) throw new DomainCommandError("PROVIDER_EVIDENCE_CONFLICT");
    return {
      entityId: prior.id,
      kind: "PAYMENT_OBSERVATION",
      event: "EFFECT_ALREADY_APPLIED",
      after: { paymentId, evidenceReference: f.evidenceReference },
    };
  }
  const group = f.observationKind.startsWith("DISPUTE_")
    ? "DISPUTE"
    : f.observationKind;
  const head = (
    await c.query<{
      id: string;
      evidence_reference: string;
      effective_at: string;
    }>(
      "SELECT o.id,o.evidence_reference,o.effective_at::text FROM app.payment_observations o WHERE o.payment_id=$1 AND CASE WHEN o.kind IN ('DISPUTE_OPEN','DISPUTE_CLOSED') THEN 'DISPUTE' ELSE o.kind END=$2 AND coalesce(o.dispute_reference,'')=$3 AND NOT EXISTS(SELECT 1 FROM app.payment_observations n WHERE n.organization_id=o.organization_id AND n.supersedes_id=o.id)",
      [paymentId, group, f.disputeReference ?? ""],
    )
  ).rows[0];
  if ((head?.evidence_reference ?? undefined) !== f.supersedesEvidence)
    throw new DomainCommandError("STALE_OBSERVATION_HEAD");
  if (
    head &&
    !(
      await c.query<{ valid: boolean }>(
        "SELECT $1::timestamptz>=$2::timestamptz valid",
        [f.effectiveAt, head.effective_at],
      )
    ).rows[0]?.valid
  )
    throw new DomainCommandError("INVALID_FINANCIAL_CHRONOLOGY");
  const id = randomUUID();
  await c.query(
    "INSERT INTO app.payment_observations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,integration_account_id,kind,observed_at,effective_at,fee_minor,available_at,dispute_reference,evidence_reference,supersedes_id) VALUES($1,$2,CASE WHEN app_private.context_mode()='SYSTEM' THEN 'PROVIDER' ELSE 'USER_ENTRY' END,$3,$4,$5,$6,$7,statement_timestamp(),$8,$9,$10,$11,$12,$13)",
    [
      id,
      i.organizationId,
      i.correlationId,
      i.clientOperationId,
      paymentId,
      accountId,
      f.observationKind,
      f.effectiveAt,
      f.feeMinor ?? null,
      f.availableAt ?? null,
      f.disputeReference ?? null,
      f.evidenceReference,
      head?.id ?? null,
    ],
  );
  return {
    entityId: id,
    kind: "PAYMENT_OBSERVATION",
    event:
      f.observationKind === "SETTLEMENT"
        ? "SETTLEMENT_OBSERVED"
        : f.observationKind === "FEE_KNOWN"
          ? "FEE_OBSERVED"
          : group === "DISPUTE"
            ? "DISPUTE_OBSERVED"
            : "CONFIRMATION_EVIDENCE_ATTACHED",
    after: {
      paymentId,
      kind: f.observationKind,
      evidenceReference: f.evidenceReference,
      feeMinor: f.feeMinor ?? null,
      availableAt: f.availableAt ?? null,
      supersedesId: head?.id ?? null,
    },
  };
}
export async function openCaseOnClient(
  c: PoolClient,
  i: FinanceProvenance,
  accountId: string,
  resourceId: string,
  candidateId: string | null,
  reason: string,
  evidence: string,
): Promise<ExternalEffect> {
  const prior = (
    await c.query<{ id: string; status: string }>(
      "SELECT id,status FROM app.reconciliation_cases WHERE integration_account_id=$1 AND external_resource_id=$2",
      [accountId, resourceId],
    )
  ).rows[0];
  if (prior)
    return {
      entityId: prior.id,
      kind: "RECONCILIATION_CASE",
      event: "RECONCILIATION_CASE_REUSED",
      after: { status: prior.status },
      outcome: "RECONCILIATION",
    };
  const id = randomUUID();
  await c.query(
    "INSERT INTO app.reconciliation_cases(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,external_resource_id,candidate_payment_id,status,reason_code,evidence_summary) VALUES($1,$2,CASE WHEN app_private.context_mode()='SYSTEM' THEN 'PROVIDER' ELSE 'USER_ENTRY' END,$3,$4,$5,$6,$7,'PENDING',$8,$9)",
    [
      id,
      i.organizationId,
      i.correlationId,
      i.clientOperationId,
      accountId,
      resourceId,
      candidateId,
      reason,
      evidence,
    ],
  );
  return {
    entityId: id,
    kind: "RECONCILIATION_CASE",
    event: reason,
    after: { candidatePaymentId: candidateId, resourceId, status: "PENDING" },
    outcome: "RECONCILIATION",
  };
}
export async function confirmOnClient(
  c: PoolClient,
  i: FinanceProvenance,
  accountId: string,
  f: Confirmation,
  distinct = false,
): Promise<ExternalEffect> {
  normalizeProviderFact(f);
  if (
    !(
      await c.query<{ valid: boolean }>(
        "SELECT $1::timestamptz<=statement_timestamp() valid",
        [f.confirmedAt],
      )
    ).rows[0]?.valid
  )
    throw new DomainCommandError("INVALID_FINANCIAL_CHRONOLOGY");
  const reference = await externalEffectIdentity(
    c,
    accountId,
    "PAYMENT",
    f.paymentResourceId,
  );
  if (reference?.payment_id) {
    const paymentId = reference.payment_id;
    await lockFinance(c, "PAYMENT", [paymentId]);
    const p = (
      await c.query<{
        gross_minor: string;
        currency: string;
        customer_id: string;
      }>(
        "SELECT gross_minor::text,currency,customer_id FROM app.payments WHERE id=$1",
        [paymentId],
      )
    ).rows[0];
    if (
      !p ||
      p.gross_minor !== f.grossMinor ||
      p.currency !== f.currency ||
      p.customer_id !== f.customerId ||
      (f.expectedPaymentId && f.expectedPaymentId !== paymentId)
    )
      throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
    const balance = await readPaymentBalance(c, paymentId);
    return {
      entityId: paymentId,
      kind: "PAYMENT",
      event:
        balance.reversed_minor !== "0"
          ? "STALE_EVENT_IGNORED"
          : "EFFECT_ALREADY_APPLIED",
      after: { ...balance, evidenceReference: f.evidenceReference },
    };
  }
  if (f.expectedPaymentId)
    throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
  const pending = (
    await c.query<{
      id: string;
      status: string;
      candidate_payment_id: string | null;
      reason_code: string;
    }>(
      "SELECT id,status,candidate_payment_id,reason_code FROM app.reconciliation_cases WHERE integration_account_id=$1 AND external_resource_id=$2",
      [accountId, f.paymentResourceId],
    )
  ).rows[0];
  const establishesMissingIdentity =
    pending?.status === "PENDING" &&
    pending.candidate_payment_id === null &&
    pending.reason_code === "PAYMENT_IDENTITY_UNRESOLVED";
  if (pending && !distinct && !establishesMissingIdentity)
    return {
      entityId: pending.id,
      kind: "RECONCILIATION_CASE",
      event: "RECONCILIATION_CASE_REUSED",
      after: { status: pending.status },
      outcome: "RECONCILIATION",
    };
  if (!distinct) {
    const timezone = (
      await c.query<{ zone: string }>(
        "SELECT CASE WHEN app_private.context_mode()='USER' THEN (SELECT timezone FROM app.organizations WHERE id=$1) ELSE app_private.inbox_timezone() END zone",
        [i.organizationId],
      )
    ).rows[0]?.zone;
    if (!timezone)
      throw new DomainCommandError("ORGANIZATION_TIMEZONE_UNAVAILABLE");
    const candidate = (
      await c.query<{ id: string }>(
        "SELECT p.id FROM app.payments p WHERE p.customer_id=$1 AND p.gross_minor=$2 AND p.currency=$3 AND p.source='MANUAL' AND (p.confirmed_at AT TIME ZONE $5)::date=($4::timestamptz AT TIME ZONE $5)::date AND NOT EXISTS(SELECT 1 FROM app.financial_corrections x WHERE x.payment_id=p.id AND x.kind='VOID_DUPLICATE') ORDER BY p.id LIMIT 1",
        [f.customerId, f.grossMinor, f.currency, f.confirmedAt, timezone],
      )
    ).rows[0];
    if (candidate) {
      if (establishesMissingIdentity && pending)
        await c.query(
          "UPDATE app.reconciliation_cases SET candidate_payment_id=$2,version=version+1 WHERE id=$1 AND status='PENDING' AND candidate_payment_id IS NULL",
          [pending.id, candidate.id],
        );
      return openCaseOnClient(
        c,
        i,
        accountId,
        f.paymentResourceId,
        candidate.id,
        "DUPLICATE_CANDIDATE",
        f.evidenceReference,
      );
    }
  }
  let attempt:
    | {
        receivable_id: string;
        currency: string;
        requested_minor: string;
        customer_id: string;
        status: string;
      }
    | undefined;
  if (f.attemptId) {
    attempt = (
      await c.query<{
        receivable_id: string;
        currency: string;
        requested_minor: string;
        customer_id: string;
        status: string;
      }>(
        "SELECT a.receivable_id,a.currency,a.requested_minor::text,r.customer_id,a.status FROM app.payment_attempts a JOIN app.receivables r ON r.organization_id=a.organization_id AND r.id=a.receivable_id WHERE a.id=$1 AND a.integration_account_id=$2",
        [f.attemptId, accountId],
      )
    ).rows[0];
    if (
      !attempt ||
      attempt.currency !== f.currency ||
      attempt.customer_id !== f.customerId ||
      attempt.requested_minor !== f.grossMinor
    )
      throw new DomainCommandError("ATTEMPT_EVIDENCE_MISMATCH");
  }
  const id = randomUUID();
  await c.query(
    "INSERT INTO app.payments(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,currency,gross_minor,confirmed_at,source,method,payer_name_snapshot,attempt_id) VALUES($1,$2,'PROVIDER',$3,$4,$5,$6,$7,$8,'PSP',$9,$10,$11)",
    [
      id,
      i.organizationId,
      i.correlationId,
      i.clientOperationId,
      f.customerId,
      f.currency,
      f.grossMinor,
      f.confirmedAt,
      f.method,
      f.payerName,
      f.attemptId ?? null,
    ],
  );
  await lockFinance(c, "PAYMENT", [id]);
  await bindIdentityOnClient(
    c,
    i,
    accountId,
    "PAYMENT",
    f.paymentResourceId,
    id,
  );
  const observation = await observeOnClient(c, i, accountId, id, {
    kind: "OBSERVATION",
    paymentResourceId: f.paymentResourceId,
    observationKind: "CONFIRMATION_EVIDENCE",
    evidenceReference: f.evidenceReference,
    effectiveAt: f.confirmedAt,
  });
  const events: FinanceAudit[] = [observation];
  const allocationIds: string[] = [];
  if (attempt && f.attemptId) {
    if (attempt.status !== "SUCCEEDED")
      await c.query(
        "UPDATE app.payment_attempts SET status='SUCCEEDED',version=version+1 WHERE id=$1",
        [f.attemptId],
      );
    if (f.allocateToAttempt) {
      await lockFinance(c, "RECEIVABLE", [attempt.receivable_id]);
      const allocation = await allocate(
        c,
        i,
        id,
        normalizedAllocations(
          [{ receivableId: attempt.receivable_id, amountMinor: f.grossMinor }],
          f.currency,
        ),
        f.confirmedAt,
      );
      events.push(...allocation.events);
      allocationIds.push(...allocation.ids);
    }
  }
  if (establishesMissingIdentity && pending) {
    const resolved = await c.query(
      "UPDATE app.reconciliation_cases SET status='DISTINCT',resolved_payment_id=$2,resolved_at=statement_timestamp(),resolution_note=$3,version=version+1 WHERE id=$1 AND status='PENDING' AND candidate_payment_id IS NULL",
      [pending.id, id, `Confirmação autoritativa: ${f.evidenceReference}`],
    );
    if (resolved.rowCount !== 1) throw new DomainCommandError("STALE_VERSION");
    events.push({
      entityId: pending.id,
      kind: "RECONCILIATION_CASE",
      event: "PAYMENT_IDENTITY_RESOLVED",
      after: { paymentId: id, evidenceReference: f.evidenceReference },
    });
  }
  const event = {
    entityId: id,
    kind: "PAYMENT",
    event: distinct
      ? "DISTINCT_PAYMENT_CONFIRMED"
      : attempt?.status === "EXPIRED"
        ? "LATE_PAYMENT_CONFIRMED"
        : "EXTERNAL_PAYMENT_CONFIRMED",
    after: {
      ...(await readPaymentBalance(c, id)),
      evidenceReference: f.evidenceReference,
      attemptId: f.attemptId ?? null,
    },
  };
  return {
    ...event,
    additionalIds: allocationIds,
    auditEvents: [event, ...events],
  };
}
export async function applyProviderFact(
  c: PoolClient,
  i: FinanceProvenance,
  accountId: string,
  f: ProviderFact,
): Promise<ExternalEffect> {
  normalizeProviderFact(f);
  if (f.kind === "CONFIRMATION") return confirmOnClient(c, i, accountId, f);
  const ref = await externalEffectIdentity(
    c,
    accountId,
    "PAYMENT",
    f.paymentResourceId,
  );
  if (!ref?.payment_id)
    return openCaseOnClient(
      c,
      i,
      accountId,
      f.paymentResourceId,
      null,
      "PAYMENT_IDENTITY_UNRESOLVED",
      f.evidenceReference,
    );
  const paymentId = ref.payment_id;
  await lockFinance(c, "PAYMENT", [paymentId]);
  if (
    "expectedPaymentId" in f &&
    f.expectedPaymentId &&
    f.expectedPaymentId !== paymentId
  )
    throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
  if (f.kind === "OBSERVATION")
    return observeOnClient(c, i, accountId, paymentId, f);
  const prior = await externalEffectIdentity(
    c,
    accountId,
    f.kind,
    f.resourceId,
  );
  if (prior) {
    const origin =
      f.kind === "REVERSAL" ? prior.reversal_id : prior.restoration_id;
    const valid =
      f.kind === "REVERSAL"
        ? (
            await c.query<{ valid: boolean }>(
              "SELECT EXISTS(SELECT 1 FROM app.payment_reversals WHERE id=$1 AND payment_id=$2 AND amount_minor=$3 AND currency=$4 AND kind=$5 AND effective_at=$6::timestamptz) valid",
              [
                origin,
                paymentId,
                f.amountMinor,
                f.currency,
                f.reversalKind,
                f.effectiveAt,
              ],
            )
          ).rows[0]?.valid
        : (
            await c.query<{ valid: boolean }>(
              "SELECT EXISTS(SELECT 1 FROM app.payment_restorations s JOIN app.external_references e ON e.organization_id=s.organization_id AND e.reversal_id=s.payment_reversal_id AND e.resource_kind='REVERSAL' WHERE s.id=$1 AND s.payment_id=$2 AND s.amount_minor=$3 AND s.currency=$4 AND s.effective_at=$5::timestamptz AND e.integration_account_id=$6 AND e.external_resource_id=$7) valid",
              [
                origin,
                paymentId,
                f.amountMinor,
                f.currency,
                f.effectiveAt,
                accountId,
                f.reversalResourceId,
              ],
            )
          ).rows[0]?.valid;
    if (!valid) throw new DomainCommandError("EXTERNAL_IDENTITY_CONFLICT");
    const effect: ExternalEffect = {
      entityId: origin ?? paymentId,
      kind: "PAYMENT",
      event: "EFFECT_ALREADY_APPLIED",
      after: { paymentId, resourceId: f.resourceId },
    };
    return f.kind === "RESTORATION"
      ? closeRestorationCase(
          c,
          accountId,
          f.paymentResourceId,
          paymentId,
          f.evidenceReference,
          effect,
        )
      : effect;
  }
  const base = {
    ...i,
    paymentId,
    currency: f.currency,
    amountMinor: f.amountMinor,
    effectiveAt: f.effectiveAt,
    evidenceReference: f.evidenceReference,
    reason: f.reason,
  };
  let effect;
  if (f.kind === "REVERSAL")
    effect = await reversePaymentOnClient(c, {
      ...base,
      kind: f.reversalKind,
      withdrawals: f.withdrawals,
    });
  else {
    const reversal = await externalEffectIdentity(
      c,
      accountId,
      "REVERSAL",
      f.reversalResourceId,
    );
    if (!reversal?.reversal_id)
      return openCaseOnClient(
        c,
        i,
        accountId,
        f.paymentResourceId,
        null,
        "REVERSAL_IDENTITY_UNRESOLVED",
        f.evidenceReference,
      );
    effect = await restorePaymentOnClient(c, {
      ...base,
      reversalId: reversal.reversal_id,
    });
  }
  await bindIdentityOnClient(
    c,
    i,
    accountId,
    f.kind,
    f.resourceId,
    effect.entityId,
  );
  return f.kind === "RESTORATION"
    ? closeRestorationCase(
        c,
        accountId,
        f.paymentResourceId,
        paymentId,
        f.evidenceReference,
        effect,
      )
    : effect;
}
async function closeRestorationCase(
  c: PoolClient,
  accountId: string,
  resourceId: string,
  paymentId: string,
  evidenceReference: string,
  effect: ExternalEffect,
): Promise<ExternalEffect> {
  const resolved = (
    await c.query<{ id: string }>(
      "UPDATE app.reconciliation_cases SET status='DISTINCT',resolved_payment_id=$3,resolved_at=statement_timestamp(),resolution_note=$4,version=version+1 WHERE integration_account_id=$1 AND external_resource_id=$2 AND status='PENDING' AND candidate_payment_id IS NULL AND reason_code='REVERSAL_IDENTITY_UNRESOLVED' RETURNING id",
      [
        accountId,
        resourceId,
        paymentId,
        `Restauração verificada: ${evidenceReference}`,
      ],
    )
  ).rows[0];
  if (!resolved) return effect;
  return {
    ...effect,
    auditEvents: [
      ...(effect.auditEvents ?? [effect]),
      {
        entityId: resolved.id,
        kind: "RECONCILIATION_CASE",
        event: "RECONCILIATION_EVIDENCE_RESOLVED",
        after: { paymentId, evidenceReference },
      },
    ],
  };
}
export async function confirmExternalPayment(
  pool: Pool,
  input: FinanceIdentity & { integrationAccountId: string; fact: Confirmation },
  provider: PaymentProvider,
) {
  const f = normalizeProviderFact(
    await providerRequest(() => provider.readAuthoritativeFact(input.fact)),
  );
  if (f.kind !== "CONFIRMATION")
    throw new DomainCommandError("INVALID_PROVIDER_FACT");
  return financeCommand(
    pool,
    input,
    "ConfirmExternalPayment",
    { accountId: input.integrationAccountId, fact: f },
    async (c) => {
      await lockFinance(c, "ACCOUNT", [input.integrationAccountId]);
      await verifyAccount(c, input.integrationAccountId, provider.account);
      return confirmOnClient(c, input, input.integrationAccountId, f);
    },
  );
}
export async function observePayment(
  pool: Pool,
  input: FinanceIdentity & { integrationAccountId: string; fact: Observation },
  provider: PaymentProvider,
) {
  const f = normalizeProviderFact(
    await providerRequest(() => provider.readAuthoritativeFact(input.fact)),
  );
  if (f.kind !== "OBSERVATION")
    throw new DomainCommandError("INVALID_PROVIDER_FACT");
  const name =
    f.observationKind === "SETTLEMENT"
      ? "ObserveSettlement"
      : f.observationKind === "FEE_KNOWN"
        ? "ObserveFee"
        : f.observationKind.startsWith("DISPUTE_")
          ? "ObserveDispute"
          : "AttachConfirmationEvidence";
  return financeCommand(
    pool,
    input,
    name,
    { accountId: input.integrationAccountId, fact: f },
    async (c) => {
      await lockFinance(c, "ACCOUNT", [input.integrationAccountId]);
      await verifyAccount(c, input.integrationAccountId, provider.account);
      return applyProviderFact(c, input, input.integrationAccountId, f);
    },
  );
}
export const observeSettlement = observePayment;
export const observeFee = observePayment;
export const observeDispute = observePayment;
export const attachConfirmationEvidence = observePayment;
