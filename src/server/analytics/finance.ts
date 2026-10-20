import "server-only";
import type { PoolClient } from "pg";
import { metric, type Metric, type QueryParameters } from "./model";

// $1/$2 are separately converted civil boundaries, $3 inclusive balance T,
// $4 knowledge K, $5 timezone, $6 worker scope. Never use current balance views
// for historical money. Each aggregate has its own fact grain before any join.
export const financialCtes = `
WITH adjustments AS (
 SELECT a.*,coalesce(o.kind,a.kind) original_kind,
   CASE WHEN a.kind='ADJUSTMENT_REVERSAL' THEN -a.amount_minor ELSE a.amount_minor END signed_amount
 FROM app.receivable_adjustments a
 LEFT JOIN app.receivable_adjustments o ON o.organization_id=a.organization_id AND o.id=a.original_adjustment_id AND o.created_at<=$4
 WHERE a.created_at<=$4
), billed_facts AS (
 SELECT r.id receivable_id,r.customer_id,r.recurrence_occurrence_id,r.issued_at at,r.principal_minor amount,'PRINCIPAL' kind
 FROM app.receivables r WHERE r.created_at<=$4
 UNION ALL
 SELECT r.id,r.customer_id,r.recurrence_occurrence_id,a.effective_at,
 CASE WHEN a.original_kind='DEBIT' THEN a.signed_amount ELSE -a.signed_amount END,a.original_kind
 FROM adjustments a JOIN app.receivables r ON r.organization_id=a.organization_id AND r.id=a.receivable_id AND r.created_at<=$4
 WHERE a.original_kind IN ('DEBIT','CREDIT','CANCEL')
), payment_facts AS (
 SELECT p.id payment_id,p.customer_id,p.confirmed_at at,p.gross_minor amount,'PAYMENT' kind
 FROM app.payments p WHERE p.created_at<=$4 AND NOT EXISTS (
 SELECT 1 FROM app.financial_corrections v WHERE v.organization_id=p.organization_id AND v.payment_id=p.id AND v.kind='VOID_DUPLICATE' AND v.created_at<=$4)
 UNION ALL
 SELECT p.id,p.customer_id,r.effective_at,-r.amount_minor,r.kind FROM app.payment_reversals r JOIN app.payments p ON p.organization_id=r.organization_id AND p.id=r.payment_id AND p.created_at<=$4 WHERE r.created_at<=$4
 UNION ALL
 SELECT p.id,p.customer_id,s.effective_at,s.amount_minor,'RESTORATION' FROM app.payment_restorations s JOIN app.payments p ON p.organization_id=s.organization_id AND p.id=s.payment_id AND p.created_at<=$4 WHERE s.created_at<=$4
), allocation_delta AS (
 SELECT a.organization_id,a.payment_id,a.receivable_id,a.effective_at at,a.amount_minor amount
 FROM app.payment_allocations a WHERE a.created_at<=$4
 UNION ALL
 SELECT x.organization_id,x.payment_id,a.receivable_id,x.effective_at,-x.amount_minor
 FROM app.allocation_reversals x JOIN app.payment_allocations a ON a.organization_id=x.organization_id AND a.id=x.allocation_id AND a.created_at<=$4 WHERE x.created_at<=$4
), allocated_receivable AS (
 SELECT organization_id,receivable_id,sum(amount) amount FROM allocation_delta WHERE at<=$3 GROUP BY organization_id,receivable_id
), adjusted_receivable AS (
 SELECT organization_id,receivable_id,sum(CASE WHEN original_kind='DEBIT' THEN signed_amount ELSE -signed_amount END) amount
 FROM adjustments WHERE effective_at<=$3 GROUP BY organization_id,receivable_id
), debt AS (
 SELECT r.id,r.customer_id,r.due_date,r.principal_minor+coalesce(j.amount,0)-coalesce(a.amount,0) outstanding
 FROM app.receivables r LEFT JOIN adjusted_receivable j ON j.organization_id=r.organization_id AND j.receivable_id=r.id
 LEFT JOIN allocated_receivable a ON a.organization_id=r.organization_id AND a.receivable_id=r.id
 WHERE r.created_at<=$4 AND r.issued_at<=$3
), fee_eligible AS (
 SELECT o.* FROM app.payment_observations o WHERE o.kind='FEE_KNOWN' AND o.created_at<=$4 AND o.observed_at<=$4
), cohort AS (
 SELECT p.*,f.fee_minor FROM app.payments p LEFT JOIN fee_eligible f ON f.organization_id=p.organization_id AND f.payment_id=p.id
 AND NOT EXISTS(SELECT 1 FROM fee_eligible n WHERE n.organization_id=f.organization_id AND n.supersedes_id=f.id)
 WHERE p.created_at<=$4 AND p.confirmed_at>=$1 AND p.confirmed_at<$2
 AND NOT EXISTS(SELECT 1 FROM app.financial_corrections v WHERE v.organization_id=p.organization_id AND v.payment_id=p.id AND v.kind='VOID_DUPLICATE' AND v.created_at<=$4)
), payment_snapshot AS (
 SELECT p.id,p.customer_id,
 (CASE WHEN EXISTS(SELECT 1 FROM app.financial_corrections v WHERE v.organization_id=p.organization_id AND v.payment_id=p.id AND v.kind='VOID_DUPLICATE' AND v.created_at<=$4 AND v.effective_at<=$3) THEN 0 ELSE p.gross_minor END)
 -coalesce((SELECT sum(r.amount_minor) FROM app.payment_reversals r WHERE r.organization_id=p.organization_id AND r.payment_id=p.id AND r.created_at<=$4 AND r.effective_at<=$3),0)
 +coalesce((SELECT sum(s.amount_minor) FROM app.payment_restorations s WHERE s.organization_id=p.organization_id AND s.payment_id=p.id AND s.created_at<=$4 AND s.effective_at<=$3),0) net
 FROM app.payments p WHERE p.created_at<=$4 AND p.confirmed_at<=$3
)
`;
export async function financeMetrics(
  c: PoolClient,
  p: QueryParameters,
): Promise<Metric[]> {
  const row = (
    await c.query<{
      principal: string;
      debits: string;
      credits: string;
      cancellations: string;
      billed: string;
      gross: string;
      refund: string;
      chargeback: string;
      other: string;
      restorations: string;
      net: string;
      fee: string;
      known_net: string;
      coverage_count: string;
      cohort_count: string;
      coverage_amount: string;
      cohort_amount: string;
      outstanding: string;
      overdue: string;
      invalid: boolean;
      writeoff: string;
      writeoff_reversals: string;
      correction_bridge: string;
    }>(
      `${financialCtes}
 SELECT
 coalesce((SELECT sum(amount) FROM billed_facts WHERE at>=$1 AND at<$2 AND kind='PRINCIPAL'),0)::text principal,
 coalesce((SELECT sum(amount) FROM billed_facts WHERE at>=$1 AND at<$2 AND kind='DEBIT'),0)::text debits,
 coalesce((SELECT -sum(amount) FROM billed_facts WHERE at>=$1 AND at<$2 AND kind='CREDIT'),0)::text credits,
 coalesce((SELECT -sum(amount) FROM billed_facts WHERE at>=$1 AND at<$2 AND kind='CANCEL'),0)::text cancellations,
 coalesce((SELECT sum(amount) FROM billed_facts WHERE at>=$1 AND at<$2),0)::text billed,
 coalesce((SELECT sum(amount) FROM payment_facts WHERE at>=$1 AND at<$2 AND kind='PAYMENT'),0)::text gross,
 coalesce((SELECT -sum(amount) FROM payment_facts WHERE at>=$1 AND at<$2 AND kind='REFUND'),0)::text refund,
 coalesce((SELECT -sum(amount) FROM payment_facts WHERE at>=$1 AND at<$2 AND kind='CHARGEBACK'),0)::text chargeback,
 coalesce((SELECT -sum(amount) FROM payment_facts WHERE at>=$1 AND at<$2 AND kind='PRINCIPAL_REVERSAL'),0)::text other,
 coalesce((SELECT sum(amount) FROM payment_facts WHERE at>=$1 AND at<$2 AND kind='RESTORATION'),0)::text restorations,
 coalesce((SELECT sum(amount) FROM payment_facts WHERE at>=$1 AND at<$2),0)::text net,
 coalesce((SELECT sum(fee_minor) FROM cohort),0)::text fee,
 coalesce((SELECT sum(f.amount) FROM payment_facts f WHERE f.at>=$1 AND f.at<$2 AND (EXISTS(SELECT 1 FROM cohort c WHERE c.id=f.payment_id AND c.fee_minor IS NOT NULL) OR (f.kind<>'PAYMENT' AND NOT EXISTS(SELECT 1 FROM cohort c WHERE c.id=f.payment_id)))),0)::text known_net,
 (SELECT count(fee_minor) FROM cohort)::text coverage_count,(SELECT count(*) FROM cohort)::text cohort_count,
 coalesce((SELECT sum(gross_minor) FROM cohort WHERE fee_minor IS NOT NULL),0)::text coverage_amount,
 coalesce((SELECT sum(gross_minor) FROM cohort),0)::text cohort_amount,
 coalesce((SELECT sum(outstanding) FROM debt),0)::text outstanding,
 coalesce((SELECT sum(outstanding) FROM debt WHERE due_date<($3::timestamptz AT TIME ZONE $5)::date),0)::text overdue,
 EXISTS(SELECT 1 FROM debt WHERE outstanding<0) invalid,
 coalesce((SELECT sum(amount_minor) FROM adjustments WHERE kind='WRITE_OFF' AND effective_at>=$1 AND effective_at<$2),0)::text writeoff,
 coalesce((SELECT sum(amount_minor) FROM adjustments WHERE kind='ADJUSTMENT_REVERSAL' AND original_kind='WRITE_OFF' AND effective_at>=$1 AND effective_at<$2),0)::text writeoff_reversals,
 coalesce((SELECT sum(v.amount_minor) FROM app.financial_corrections v JOIN app.payments p ON p.organization_id=v.organization_id AND p.id=v.payment_id WHERE v.kind='VOID_DUPLICATE' AND v.created_at<=$4 AND v.effective_at>$3 AND p.created_at<=$4 AND p.confirmed_at<=$3 AND p.confirmed_at>=$1 AND p.confirmed_at<$2),0)::text correction_bridge
 WHERE $6::boolean IS NOT NULL`,
      p,
    )
  ).rows[0];
  if (!row) throw Error("ANALYTICS_QUERY_FAILED");
  if (row.invalid) throw Error("ANALYTICS_NEGATIVE_OUTSTANDING");
  const reversals =
    BigInt(row.refund) + BigInt(row.chargeback) + BigInt(row.other);
  return [
    metric("MC-001", row.billed, {
      principal: row.principal,
      debits: row.debits,
      credits: row.credits,
      cancellations: row.cancellations,
    }),
    metric("MC-002", row.gross, {
      nonmonetary_correction_bridge: row.correction_bridge,
    }),
    metric("MC-003", String(reversals - BigInt(row.restorations)), {
      refund: row.refund,
      chargeback: row.chargeback,
      other: row.other,
      gross_reversals: String(reversals),
      restorations: row.restorations,
    }),
    metric("MC-004", row.net),
    metric(
      "MC-005",
      row.coverage_count === row.cohort_count
        ? String(BigInt(row.net) - BigInt(row.fee))
        : null,
      {
        known_fee: row.fee,
        coverage_count: row.coverage_count,
        cohort_count: row.cohort_count,
        coverage_amount: row.coverage_amount,
        cohort_amount: row.cohort_amount,
        known_subtotal: String(BigInt(row.known_net) - BigInt(row.fee)),
      },
    ),
    metric("MC-006", row.outstanding),
    metric("MC-007", row.overdue),
    metric(
      "MC-008",
      String(BigInt(row.writeoff) - BigInt(row.writeoff_reversals)),
      { gross_writeoff: row.writeoff, reversals: row.writeoff_reversals },
    ),
  ];
}
