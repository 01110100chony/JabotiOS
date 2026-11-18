import "server-only";
import type { Pool } from "pg";
import { financeQuery, type FinanceQuery } from "./receivable-queries";
import { financeId, requireFinance } from "./receivables";
import { withTransactionContext } from "../db/transaction-context";
export type CorrectionRow = {
  id: string;
  kind: string;
  payment_id: string;
  canonical_payment_id: string | null;
  amount_minor: string;
  effective_at: string;
  reason: string;
  evidence_reference: string;
};
export function correctionHistory(
  pool: Pool,
  input: FinanceQuery & { paymentId: string; offset?: number },
) {
  financeId(input.paymentId);
  return financeQuery(
    pool,
    input,
    "CorrectionHistory",
    async (c) =>
      (
        await c.query<CorrectionRow>(
          "SELECT id,kind,payment_id,canonical_payment_id,amount_minor::text,effective_at::text,reason,evidence_reference FROM app.financial_corrections WHERE payment_id=$1 ORDER BY effective_at DESC,id LIMIT 50 OFFSET $2",
          [input.paymentId, Math.max(0, input.offset ?? 0)],
        )
      ).rows,
  );
}
export function canonicalPaymentResolution(
  pool: Pool,
  input: FinanceQuery & { paymentId: string },
) {
  financeId(input.paymentId);
  return financeQuery(
    pool,
    input,
    "CanonicalPaymentResolution",
    async (c) =>
      (
        await c.query<{ payment_id: string; canonical_payment_id: string }>(
          "SELECT p.id payment_id,coalesce(c.canonical_payment_id,p.id) canonical_payment_id FROM app.payments p LEFT JOIN app.financial_corrections c ON c.organization_id=p.organization_id AND c.payment_id=p.id AND c.kind='VOID_DUPLICATE' WHERE p.id=$1",
          [input.paymentId],
        )
      ).rows[0] ?? null,
  );
}
export type AdjustmentRow = {
  id: string;
  kind: string;
  amount_minor: string;
  remaining_minor: string;
  original_adjustment_id: string | null;
  effective_at: string;
  reason: string;
  evidence_reference: string;
};
export function commercialAdjustmentHistory(
  pool: Pool,
  input: FinanceQuery & { receivableId: string; offset?: number },
) {
  financeId(input.receivableId);
  return financeQuery(
    pool,
    input,
    "CommercialAdjustmentHistory",
    async (c) =>
      (
        await c.query<AdjustmentRow>(
          "SELECT a.id,a.kind,a.amount_minor::text,(a.amount_minor-coalesce(v.amount,0))::text remaining_minor,a.original_adjustment_id,a.effective_at::text,a.reason,a.evidence_reference FROM app.receivable_adjustments a LEFT JOIN(SELECT organization_id,original_adjustment_id,sum(amount_minor) amount FROM app.receivable_adjustments GROUP BY organization_id,original_adjustment_id)v ON v.organization_id=a.organization_id AND v.original_adjustment_id=a.id WHERE a.receivable_id=$1 ORDER BY a.effective_at DESC,a.id LIMIT 50 OFFSET $2",
          [input.receivableId, Math.max(0, input.offset ?? 0)],
        )
      ).rows,
  );
}
export function writeOffBalance(
  pool: Pool,
  input: FinanceQuery & { receivableId: string },
) {
  financeId(input.receivableId);
  return financeQuery(
    pool,
    input,
    "WriteOffBalance",
    async (c) =>
      (
        await c.query<{
          written_off_minor: string;
          credit_minor: string;
          debit_minor: string;
          settlement_reason: string | null;
        }>(
          "SELECT written_off_minor::text,credit_minor::text,debit_minor::text,settlement_reason FROM app_read.receivable_balances WHERE receivable_id=$1",
          [input.receivableId],
        )
      ).rows[0] ?? null,
  );
}
export function allocationRemainingAmount(
  pool: Pool,
  input: FinanceQuery & { allocationId: string },
) {
  financeId(input.allocationId);
  return financeQuery(
    pool,
    input,
    "AllocationRemainingAmount",
    async (c) =>
      (
        await c.query<{ remaining_minor: string }>(
          "SELECT (a.amount_minor-coalesce((SELECT sum(x.amount_minor) FROM app.allocation_reversals x WHERE x.organization_id=a.organization_id AND x.allocation_id=a.id),0))::text remaining_minor FROM app.payment_allocations a WHERE a.id=$1",
          [input.allocationId],
        )
      ).rows[0] ?? null,
  );
}
// Financial correction cutoffs only. The analytics metric catalog remains M14.
export async function correctionSnapshot(
  pool: Pool,
  input: FinanceQuery & { effectiveCutoff: string; knowledgeCutoff: string },
) {
  for (const value of [input.effectiveCutoff, input.knowledgeCutoff])
    if (
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/u.test(value) ||
      !Number.isFinite(Date.parse(value))
    )
      throw Error("INVALID_CUTOFF");
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "CanonicalPaymentResolution",
    },
    async (c) => {
      await requireFinance(c);
      const rows = (
        await c.query<{
          payment_id: string;
          gross_minor: string;
          allocated_minor: string;
          unallocated_minor: string;
          reversed_minor: string;
          restated_gross_minor: string;
        }>(
          `WITH a AS(SELECT organization_id,payment_id,sum(amount_minor) amount FROM app.payment_allocations WHERE effective_at<=$1 AND created_at<=$2 GROUP BY organization_id,payment_id),x AS(SELECT organization_id,payment_id,sum(amount_minor) amount FROM app.allocation_reversals WHERE effective_at<=$1 AND created_at<=$2 GROUP BY organization_id,payment_id)
,r AS(SELECT organization_id,payment_id,sum(amount_minor) amount FROM app.payment_reversals WHERE effective_at<=$1 AND created_at<=$2 GROUP BY organization_id,payment_id),s AS(SELECT organization_id,payment_id,sum(amount_minor) amount FROM app.payment_restorations WHERE effective_at<=$1 AND created_at<=$2 GROUP BY organization_id,payment_id)
SELECT p.id payment_id,(CASE WHEN EXISTS(SELECT 1 FROM app.financial_corrections v WHERE v.organization_id=p.organization_id AND v.payment_id=p.id AND v.kind='VOID_DUPLICATE' AND v.effective_at<=$1 AND v.created_at<=$2) THEN 0 ELSE p.gross_minor END)::text gross_minor,(coalesce(a.amount,0)-coalesce(x.amount,0))::text allocated_minor,(CASE WHEN EXISTS(SELECT 1 FROM app.financial_corrections v WHERE v.organization_id=p.organization_id AND v.payment_id=p.id AND v.kind='VOID_DUPLICATE' AND v.effective_at<=$1 AND v.created_at<=$2) THEN 0 ELSE p.gross_minor END-coalesce(r.amount,0)+coalesce(s.amount,0)-coalesce(a.amount,0)+coalesce(x.amount,0))::text unallocated_minor,(coalesce(r.amount,0)-coalesce(s.amount,0))::text reversed_minor,(CASE WHEN EXISTS(SELECT 1 FROM app.financial_corrections v WHERE v.organization_id=p.organization_id AND v.payment_id=p.id AND v.kind='VOID_DUPLICATE' AND v.created_at<=$2) THEN 0 ELSE p.gross_minor END)::text restated_gross_minor
FROM app.payments p LEFT JOIN a ON a.organization_id=p.organization_id AND a.payment_id=p.id LEFT JOIN x ON x.organization_id=p.organization_id AND x.payment_id=p.id LEFT JOIN r ON r.organization_id=p.organization_id AND r.payment_id=p.id LEFT JOIN s ON s.organization_id=p.organization_id AND s.payment_id=p.id WHERE p.confirmed_at<=$1 AND p.created_at<=$2 ORDER BY p.id`,
          [input.effectiveCutoff, input.knowledgeCutoff],
        )
      ).rows;
      return rows;
    },
    "REPEATABLE_READ_READ_ONLY",
  );
}
