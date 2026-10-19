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
} from "./receivables";
import { readPaymentBalance } from "./payments";
import {
  lockFinance,
  allocationOrigins,
  normalizeWithdrawals,
  validateWithdrawalOrigins,
  withdrawAllocations,
  type Withdrawal,
} from "./corrections";
export type EffectInput = FinanceIdentity & {
  paymentId: string;
  currency: string;
  amountMinor: string;
  reason: string;
  evidenceReference: string;
  effectiveAt?: string;
};
export type ReversalInput = EffectInput & {
  kind: "REFUND" | "CHARGEBACK" | "PRINCIPAL_REVERSAL";
  withdrawals: Withdrawal[];
};
export type RestorationInput = EffectInput & { reversalId: string };
function normalize(input: Omit<EffectInput, "verifiedUserId">) {
  if (input.effectiveAt !== undefined) {
    if (
      typeof input.effectiveAt !== "string" ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?Z$/u.test(
        input.effectiveAt,
      ) ||
      !Number.isFinite(Date.parse(input.effectiveAt))
    )
      throw new DomainCommandError("INVALID_EFFECTIVE_DATE");
    civilDate(input.effectiveAt.slice(0, 10));
  }
  return {
    paymentId: financeId(input.paymentId),
    currency: input.currency,
    amountMinor: positiveMoney(input.amountMinor, input.currency),
    reason: financeText(input.reason),
    evidenceReference: financeText(input.evidenceReference, 512),
    effectiveAt: input.effectiveAt ?? null,
  };
}
async function assertPaymentTimeline(c: PoolClient, paymentId: string) {
  const invalid = (
    await c.query<{ invalid: boolean }>(
      `WITH deltas AS(
 SELECT confirmed_at t,gross_minor::numeric dg,0::numeric dr,0::numeric da FROM app.payments WHERE id=$1
 UNION ALL SELECT effective_at,0,0,amount_minor FROM app.payment_allocations WHERE payment_id=$1
 UNION ALL SELECT effective_at,0,0,-amount_minor FROM app.allocation_reversals WHERE payment_id=$1
 UNION ALL SELECT effective_at,0,amount_minor,0 FROM app.payment_reversals WHERE payment_id=$1
 UNION ALL SELECT effective_at,0,-amount_minor,0 FROM app.payment_restorations WHERE payment_id=$1
 UNION ALL SELECT effective_at,-amount_minor,0,0 FROM app.financial_corrections WHERE payment_id=$1 AND kind='VOID_DUPLICATE'
 ), grouped AS(SELECT t,sum(dg) dg,sum(dr) dr,sum(da) da FROM deltas GROUP BY t),balances AS(
 SELECT sum(dg) OVER(ORDER BY t) g,sum(dr) OVER(ORDER BY t) r,sum(da) OVER(ORDER BY t) a FROM grouped)
 SELECT EXISTS(SELECT 1 FROM balances WHERE g<0 OR r<0 OR r>g OR a<0 OR g-r-a<0) invalid`,
      [paymentId],
    )
  ).rows[0]?.invalid;
  if (invalid !== false)
    throw new DomainCommandError("INVALID_FINANCIAL_CHRONOLOGY");
}
async function effectTime(
  c: PoolClient,
  effectiveAt: string | null,
  origin: string,
) {
  const r = (
    await c.query<{ effective: string; valid: boolean }>(
      "SELECT coalesce($1::timestamptz,statement_timestamp())::text effective,coalesce($1::timestamptz,statement_timestamp()) >= $2::timestamptz AND coalesce($1::timestamptz,statement_timestamp()) <= statement_timestamp() valid",
      [effectiveAt, origin],
    )
  ).rows[0];
  if (!r?.valid) throw new DomainCommandError("INVALID_FINANCIAL_CHRONOLOGY");
  return r.effective;
}
async function reverse(pool: Pool, input: ReversalInput, name: string) {
  if (!["REFUND", "CHARGEBACK", "PRINCIPAL_REVERSAL"].includes(input.kind))
    throw new DomainCommandError("INVALID_REVERSAL_KIND");
  const i = {
    ...normalize(input),
    kind: input.kind,
    withdrawals: normalizeWithdrawals(input.withdrawals, input.currency),
  };
  return financeCommand(pool, input, name, i, (c) =>
    reversePaymentOnClient(c, input),
  );
}
export async function reversePaymentOnClient(
  c: PoolClient,
  input: FinanceProvenance & Omit<ReversalInput, keyof FinanceIdentity>,
) {
  if (!["REFUND", "CHARGEBACK", "PRINCIPAL_REVERSAL"].includes(input.kind))
    throw new DomainCommandError("INVALID_REVERSAL_KIND");
  const i = {
    ...normalize(input),
    kind: input.kind,
    withdrawals: normalizeWithdrawals(input.withdrawals, input.currency),
  };

  await lockFinance(c, "PAYMENT", [i.paymentId]);
  const origins = (await allocationOrigins(c, i.paymentId)).filter((a) =>
    i.withdrawals.some((w) => w.allocationId === a.id),
  );
  await lockFinance(
    c,
    "RECEIVABLE",
    origins.map((a) => a.receivable_id),
  );
  await lockFinance(
    c,
    "ALLOCATION",
    origins.map((a) => a.id),
  );
  const before = await readPaymentBalance(c, i.paymentId),
    p = (
      await c.query<{ confirmed_at: string }>(
        "SELECT confirmed_at::text FROM app.payments WHERE id=$1",
        [i.paymentId],
      )
    ).rows[0];
  if (!p || before.currency !== i.currency)
    throw new DomainCommandError("FINANCIAL_TARGET_NOT_FOUND");
  const r = BigInt(i.amountMinor),
    x = i.withdrawals.reduce((s, w) => s + BigInt(w.amountMinor), 0n),
    u = BigInt(before.unallocated_minor),
    a = BigInt(before.allocated_minor);
  if (r > BigInt(before.gross_minor) - BigInt(before.reversed_minor))
    throw new DomainCommandError("AMOUNT_EXCEEDS_REVERSIBLE");
  const effectiveAt = await effectTime(c, i.effectiveAt, p.confirmed_at);
  // FG037 gives the specific origin limit priority when both limits fail.
  await validateWithdrawalOrigins(
    c,
    i.paymentId,
    i.currency,
    i.withdrawals,
    effectiveAt,
  );
  if (x > r || x > a)
    throw new DomainCommandError("REVERSAL_DEALLOCATION_LIMIT");
  if (x < (r > u ? r - u : 0n))
    throw new DomainCommandError("ATOMIC_DEALLOCATION_REQUIRED");
  const id = randomUUID();
  await c.query(
    "INSERT INTO app.payment_reversals(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,currency,amount_minor,kind,effective_at,evidence_reference) VALUES($1,$2,CASE WHEN app_private.context_mode()='SYSTEM' THEN 'PROVIDER' ELSE 'USER_ENTRY' END,$3,$4,$5,$6,$7,$8,$9,$10)",
    [
      id,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      i.paymentId,
      i.currency,
      i.amountMinor,
      i.kind,
      effectiveAt,
      i.evidenceReference,
    ],
  );
  const withdrawals = await withdrawAllocations(
      c,
      input,
      i.paymentId,
      i.currency,
      i.withdrawals,
      { reversalId: id },
      effectiveAt,
    ),
    after = await readPaymentBalance(c, i.paymentId);
  await assertPaymentTimeline(c, i.paymentId);
  const event = {
    entityId: id,
    kind: "PAYMENT_REVERSAL",
    event:
      i.kind === "CHARGEBACK" ? "CHARGEBACK_EFFECTIVE" : "REVERSAL_EFFECTIVE",
    before: { ...before },
    after: {
      ...after,
      paymentId: i.paymentId,
      amountMinor: i.amountMinor,
      withdrawnMinor: x.toString(),
      effectiveAt,
      evidenceReference: i.evidenceReference,
    },
    reason: i.reason,
  };
  return {
    ...event,
    additionalIds: withdrawals.ids,
    auditEvents: [event, ...withdrawals.events],
  };
}

