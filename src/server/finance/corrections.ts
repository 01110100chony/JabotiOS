import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import {
  financeCommand,
  financeId,
  financeText,
  positiveMoney,
  type FinanceIdentity,
  type FinanceProvenance,
  type FinanceAudit,
} from "./receivables";
import {
  allocate,
  normalizedAllocations,
  readPaymentBalance,
  readDebtBalance,
  type AllocationRequest,
} from "./payments";

export type Withdrawal = { allocationId: string; amountMinor: string };
export type Correction = {
  paymentId: string;
  currency: string;
  amountMinor: string;
  reason: string;
  evidenceReference: string;
} & (
  | {
      kind: "REALLOCATE";
      withdrawals: Withdrawal[];
      allocations: AllocationRequest[];
    }
  | { kind: "RELEASE_ALLOCATION"; withdrawals: Withdrawal[] }
  | {
      kind: "VOID_DUPLICATE";
      canonicalPaymentId: string;
      allocations?: AllocationRequest[];
    }
);
export function normalizeWithdrawals(input: Withdrawal[], currency: string) {
  if (!Array.isArray(input))
    throw new DomainCommandError("INVALID_WITHDRAWALS");
  const result = input.map((w) => ({
    allocationId: financeId(w.allocationId),
    amountMinor: positiveMoney(w.amountMinor, currency),
  }));
  if (new Set(result.map((w) => w.allocationId)).size !== result.length)
    throw new DomainCommandError("DUPLICATE_ALLOCATION_SELECTION");
  return result;
}
export function normalizeCorrection(input: Correction) {
  if (
    !["REALLOCATE", "RELEASE_ALLOCATION", "VOID_DUPLICATE"].includes(input.kind)
  )
    throw new DomainCommandError("INVALID_CORRECTION_KIND");
  return {
    paymentId: financeId(input.paymentId),
    currency: input.currency,
    amountMinor: positiveMoney(input.amountMinor, input.currency),
    reason: financeText(input.reason),
    evidenceReference: financeText(input.evidenceReference, 512),
    kind: input.kind,
    canonicalPaymentId:
      input.kind === "VOID_DUPLICATE"
        ? financeId(input.canonicalPaymentId)
        : null,
    withdrawals:
      input.kind === "VOID_DUPLICATE"
        ? []
        : normalizeWithdrawals(input.withdrawals, input.currency),
    allocations: normalizedAllocations(
      input.kind === "RELEASE_ALLOCATION" ? [] : (input.allocations ?? []),
      input.currency,
    ),
  };
}
export type NormalizedCorrection = ReturnType<typeof normalizeCorrection>;
export async function lockFinance(c: PoolClient, kind: string, ids: string[]) {
  const unique = [...new Set(ids)].sort();
  for (let offset = 0; offset < unique.length; offset += 100)
    await c.query("SELECT app_private.lock_financial_rows($1,$2::uuid[])", [
      kind,
      unique.slice(offset, offset + 100),
    ]);
}
export type AllocationOrigin = {
  id: string;
  payment_id: string;
  receivable_id: string;
  currency: string;
  amount_minor: string;
  remaining_minor: string;
  effective_at: string;
  description: string;
  public_number: string;
};
export async function allocationOrigins(
  c: PoolClient,
  paymentId: string,
): Promise<AllocationOrigin[]> {
  return (
    await c.query<AllocationOrigin>(
      "SELECT a.id,a.payment_id,a.receivable_id,a.currency,a.amount_minor::text,a.effective_at::text,r.description,r.public_number,(a.amount_minor-coalesce(x.amount,0))::text remaining_minor FROM app.payment_allocations a JOIN app.receivables r ON r.organization_id=a.organization_id AND r.id=a.receivable_id LEFT JOIN(SELECT organization_id,allocation_id,sum(amount_minor) amount FROM app.allocation_reversals GROUP BY organization_id,allocation_id)x ON x.organization_id=a.organization_id AND x.allocation_id=a.id WHERE a.payment_id=$1 ORDER BY a.id",
      [paymentId],
    )
  ).rows;
}
export async function lockCorrectionScope(
  c: PoolClient,
  corrections: NormalizedCorrection[],
  extraReceivables: string[] = [],
  adjustments: string[] = [],
) {
  const payments = corrections.flatMap((i) => [
    i.paymentId,
    ...(i.canonicalPaymentId ? [i.canonicalPaymentId] : []),
  ]);
  if (corrections.some((i) => i.kind === "VOID_DUPLICATE"))
    await lockFinance(
      c,
      "ACCOUNT",
      await externalCorrectionAccounts(c, payments),
    );
  await lockFinance(c, "PAYMENT", payments);
  const origins = (
    await Promise.all(
      corrections.map(async (i) =>
        (await allocationOrigins(c, i.paymentId)).filter((a) =>
          i.kind === "VOID_DUPLICATE"
            ? BigInt(a.remaining_minor) > 0n
            : i.withdrawals.some((w) => w.allocationId === a.id),
        ),
      ),
    )
  ).flat();
  await lockFinance(c, "RECEIVABLE", [
    ...extraReceivables,
    ...origins.map((a) => a.receivable_id),
    ...corrections.flatMap((i) => i.allocations.map((a) => a.receivableId)),
  ]);
  await lockFinance(
    c,
    "ALLOCATION",
    origins.map((a) => a.id),
  );
  await lockFinance(c, "ADJUSTMENT", adjustments);
}
async function externalCorrectionAccounts(c: PoolClient, payments: string[]) {
  return (
    await c.query<{ integration_account_id: string }>(
      "SELECT DISTINCT e.integration_account_id FROM app.external_references e WHERE e.resource_kind='PAYMENT' AND (e.payment_id=ANY($1::uuid[]) OR EXISTS(SELECT 1 FROM app.financial_corrections x WHERE x.organization_id=e.organization_id AND x.payment_id=e.payment_id AND x.canonical_payment_id=ANY($1::uuid[]) AND x.kind='VOID_DUPLICATE')) ORDER BY e.integration_account_id",
      [payments],
    )
  ).rows.map((row) => row.integration_account_id);
}
export async function validateWithdrawalOrigins(
  c: PoolClient,
  paymentId: string,
  currency: string,
  withdrawals: Withdrawal[],
  effectiveAt: string,
) {
  const origins = await allocationOrigins(c, paymentId);
  for (const w of withdrawals) {
    const a = origins.find((a) => a.id === w.allocationId);
    if (
      !a ||
      a.currency !== currency ||
      BigInt(w.amountMinor) > BigInt(a.remaining_minor)
    )
      throw new DomainCommandError("ALLOCATION_ORIGIN_LIMIT");
    if (
      !(
        await c.query<{ valid: boolean }>(
          "SELECT $1::timestamptz >= $2::timestamptz valid",
          [effectiveAt, a.effective_at],
        )
      ).rows[0]?.valid
    )
      throw new DomainCommandError("INVALID_FINANCIAL_CHRONOLOGY");
  }
  return origins;
}
export async function withdrawAllocations(
  c: PoolClient,
  input: FinanceProvenance,
  paymentId: string,
  currency: string,
  withdrawals: Withdrawal[],
  cause: { correctionId: string } | { reversalId: string },
  effectiveAt: string,
) {
  const origins = await validateWithdrawalOrigins(
      c,
      paymentId,
      currency,
      withdrawals,
      effectiveAt,
    ),
    events: FinanceAudit[] = [],
    ids: string[] = [],
    balances = new Map<string, Awaited<ReturnType<typeof readDebtBalance>>>();
  for (const w of withdrawals) {
    const a = origins.find((a) => a.id === w.allocationId);
    if (!a) throw new DomainCommandError("ALLOCATION_ORIGIN_LIMIT");
    const before =
        balances.get(a.receivable_id) ??
        (await readDebtBalance(c, a.receivable_id)),
      id = randomUUID();
    await c.query(
      "INSERT INTO app.allocation_reversals(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,allocation_id,currency,amount_minor,effective_at,correction_id,payment_reversal_id) VALUES($1,$2,CASE WHEN app_private.context_mode()='SYSTEM' THEN 'PROVIDER' ELSE 'USER_ENTRY' END,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [
        id,
        input.organizationId,
        input.correlationId,
        input.clientOperationId,
        paymentId,
        a.id,
        currency,
        w.amountMinor,
        effectiveAt,
        "correctionId" in cause ? cause.correctionId : null,
        "reversalId" in cause ? cause.reversalId : null,
      ],
    );
    // L-FIN holds the organization and debts throughout. Each withdrawal adds
    // exactly its amount to O; retain per-origin audit order with exact integers.
    const amount = BigInt(w.amountMinor),
      raw = BigInt(before.raw_outstanding_minor) + amount,
      allocated = BigInt(before.allocated_minor) - amount;
    if (raw < 0n || allocated < 0n)
      throw new DomainCommandError("FINANCIAL_CONSERVATION");
    const after = {
      ...before,
      raw_outstanding_minor: raw.toString(),
      outstanding_minor: raw.toString(),
      allocated_minor: allocated.toString(),
    };
    balances.set(a.receivable_id, after);
    ids.push(id);
    events.push({
      entityId: id,
      kind: "ALLOCATION_REVERSAL",
      event:
        "reversalId" in cause ? "ALLOCATION_REVERSED" : "ALLOCATION_RELEASED",
      before: { outstandingMinor: before.outstanding_minor },
      after: {
        paymentId,
        allocationId: a.id,
        receivableId: a.receivable_id,
        amountMinor: w.amountMinor,
        ...cause,
        outstandingMinor: after.outstanding_minor,
      },
    });
  }
  // Database truth remains authoritative, including RLS, overflow and negative
  // balance guards. Any mismatch rolls back facts, audit and command receipt.
  for (const [receivableId, expected] of balances) {
    const actual = await readDebtBalance(c, receivableId);
    if (
      actual.raw_outstanding_minor !== expected.raw_outstanding_minor ||
      actual.allocated_minor !== expected.allocated_minor ||
      actual.outstanding_minor !== expected.outstanding_minor
    )
      throw new DomainCommandError("FINANCIAL_CONSERVATION");
  }
  return { ids, events };
}
export async function applyCorrection(
  c: PoolClient,
  input: FinanceIdentity,
  i: NormalizedCorrection,
) {
  const before = await readPaymentBalance(c, i.paymentId),
    p = (
      await c.query<{
        gross_minor: string;
        confirmed_at: string;
        customer_id: string;
      }>(
        "SELECT gross_minor::text,confirmed_at::text,customer_id FROM app.payments WHERE id=$1",
        [i.paymentId],
      )
    ).rows[0];
  if (!p || before.currency !== i.currency)
    throw new DomainCommandError("FINANCIAL_TARGET_NOT_FOUND");
  if (
    (
      await c.query(
        "SELECT id FROM app.financial_corrections WHERE kind='VOID_DUPLICATE' AND payment_id=$1",
        [i.paymentId],
      )
    ).rowCount
  )
    throw new DomainCommandError("PAYMENT_ALREADY_INVALIDATED");
  let withdrawals = i.withdrawals;
  if (i.kind === "VOID_DUPLICATE") {
    if (
      i.paymentId === i.canonicalPaymentId ||
      i.amountMinor !== p.gross_minor ||
      before.reversed_minor !== "0"
    )
      throw new DomainCommandError("INVALID_DUPLICATE_CORRECTION");
    const canonical = await readPaymentBalance(c, i.canonicalPaymentId ?? "");
    const accounts = await externalCorrectionAccounts(c, [
      i.paymentId,
      i.canonicalPaymentId ?? "",
    ]);
    if (accounts.length > 1)
      throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
    if (
      (await externalCorrectionAccounts(c, [i.paymentId])).length &&
      (canonical.gross_minor !== p.gross_minor ||
        canonical.customer_id !== p.customer_id)
    )
      throw new DomainCommandError("EXTERNAL_IDENTITY_CONFLICT");
    if (
      canonical.currency !== i.currency ||
      (
        await c.query(
          "SELECT id FROM app.financial_corrections WHERE kind='VOID_DUPLICATE' AND (payment_id=$1 OR canonical_payment_id=$2)",
          [i.canonicalPaymentId, i.paymentId],
        )
      ).rowCount
    )
      throw new DomainCommandError("INVALID_CANONICAL_PAYMENT");
    withdrawals = (await allocationOrigins(c, i.paymentId))
      .filter((a) => BigInt(a.remaining_minor) > 0n)
      .map((a) => ({ allocationId: a.id, amountMinor: a.remaining_minor }));
  } else {
    const released = withdrawals.reduce(
        (s, w) => s + BigInt(w.amountMinor),
        0n,
      ),
      assigned = i.allocations.reduce((s, a) => s + BigInt(a.amountMinor), 0n);
    if (
      released !== BigInt(i.amountMinor) ||
      (i.kind === "REALLOCATE" && assigned !== released)
    )
      throw new DomainCommandError("CORRECTION_CONSERVATION");
  }
  const id = randomUUID(),
    effectiveAt = (
      await c.query<{ now: string }>("SELECT statement_timestamp()::text now")
    ).rows[0]?.now;
  if (!effectiveAt) throw new DomainCommandError("CLOCK_UNAVAILABLE");
  await c.query(
    "INSERT INTO app.financial_corrections(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,canonical_payment_id,currency,amount_minor,effective_at,kind,reason,evidence_reference) VALUES($1,$2,CASE WHEN app_private.context_mode()='SYSTEM' THEN 'PROVIDER' ELSE 'USER_ENTRY' END,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
    [
      id,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      i.paymentId,
      i.canonicalPaymentId,
      i.currency,
      i.amountMinor,
      effectiveAt,
      i.kind,
      i.reason,
      i.evidenceReference,
    ],
  );
  const w = await withdrawAllocations(
    c,
    input,
    i.paymentId,
    i.currency,
    withdrawals,
    { correctionId: id },
    effectiveAt,
  );
  const destination = i.canonicalPaymentId ?? i.paymentId;
  const confirmation = (
    await c.query<{ confirmed_at: string }>(
      "SELECT confirmed_at::text FROM app.payments WHERE id=$1",
      [destination],
    )
  ).rows[0];
  if (!confirmation) throw new DomainCommandError("FINANCIAL_TARGET_NOT_FOUND");
  const a = await allocate(
    c,
    input,
    destination,
    i.allocations,
    confirmation.confirmed_at,
    i.kind === "REALLOCATE" ? id : null,
  );
  const after = await readPaymentBalance(c, i.paymentId);
  if (
    i.kind === "VOID_DUPLICATE" &&
    (after.allocated_minor !== "0" || after.unallocated_minor !== "0")
  )
    throw new DomainCommandError("CORRECTION_CONSERVATION");
  const audit: FinanceAudit = {
    entityId: id,
    kind: "FINANCIAL_CORRECTION",
    event:
      i.kind === "VOID_DUPLICATE"
        ? "RECORD_DUPLICATE_CORRECTED"
        : `CORRECTION_${i.kind}`,
    before: { ...before },
    after: {
      ...after,
      paymentId: i.paymentId,
      canonicalPaymentId: i.canonicalPaymentId,
      amountMinor: i.amountMinor,
      evidenceReference: i.evidenceReference,
    },
    reason: i.reason,
  };
  return {
    id,
    ids: [...w.ids, ...a.ids],
    events: [audit, ...w.events, ...a.events],
  };
}
async function correct(
  pool: Pool,
  input: FinanceIdentity & Correction,
  name: string,
) {
  const i = normalizeCorrection(input);
  return financeCommand(pool, input, name, i, async (c) => {
    await lockCorrectionScope(c, [i]);
    const r = await applyCorrection(c, input, i);
    return {
      entityId: r.id,
      kind: "FINANCIAL_CORRECTION",
      event: "CORRECTION_RECORDED",
      after: { paymentId: i.paymentId },
      additionalIds: r.ids,
      auditEvents: r.events,
    };
  });
}
export const correctAllocation = (
  p: Pool,
  i: FinanceIdentity & Extract<Correction, { kind: "REALLOCATE" }>,
) => correct(p, i, "CorrectAllocation");
export const releaseAllocation = (
  p: Pool,
  i: FinanceIdentity & Extract<Correction, { kind: "RELEASE_ALLOCATION" }>,
) => correct(p, i, "ReleaseAllocation");
export const voidDuplicatePayment = (
  p: Pool,
  i: FinanceIdentity & Extract<Correction, { kind: "VOID_DUPLICATE" }>,
) => correct(p, i, "VoidDuplicatePayment");
export const correctDuplicatePayment = (
  p: Pool,
  i: FinanceIdentity & Extract<Correction, { kind: "VOID_DUPLICATE" }>,
) => correct(p, i, "CorrectDuplicatePayment");
export const correctPaymentRecord = (
  p: Pool,
  i: FinanceIdentity & Correction,
) => correct(p, i, "CorrectPaymentRecord");
