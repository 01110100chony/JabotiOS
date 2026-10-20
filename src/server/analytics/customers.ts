import "server-only";
import type { PoolClient } from "pg";
import { financialCtes } from "./finance";
import { metric, percentage, type Metric, type QueryParameters } from "./model";
export async function customerMetrics(
  c: PoolClient,
  p: QueryParameters,
): Promise<Metric[]> {
  const rows = (
    await c.query<{
      customer_id: string;
      label: string;
      created_in_period: string;
      billed: string;
      received: string;
      last_service: string | null;
      served: string;
      previous: string;
      lifetime: string;
    }>(
      `${financialCtes},
 services AS(SELECT customer_id,completed_at at FROM app.jobs WHERE status='COMPLETED' AND created_at<=$4 AND completed_at<=$4 UNION ALL SELECT customer_id,delivered_at FROM app.production_orders WHERE status='DELIVERED' AND created_at<=$4 AND delivered_at<=$4),
 by_service AS(SELECT customer_id,max(at) last_service,count(*) FILTER(WHERE at>=$1 AND at<$2) served,count(*) FILTER(WHERE at<$1) previous,count(*) FILTER(WHERE at<$2) lifetime FROM services GROUP BY customer_id),
 b AS(SELECT customer_id,sum(amount) amount FROM billed_facts WHERE at>=$1 AND at<$2 GROUP BY customer_id),
 n AS(SELECT customer_id,sum(amount) amount FROM payment_facts WHERE at>=$1 AND at<$2 GROUP BY customer_id)
 SELECT cu.id customer_id,CASE WHEN cu.anonymized_at IS NULL THEN cu.display_name ELSE 'Cliente anonimizado' END label,
 CASE WHEN cu.created_at>=$1 AND cu.created_at<$2 THEN '1' ELSE '0' END created_in_period,
 coalesce(b.amount,0)::text billed,coalesce(n.amount,0)::text received,s.last_service::text,
 coalesce(s.served,0)::text served,coalesce(s.previous,0)::text previous,coalesce(s.lifetime,0)::text lifetime
 FROM app.customers cu LEFT JOIN by_service s ON s.customer_id=cu.id LEFT JOIN b ON b.customer_id=cu.id LEFT JOIN n ON n.customer_id=cu.id
 WHERE cu.created_at<=$4 AND $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL AND $6::boolean IS NOT NULL ORDER BY cu.id`,
      p,
    )
  ).rows;
  const served = rows.filter((r) => BigInt(r.served) > 0n),
    returning = served.filter((r) => BigInt(r.previous) > 0n),
    repeat = served.filter((r) => BigInt(r.lifetime) >= 2n);
  return [
    metric(
      "MC-025",
      String(rows.filter((r) => r.created_in_period === "1").length),
    ),
    metric("MC-026", String(returning.length)),
    metric(
      "MC-027",
      String(rows.reduce((s, r) => s + BigInt(r.billed), 0n)),
      {},
      rows.map((r) => ({
        customer_id: r.customer_id,
        label: r.label,
        amount: r.billed,
        identity: "devedor",
      })),
    ),
    metric(
      "MC-028",
      String(rows.reduce((s, r) => s + BigInt(r.received), 0n)),
      {},
      rows.map((r) => ({
        customer_id: r.customer_id,
        label: r.label,
        amount: r.received,
        identity: "pagador",
      })),
    ),
    metric(
      "MC-029",
      null,
      {},
      rows.map((r) => ({
        customer_id: r.customer_id,
        label: r.label,
        last_service: r.last_service,
      })),
    ),
    metric("MC-030", percentage(String(repeat.length), String(served.length)), {
      repeat_customers: String(repeat.length),
      served_customers: String(served.length),
    }),
  ];
}
