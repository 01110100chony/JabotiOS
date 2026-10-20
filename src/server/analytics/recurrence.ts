import "server-only";
import type { PoolClient } from "pg";
import { financialCtes } from "./finance";
import {
  metric,
  type Metric,
  type MetricId,
  type QueryParameters,
} from "./model";
export async function recurrenceMetrics(
  c: PoolClient,
  p: QueryParameters,
  ids: readonly MetricId[],
): Promise<Metric[]> {
  const current = (
    await c.query<{ due: string; converted: string; dismissed: string }>(
      `SELECT count(*) FILTER(WHERE status IN ('DUE','SNOOZED') AND coalesce(snoozed_until,nominal_due_date)<=($4::timestamptz AT TIME ZONE timezone)::date)::text due,
 count(*) FILTER(WHERE status='CONVERTED' AND converted_at>=$1 AND converted_at<$2 AND converted_at<=$4)::text converted,
 count(*) FILTER(WHERE status='DISMISSED' AND dismissed_at>=$1 AND dismissed_at<$2 AND dismissed_at<=$4)::text dismissed
 FROM app.recurrence_occurrences WHERE created_at<=$4 AND $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL AND $6::boolean IS NOT NULL`,
      p,
    )
  ).rows[0];
  const currentMetrics = [
    metric("MC-031", current?.due ?? "0"),
    metric("MC-032", current?.converted ?? "0"),
    metric("MC-033", current?.dismissed ?? "0"),
  ];
  if (!ids.includes("MC-034") && !ids.includes("MC-035")) return currentMetrics;
  const billed = (
    await c.query<{
      occurrence_id: string | null;
      rule_id: string | null;
      amount: string;
    }>(
      `${financialCtes}
 SELECT b.recurrence_occurrence_id occurrence_id,o.rule_id,sum(b.amount)::text amount FROM billed_facts b LEFT JOIN app.recurrence_occurrences o ON o.id=b.recurrence_occurrence_id
 WHERE b.at>=$1 AND b.at<$2 AND $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL AND $6::boolean IS NOT NULL GROUP BY b.recurrence_occurrence_id,o.rule_id ORDER BY b.recurrence_occurrence_id`,
      p,
    )
  ).rows;
  const attributed = (
    await c.query<{
      payment_id: string;
      occurrence_id: string | null;
      rule_id: string | null;
      amount: string;
      net: string;
      allocated: string;
    }>(
      `${financialCtes},
 applied AS(SELECT a.payment_id,r.recurrence_occurrence_id occurrence_id,sum(a.amount) amount FROM allocation_delta a JOIN app.receivables r ON r.organization_id=a.organization_id AND r.id=a.receivable_id WHERE a.at<=$3 GROUP BY a.payment_id,r.recurrence_occurrence_id),
 applied_total AS(SELECT payment_id,sum(amount) amount FROM applied GROUP BY payment_id)
 SELECT p.id payment_id,a.occurrence_id,o.rule_id,coalesce(a.amount,0)::text amount,p.net::text net,coalesce(t.amount,0)::text allocated
 FROM payment_snapshot p LEFT JOIN applied a ON a.payment_id=p.id LEFT JOIN applied_total t ON t.payment_id=p.id LEFT JOIN app.recurrence_occurrences o ON o.id=a.occurrence_id
 WHERE $1::timestamptz IS NOT NULL AND $2::timestamptz IS NOT NULL AND $5::text IS NOT NULL AND $6::boolean IS NOT NULL ORDER BY p.id,a.occurrence_id`,
      p,
    )
  ).rows;
  let recurring = 0n,
    nonrecurring = 0n,
    unallocated = 0n,
    net = 0n;
  const seen = new Set<string>();
  for (const r of attributed) {
    if (
      BigInt(r.amount) < 0n ||
      BigInt(r.net) < 0n ||
      BigInt(r.allocated) > BigInt(r.net)
    )
      throw Error("ANALYTICS_PAYMENT_BALANCE_VIOLATION");
    // Exact simplification N*(B/N)=B; no intermediate rounded weights.
    if (r.occurrence_id) recurring += BigInt(r.amount);
    else nonrecurring += BigInt(r.amount);
    if (!seen.has(r.payment_id)) {
      seen.add(r.payment_id);
      net += BigInt(r.net);
      unallocated += BigInt(r.net) - BigInt(r.allocated);
    }
  }
  if (recurring + nonrecurring + unallocated !== net)
    throw Error("ANALYTICS_ATTRIBUTION_MISMATCH");
  return [
    ...currentMetrics,
    metric(
      "MC-034",
      String(
        billed
          .filter((r) => r.occurrence_id)
          .reduce((s, r) => s + BigInt(r.amount), 0n),
      ),
      {
        unattributed: String(
          billed
            .filter((r) => !r.occurrence_id)
            .reduce((s, r) => s + BigInt(r.amount), 0n),
        ),
      },
      billed,
    ),
    metric(
      "MC-035",
      String(recurring),
      {
        nonrecurrence: String(nonrecurring),
        unallocated: String(unallocated),
        net_principal: String(net),
      },
      attributed,
    ),
  ];
}
