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
export type PaymentMethod =
  "PIX" | "CASH" | "TRANSFER" | "BOLETO" | "CARD" | "OTHER";
export type AllocationRequest = {
  receivableId: string;
  amountMinor: string;
  thirdPartyReason?: string;
  thirdPartyEvidence?: string;
};
export type ManualPaymentInput = FinanceIdentity & {
  customerId: string;
  currency: string;
  grossMinor: string;
  confirmedAt: string;
  method: PaymentMethod;
  payerName: string;
  manualReference?: string;
  allocations?: AllocationRequest[];
};
export type PaymentResult = {
  paymentId: string;
  allocationIds: string[];
  replayed: boolean;
};
export type PaymentBalance = {
  payment_id: string;
  customer_id: string;
  currency: string;
  gross_minor: string;
  reversed_minor: string;
  allocated_minor: string;
  unallocated_minor: string;
  status: string;
};
export type DebtBalance = {
  receivable_id: string;
  customer_id: string;
  currency: string;
  principal_minor: string;
  allocated_minor: string;
  outstanding_minor: string;
  issued_at: string;
  raw_outstanding_minor: string;
};
export async function readPaymentBalance(
  c: PoolClient,
  id: string,
): Promise<PaymentBalance> {
  const r = (
    await c.query<PaymentBalance>(
      "SELECT payment_id,customer_id,currency,gross_minor::text,reversed_minor::text,allocated_minor::text,unallocated_minor::text,status FROM app_read.payment_balances WHERE payment_id=$1",
      [id],
    )
  ).rows[0];
  if (!r) throw new DomainCommandError("FINANCIAL_TARGET_NOT_FOUND");
  if (
    BigInt(r.unallocated_minor) < 0n ||
    BigInt(r.allocated_minor) < 0n ||
    BigInt(r.gross_minor) < 0n ||
    BigInt(r.reversed_minor) < 0n ||
    BigInt(r.reversed_minor) > BigInt(r.gross_minor)
  )
    throw new DomainCommandError("FINANCIAL_CONSERVATION");
  return r;
}
export async function readDebtBalance(
  c: PoolClient,
  id: string,
): Promise<DebtBalance> {
  const r = (
    await c.query<DebtBalance>(
      "SELECT b.receivable_id,b.customer_id,b.currency,b.principal_minor::text,b.allocated_minor::text,b.outstanding_minor::text,b.raw_outstanding_minor::text,r.issued_at::text FROM app_read.receivable_balances b JOIN app.receivables r ON r.organization_id=b.organization_id AND r.id=b.receivable_id WHERE r.id=$1",
      [id],
    )
  ).rows[0];
  if (!r) throw new DomainCommandError("FINANCIAL_TARGET_NOT_FOUND");
  if (BigInt(r.raw_outstanding_minor) < 0n || BigInt(r.allocated_minor) < 0n)
    throw new DomainCommandError("FINANCIAL_CONSERVATION");
  return r;
}
function currency(value: string) {
  if (value !== "BRL") throw new DomainCommandError("CURRENCY_MISMATCH");
  return value;
}
export function normalizedAllocations(
  input: AllocationRequest[],
  value: string,
) {
  if (!Array.isArray(input) || input.length > 100)
    throw new DomainCommandError("INVALID_ALLOCATIONS");
  return input.map((a) => ({
    receivableId: financeId(a.receivableId),
    amountMinor: positiveMoney(a.amountMinor, currency(value)),
    thirdPartyReason: a.thirdPartyReason
      ? financeText(a.thirdPartyReason)
      : null,
    thirdPartyEvidence: a.thirdPartyEvidence
      ? financeText(a.thirdPartyEvidence, 512)
      : null,
  }));
}
type NormalizedAllocation = ReturnType<typeof normalizedAllocations>[number];
export async function assertAllocationChronology(
  c: PoolClient,
  effectiveAt: string,
  confirmedAt: string,
  issuedAt: string,
): Promise<void> {
  if (
    !(
      await c.query<{ valid: boolean }>(
        "SELECT $1::timestamptz >= $2::timestamptz AND $1::timestamptz >= $3::timestamptz AS valid",
        [effectiveAt, confirmedAt, issuedAt],
      )
    ).rows[0]?.valid
  )
    throw new DomainCommandError("INVALID_FINANCIAL_CHRONOLOGY");
}
export async function allocate(
  c: PoolClient,
  input: FinanceProvenance,
  paymentId: string,
  requests: NormalizedAllocation[],
  confirmedAt: string,
  correctionId: string | null = null,
): Promise<{ ids: string[]; events: FinanceAudit[] }> {
  const payment = await readPaymentBalance(c, paymentId);
  const time = (
    await c.query<{ now: string; confirmed: boolean }>(
      "SELECT statement_timestamp()::text AS now,statement_timestamp()>=$1::timestamptz AS confirmed",
      [confirmedAt],
    )
  ).rows[0];
  if (!time) throw new DomainCommandError("CLOCK_UNAVAILABLE");
  const now = time.now;
  if (!time.confirmed)
    throw new DomainCommandError("INVALID_FINANCIAL_CHRONOLOGY");
  const ids: string[] = [],
    events: FinanceAudit[] = [];
  for (const a of requests) {
    const before = await readPaymentBalance(c, paymentId),
      debt = await readDebtBalance(c, a.receivableId),
      amount = BigInt(a.amountMinor);
    if (debt.currency !== payment.currency)
      throw new DomainCommandError("CURRENCY_MISMATCH");
    await assertAllocationChronology(c, now, confirmedAt, debt.issued_at);
    if (amount > BigInt(before.unallocated_minor))
      throw new DomainCommandError("INSUFFICIENT_UNALLOCATED");
    if (amount > BigInt(debt.outstanding_minor))
      throw new DomainCommandError("EXCEEDS_OUTSTANDING");
    const thirdParty = debt.customer_id !== payment.customer_id;
    if (thirdParty && (!a.thirdPartyReason || !a.thirdPartyEvidence))
      throw new DomainCommandError("THIRD_PARTY_EVIDENCE_REQUIRED");
    const id = randomUUID();
    await c.query(
      "INSERT INTO app.payment_allocations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,receivable_id,currency,amount_minor,effective_at,third_party_reason,correction_id) VALUES($1,$2,CASE WHEN app_private.context_mode()='SYSTEM' THEN 'PROVIDER' ELSE 'USER_ENTRY' END,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [
        id,
        input.organizationId,
        input.correlationId,
        input.clientOperationId,
        paymentId,
        a.receivableId,
        payment.currency,
        a.amountMinor,
        now,
        a.thirdPartyReason,
        correctionId,
      ],
    );
    ids.push(id);
    const after = await readPaymentBalance(c, paymentId),
      afterDebt = await readDebtBalance(c, a.receivableId);
    events.push({
      entityId: id,
      kind: "PAYMENT_ALLOCATION",
      event: "PAYMENT_ALLOCATED",
      before: {
        grossMinor: before.gross_minor,
        reversedMinor: before.reversed_minor,
        allocatedMinor: before.allocated_minor,
        unallocatedMinor: before.unallocated_minor,
        outstandingMinor: debt.outstanding_minor,
      },
      after: {
        paymentId,
        receivableId: a.receivableId,
        amountMinor: a.amountMinor,
        currency: payment.currency,
        payerCustomerId: payment.customer_id,
        debtorCustomerId: debt.customer_id,
        grossMinor: after.gross_minor,
        reversedMinor: after.reversed_minor,
        allocatedMinor: after.allocated_minor,
        unallocatedMinor: after.unallocated_minor,
        outstandingMinor: afterDebt.outstanding_minor,
      },
      ...(a.thirdPartyReason ? { reason: a.thirdPartyReason } : {}),
    });
    if (thirdParty)
      events.push({
        entityId: id,
        kind: "PAYMENT_ALLOCATION",
        event: "THIRD_PARTY_ALLOCATION_APPROVED",
        after: {
          paymentId,
          receivableId: a.receivableId,
          amountMinor: a.amountMinor,
          payerCustomerId: payment.customer_id,
          debtorCustomerId: debt.customer_id,
          evidenceReference: a.thirdPartyEvidence,
        },
        reason: a.thirdPartyReason ?? "",
      });
  }
  return { ids, events };
}
export async function recordManualPayment(
  pool: Pool,
  input: ManualPaymentInput,
): Promise<PaymentResult> {
  const customerId = financeId(input.customerId),
    grossMinor = positiveMoney(input.grossMinor, currency(input.currency)),
    payerName = financeText(input.payerName, 200),
    manualReference = input.manualReference
      ? financeText(input.manualReference, 512)
      : null;
  if (
    !["PIX", "CASH", "TRANSFER", "BOLETO", "CARD", "OTHER"].includes(
      input.method,
    )
  )
    throw new DomainCommandError("INVALID_PAYMENT_METHOD");
  if (
    typeof input.confirmedAt !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/u.test(
      input.confirmedAt,
    ) ||
    !Number.isFinite(Date.parse(input.confirmedAt))
  )
    throw new DomainCommandError("INVALID_CONFIRMATION_DATE");
  civilDate(input.confirmedAt.slice(0, 10));
  const confirmedAt = new Date(input.confirmedAt).toISOString(),
    allocations = normalizedAllocations(
      input.allocations ?? [],
      input.currency,
    );
  const r = await financeCommand(
    pool,
    input,
    "RecordManualPayment",
    {
      customerId,
      currency: input.currency,
      grossMinor,
      confirmedAt,
      method: input.method,
      payerName,
      manualReference,
      allocations,
    },
    async (c) => {
      if (
        !(
          await c.query(
            "SELECT id FROM app.customers WHERE id=$1 AND status='ACTIVE'",
            [customerId],
          )
        ).rowCount
      )
        throw new DomainCommandError("CUSTOMER_NOT_FOUND");
      const time = (
        await c.query<{ valid: boolean }>(
          "SELECT $1::timestamptz<=statement_timestamp() AS valid",
          [confirmedAt],
        )
      ).rows[0];
      if (!time?.valid)
        throw new DomainCommandError("INVALID_FINANCIAL_CHRONOLOGY");
      const id = randomUUID();
      await c.query(
        "INSERT INTO app.payments(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,currency,gross_minor,confirmed_at,source,method,payer_name_snapshot,manual_reference) VALUES($1,$2,CASE WHEN app_private.context_mode()='SYSTEM' THEN 'PROVIDER' ELSE 'USER_ENTRY' END,$3,$4,$5,$6,$7,$8,'MANUAL',$9,$10,$11)",
        [
          id,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          customerId,
          input.currency,
          grossMinor,
          confirmedAt,
          input.method,
          payerName,
          manualReference,
        ],
      );
      await c.query(
        "SELECT app_private.lock_financial_rows('PAYMENT',$1::uuid[])",
        [[id]],
      );
      await c.query(
        "SELECT app_private.lock_financial_rows('RECEIVABLE',$1::uuid[])",
        [[...new Set(allocations.map((a) => a.receivableId))].sort()],
      );
      const initial: FinanceAudit = {
        entityId: id,
        kind: "PAYMENT",
        event: "PAYMENT_RECORDED",
        after: {
          customerId,
          grossMinor,
          reversedMinor: "0",
          allocatedMinor: "0",
          unallocatedMinor: grossMinor,
          currency: input.currency,
          confirmedAt,
          method: input.method,
          source: "MANUAL",
        },
      };
      const a = await allocate(c, input, id, allocations, confirmedAt);
      return {
        ...initial,
        additionalIds: a.ids,
        auditEvents: [initial, ...a.events],
      };
    },
  );
  return {
    paymentId: r.entityId,
    allocationIds: r.resultIds.slice(1),
    replayed: r.replayed,
  };
}
export async function allocatePayment(
  pool: Pool,
  input: FinanceIdentity & {
    paymentId: string;
    currency: string;
    allocations: AllocationRequest[];
  },
): Promise<PaymentResult> {
  const paymentId = financeId(input.paymentId),
    allocations = normalizedAllocations(
      input.allocations,
      currency(input.currency),
    );
  if (!allocations.length) throw new DomainCommandError("INVALID_ALLOCATIONS");
  const r = await financeCommand(
    pool,
    input,
    "AllocatePayment",
    { paymentId, currency: input.currency, allocations },
    async (c) => {
      await c.query(
        "SELECT app_private.lock_financial_rows('PAYMENT',$1::uuid[])",
        [[paymentId]],
      );
      await c.query(
        "SELECT app_private.lock_financial_rows('RECEIVABLE',$1::uuid[])",
        [[...new Set(allocations.map((a) => a.receivableId))].sort()],
      );
      const p = (
        await c.query<{ confirmed_at: string; currency: string }>(
          "SELECT confirmed_at::text,currency FROM app.payments WHERE id=$1",
          [paymentId],
        )
      ).rows[0];
      if (!p) throw new DomainCommandError("FINANCIAL_TARGET_NOT_FOUND");
      if (p.currency !== input.currency)
        throw new DomainCommandError("CURRENCY_MISMATCH");
      const a = await allocate(
        c,
        input,
        paymentId,
        allocations,
        p.confirmed_at,
      );
      return {
        entityId: paymentId,
        kind: "PAYMENT",
        event: "PAYMENT_ALLOCATED",
        after: { paymentId },
        additionalIds: a.ids,
        auditEvents: a.events,
      };
    },
  );
  return {
    paymentId: r.entityId,
    allocationIds: r.resultIds.slice(1),
    replayed: r.replayed,
  };
}
