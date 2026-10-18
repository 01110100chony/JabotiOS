import "server-only";
import type { Pool } from "pg";
import { financeQuery, type FinanceQuery } from "./receivable-queries";
import { financeId } from "./receivables";
export type ReversalRow = {
  id: string;
  payment_id: string;
  currency: string;
  amount_minor: string;
  restorable_minor: string;
  kind: string;
  effective_at: string;
  evidence_reference: string;
};
function reversals(
  pool: Pool,
  input: FinanceQuery & {
    paymentId?: string;
    reversalId?: string;
    offset?: number;
  },
  name: string,
) {
  if (input.paymentId) financeId(input.paymentId);
  if (input.reversalId) financeId(input.reversalId);
  return financeQuery(
    pool,
    input,
    name,
    async (c) =>
      (
        await c.query<ReversalRow>(
          "SELECT r.id,r.payment_id,r.currency,r.amount_minor::text,(r.amount_minor-coalesce(s.amount,0))::text restorable_minor,r.kind,r.effective_at::text,r.evidence_reference FROM app.payment_reversals r LEFT JOIN(SELECT organization_id,payment_reversal_id,sum(amount_minor) amount FROM app.payment_restorations GROUP BY organization_id,payment_reversal_id)s ON s.organization_id=r.organization_id AND s.payment_reversal_id=r.id WHERE ($1::uuid IS NULL OR r.payment_id=$1) AND ($2::uuid IS NULL OR r.id=$2) ORDER BY r.effective_at DESC,r.id LIMIT 50 OFFSET $3",
          [
            input.paymentId ?? null,
            input.reversalId ?? null,
            Math.max(0, input.offset ?? 0),
          ],
        )
      ).rows,
  );
}
export const effectiveReversals = (
  p: Pool,
  i: FinanceQuery & { paymentId: string; offset?: number },
) => reversals(p, i, "EffectiveReversals");
export const reversalRestorableBalance = async (
  p: Pool,
  i: FinanceQuery & { reversalId: string },
) => (await reversals(p, i, "ReversalRestorableBalance"))[0] ?? null;
export const reversalRemainingBalance = async (
  p: Pool,
  i: FinanceQuery & { reversalId: string },
) => (await reversals(p, i, "ReversalRemainingBalance"))[0] ?? null;
export function restorations(
  pool: Pool,
  input: FinanceQuery & { paymentId: string; offset?: number },
) {
  financeId(input.paymentId);
  return financeQuery(
    pool,
    input,
    "Restorations",
    async (c) =>
      (
        await c.query<{
          id: string;
          payment_reversal_id: string;
          amount_minor: string;
          effective_at: string;
          evidence_reference: string;
          reversal_kind: string;
          reversal_effective_at: string;
        }>(
          "SELECT s.id,s.payment_reversal_id,s.amount_minor::text,s.effective_at::text,s.evidence_reference,r.kind reversal_kind,r.effective_at::text reversal_effective_at FROM app.payment_restorations s JOIN app.payment_reversals r ON r.organization_id=s.organization_id AND r.id=s.payment_reversal_id WHERE s.payment_id=$1 ORDER BY s.effective_at DESC,s.id LIMIT 50 OFFSET $2",
          [input.paymentId, Math.max(0, input.offset ?? 0)],
        )
      ).rows,
  );
}
export function reversalAllocationEffects(
  pool: Pool,
  input: FinanceQuery & { reversalId: string; offset?: number },
) {
  financeId(input.reversalId);
  return financeQuery(
    pool,
    input,
    "ReversalAllocationEffects",
    async (c) =>
      (
        await c.query<{
          id: string;
          allocation_id: string;
          receivable_id: string;
          amount_minor: string;
          effective_at: string;
        }>(
          "SELECT x.id,x.allocation_id,a.receivable_id,x.amount_minor::text,x.effective_at::text FROM app.allocation_reversals x JOIN app.payment_allocations a ON a.organization_id=x.organization_id AND a.id=x.allocation_id WHERE x.payment_reversal_id=$1 ORDER BY x.effective_at,x.id LIMIT 50 OFFSET $2",
          [input.reversalId, Math.max(0, input.offset ?? 0)],
        )
      ).rows,
  );
}