export const reversePayment = (p: Pool, i: ReversalInput) =>
  reverse(p, i, "ReversePayment");
export const recordEffectiveReversal = (p: Pool, i: ReversalInput) =>
  reverse(p, i, "RecordEffectiveReversal");
export async function restorePayment(pool: Pool, input: RestorationInput) {
  const i = { ...normalize(input), reversalId: financeId(input.reversalId) };
  return financeCommand(pool, input, "RestorePayment", i, (c) =>
    restorePaymentOnClient(c, input),
  );
}
export async function restorePaymentOnClient(
  c: PoolClient,
  input: FinanceProvenance & Omit<RestorationInput, keyof FinanceIdentity>,
) {
  const i = { ...normalize(input), reversalId: financeId(input.reversalId) };

  await lockFinance(c, "PAYMENT", [i.paymentId]);
  await lockFinance(c, "REVERSAL", [i.reversalId]);
  const before = await readPaymentBalance(c, i.paymentId),
    origin = (
      await c.query<{
        effective_at: string;
        currency: string;
        remaining_minor: string;
      }>(
        "SELECT r.effective_at::text,r.currency,(r.amount_minor-coalesce((SELECT sum(s.amount_minor) FROM app.payment_restorations s WHERE s.organization_id=r.organization_id AND s.payment_reversal_id=r.id),0))::text remaining_minor FROM app.payment_reversals r WHERE r.id=$1 AND r.payment_id=$2",
        [i.reversalId, i.paymentId],
      )
    ).rows[0];
  if (!origin || origin.currency !== i.currency)
    throw new DomainCommandError("FINANCIAL_TARGET_NOT_FOUND");
  if (BigInt(i.amountMinor) > BigInt(origin.remaining_minor))
    throw new DomainCommandError("ORIGIN_RESTORABLE_LIMIT");
  const effectiveAt = await effectTime(c, i.effectiveAt, origin.effective_at),
    id = randomUUID();
  await c.query(
    "INSERT INTO app.payment_restorations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,payment_reversal_id,currency,amount_minor,effective_at,evidence_reference) VALUES($1,$2,CASE WHEN app_private.context_mode()='SYSTEM' THEN 'PROVIDER' ELSE 'USER_ENTRY' END,$3,$4,$5,$6,$7,$8,$9,$10)",
    [
      id,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      i.paymentId,
      i.reversalId,
      i.currency,
      i.amountMinor,
      effectiveAt,
      i.evidenceReference,
    ],
  );
  await assertPaymentTimeline(c, i.paymentId);
  return {
    entityId: id,
    kind: "PAYMENT_RESTORATION",
    event: "PRINCIPAL_RESTORED",
    before: { ...before },
    after: {
      ...(await readPaymentBalance(c, i.paymentId)),
      paymentId: i.paymentId,
      reversalId: i.reversalId,
      amountMinor: i.amountMinor,
      effectiveAt,
      evidenceReference: i.evidenceReference,
    },
    reason: i.reason,
  };
}
