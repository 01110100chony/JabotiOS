import "server-only";
import type { Pool } from "pg";
import { financeQuery, type FinanceQuery } from "./receivable-queries";
import { financeId } from "./receivables";
import { readPaymentBalance } from "./payments";
export type CanonicalPayment = {
  payment_id: string;
  customer_id: string;
  currency: string;
  gross_minor: string;
  confirmed_at: string;
  source: string;
  method: string;
  payer_name_snapshot: string;
  manual_reference: string | null;
  allocated_minor: string;
  unallocated_minor: string;
  status: string;
};
export function paymentBalance(
  pool: Pool,
  input: FinanceQuery & { paymentId: string },
) {
  financeId(input.paymentId);
  return financeQuery(pool, input, "PaymentBalance", (c) =>
    readPaymentBalance(c, input.paymentId),
  );
}
export function canonicalPayments(
  pool: Pool,
  input: FinanceQuery & {
    offset?: number;
    limit?: number;
    unallocatedOnly?: boolean;
  },
) {
  return financeQuery(
    pool,
    input,
    input.unallocatedOnly ? "UnallocatedPayments" : "CanonicalPayments",
    async (c) =>
      (
        await c.query<CanonicalPayment>(
          "SELECT p.payment_id,p.customer_id,p.currency,p.gross_minor::text,p.confirmed_at::text,p.source,p.method,p.payer_name_snapshot,p.manual_reference,b.allocated_minor::text,b.unallocated_minor::text,b.status FROM app_read.canonical_payment_facts p JOIN app_read.payment_balances b ON b.organization_id=p.organization_id AND b.payment_id=p.payment_id WHERE (NOT $1 OR b.unallocated_minor>0) ORDER BY p.confirmed_at DESC,p.payment_id LIMIT $2 OFFSET $3",
          [
            input.unallocatedOnly ?? false,
            Math.max(1, Math.min(input.limit ?? 25, 100)),
            Math.max(0, input.offset ?? 0),
          ],
        )
      ).rows,
  );
}
export const unallocatedPayments = (
  pool: Pool,
  input: FinanceQuery & { offset?: number; limit?: number },
) => canonicalPayments(pool, { ...input, unallocatedOnly: true });
export type AllocationRow = {
  id: string;
  payment_id: string;
  receivable_id: string;
  amount_minor: string;
  currency: string;
  effective_at: string;
  third_party_reason: string | null;
  description: string;
  remaining_minor: string;
};
export function paymentAllocations(
  pool: Pool,
  input: FinanceQuery & { paymentId: string; offset?: number; limit?: number },
) {
  financeId(input.paymentId);
  return financeQuery(
    pool,
    input,
    "PaymentAllocations",
    async (c) =>
      (
        await c.query<AllocationRow>(
          "SELECT a.id,a.payment_id,a.receivable_id,a.amount_minor::text,a.currency,a.effective_at::text,a.third_party_reason,r.description,(a.amount_minor-coalesce((SELECT sum(x.amount_minor) FROM app.allocation_reversals x WHERE x.organization_id=a.organization_id AND x.allocation_id=a.id),0))::text remaining_minor FROM app.payment_allocations a JOIN app.receivables r ON r.organization_id=a.organization_id AND r.id=a.receivable_id WHERE a.payment_id=$1 ORDER BY a.effective_at,a.id LIMIT $2 OFFSET $3",
          [
            input.paymentId,
            Math.max(1, Math.min(input.limit ?? 50, 100)),
            Math.max(0, input.offset ?? 0),
          ],
        )
      ).rows,
  );
}
export function receivableAllocations(
  pool: Pool,
  input: FinanceQuery & {
    receivableId: string;
    offset?: number;
    limit?: number;
  },
) {
  financeId(input.receivableId);
  return financeQuery(
    pool,
    input,
    "ReceivableAllocations",
    async (c) =>
      (
        await c.query<AllocationRow>(
          "SELECT a.id,a.payment_id,a.receivable_id,a.amount_minor::text,a.currency,a.effective_at::text,a.third_party_reason,r.description,(a.amount_minor-coalesce((SELECT sum(x.amount_minor) FROM app.allocation_reversals x WHERE x.organization_id=a.organization_id AND x.allocation_id=a.id),0))::text remaining_minor FROM app.payment_allocations a JOIN app.receivables r ON r.organization_id=a.organization_id AND r.id=a.receivable_id WHERE a.receivable_id=$1 ORDER BY a.effective_at,a.id LIMIT $2 OFFSET $3",
          [
            input.receivableId,
            Math.max(1, Math.min(input.limit ?? 50, 100)),
            Math.max(0, input.offset ?? 0),
          ],
        )
      ).rows,
  );
}
