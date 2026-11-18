import "server-only";
import type { PoolClient } from "pg";
import { quantityUnits } from "../execution/textile-balances";
import {
  metric,
  divide,
  percentage,
  type Detail,
  type Metric,
  type MetricId,
  type QueryParameters,
} from "./model";
export async function textileMetrics(
  c: PoolClient,
  p: QueryParameters,
  ids: readonly MetricId[],
): Promise<Metric[]> {
  const wip = (
    await c.query<{
      order_id: string;
      operation_id: string;
      item_id: string;
      unit: string;
      input: string;
      good: string;
      loss: string;
      pending: string;
      unclassified: string;
      wip: string;
    }>(
      `
 SELECT o.order_id,o.id operation_id,b.item_id,b.unit,b.input_quantity::text input,b.good_quantity::text good,b.loss_quantity::text loss,b.pending_quantity::text pending,
 (b.input_quantity-b.good_quantity-b.loss_quantity-b.pending_quantity)::text unclassified,(b.input_quantity-b.good_quantity-b.loss_quantity)::text wip
 FROM app.production_operations o JOIN app.production_orders po ON po.organization_id=o.organization_id AND po.id=o.order_id
 CROSS JOIN LATERAL app_private.textile_operation_balances(o.id) b
 WHERE po.status IN ('IN_PROGRESS','ON_HOLD') AND o.status='IN_PROGRESS' AND o.created_at<=$4
 AND $1::timestamptz IS NOT NULL AND $2::timestamptz IS NOT NULL AND $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL AND $6::boolean IS NOT NULL ORDER BY o.order_id,o.sequence_no,b.item_id`,
      p,
    )
  ).rows;
  const orders =
    (
      await c.query<{ count: string }>(
        `SELECT count(*)::text count FROM app.production_orders WHERE status IN ('IN_PROGRESS','ON_HOLD') AND created_at<=$1`,
        [p[3]],
      )
    ).rows[0]?.count ?? "0";
  const wipMetric = metric(
    "MC-036",
    null,
    {
      orders_wip: orders,
      scope: p[5] ? "operações atribuídas" : "organização",
    },
    wip,
  );
  if (
    !ids.some(
      (id) =>
        id !== "MC-036" &&
        [
          "MC-037",
          "MC-038",
          "MC-039",
          "MC-040",
          "MC-041",
          "MC-042",
          "MC-043",
          "MC-044",
        ].includes(id),
    )
  )
    return [wipMetric];
  // Signed flows preserve the compensation's own date, instead of restating
  // the original event's period. No aggregation combines different items/units.
  const flows = (
    await c.query<{
      order_id: string;
      item_id: string;
      operation_id: string;
      unit: string;
      processing_loss: string;
      final_loss: string;
      loss: string;
      passes: string;
      delivered: string;
    }>(
      `
 WITH facts AS(
 SELECT e.order_id,e.item_id,e.operation_id,e.unit,e.kind,e.quantity amount,e.occurred_at at FROM app.production_quantity_events e WHERE e.created_at<=$4 AND e.occurred_at<=$4 AND e.kind<>'COMPENSATION'
 UNION ALL SELECT x.order_id,x.item_id,x.operation_id,x.unit,o.kind,-x.quantity,x.occurred_at FROM app.production_quantity_events x JOIN app.production_quantity_events o ON o.organization_id=x.organization_id AND o.id=x.original_event_id WHERE x.created_at<=$4 AND x.occurred_at<=$4 AND o.created_at<=$4 AND x.kind='COMPENSATION')
 SELECT order_id,item_id,operation_id,unit,
 coalesce(sum(amount) FILTER(WHERE kind='LOSS'),0)::text processing_loss,coalesce(sum(amount) FILTER(WHERE kind='FINAL_LOSS'),0)::text final_loss,
 coalesce(sum(amount) FILTER(WHERE kind IN ('LOSS','FINAL_LOSS')),0)::text loss,
 coalesce(sum(amount) FILTER(WHERE kind='REWORK_PASS'),0)::text passes,coalesce(sum(amount) FILTER(WHERE kind='DELIVERY'),0)::text delivered
 FROM facts WHERE at>=$1 AND at<$2 AND $3::timestamptz IS NOT NULL AND $5::text IS NOT NULL AND $6::boolean IS NOT NULL
 GROUP BY order_id,item_id,operation_id,unit ORDER BY order_id,item_id,operation_id`,
      p,
    )
  ).rows;
  const pending = (
    await c.query<{
      order_id: string;
      item_id: string;
      operation_id: string;
      unit: string;
      pending: string;
    }>(
      `
 SELECT o.order_id,o.id operation_id,b.item_id,b.unit,b.pending_quantity::text pending FROM app.production_operations o JOIN app.production_orders po ON po.organization_id=o.organization_id AND po.id=o.order_id
 CROSS JOIN LATERAL app_private.textile_operation_balances(o.id) b WHERE po.status<>'CANCELLED' AND o.created_at<=$1 ORDER BY o.order_id,o.id,b.item_id`,
      [p[3]],
    )
  ).rows;
  const result = [
    wipMetric,
    metric(
      "MC-040",
      null,
      {
        pending_basis: "snapshot atual; ordens não canceladas",
        passes_basis: "fluxo no período; inclui histórico cancelado",
      },
      [
        ...pending.map((r) => ({ ...r, component: "pending" })),
        ...flows.map((r) => ({
          order_id: r.order_id,
          item_id: r.item_id,
          operation_id: r.operation_id,
          unit: r.unit,
          passes: r.passes,
          component: "passes",
        })),
      ],
    ),
  ];
  if (p[5]) return result;
  const balances = (
    await c.query<{
      order_id: string;
      item_id: string;
      unit: string;
      quantity_scale: string;
      status: string;
      planned: string;
      agreed: string;
      final_operation_id: string | null;
      operation_good: string;
      final_good: string;
      final_loss: string;
      delivered: string;
      ready: string;
    }>(
      `
 SELECT b.order_id,b.item_id,b.unit,b.quantity_scale::text,o.status,b.planned_quantity::text planned,b.agreed_quantity::text agreed,b.final_operation_id,
 b.operation_good_quantity::text operation_good,b.final_good_quantity::text final_good,b.final_loss_quantity::text final_loss,b.delivered_quantity::text delivered,b.ready_quantity::text ready
 FROM app_read.production_item_balances b JOIN app.production_orders o ON o.organization_id=b.organization_id AND o.id=b.order_id WHERE o.created_at<=$1 ORDER BY b.order_id,b.item_id`,
      [p[3]],
    )
  ).rows;
  const operationGood = (
    await c.query<Detail>(
      `SELECT o.order_id,o.id operation_id,b.item_id,b.unit,b.good_quantity::text good FROM app.production_operations o CROSS JOIN LATERAL app_private.textile_operation_balances(o.id) b WHERE o.created_at<=$1 ORDER BY o.order_id,o.sequence_no,b.item_id`,
      [p[3]],
    )
  ).rows;
  const durations = (
    await c.query<{
      orders: string;
      on_time: string;
      reduced: string;
      total_microseconds: string;
      median: string | null;
    }>(
      `
 WITH delivered AS(SELECT * FROM app.production_orders WHERE status='DELIVERED' AND delivered_at>=$1 AND delivered_at<$2 AND delivered_at<=$4 AND created_at<=$4),
 cycles AS(SELECT extract(epoch FROM delivered_at-ready_at)*1000000 us FROM delivered WHERE ready_at<=delivered_at),ranked AS(SELECT us,row_number() OVER(ORDER BY us) rn,count(*) OVER() n FROM cycles),
 scope_facts AS(SELECT e.order_id,e.item_id,e.quantity amount FROM app.production_quantity_events e WHERE e.kind='SCOPE_REDUCTION' AND e.created_at<=$4 AND e.occurred_at<=$4
 UNION ALL SELECT x.order_id,x.item_id,-x.quantity FROM app.production_quantity_events x JOIN app.production_quantity_events o ON o.organization_id=x.organization_id AND o.id=x.original_event_id AND o.kind='SCOPE_REDUCTION' AND o.created_at<=$4 AND o.occurred_at<=$4 WHERE x.kind='COMPENSATION' AND x.created_at<=$4 AND x.occurred_at<=$4),
 reduced AS(SELECT order_id,item_id,sum(amount) amount FROM scope_facts GROUP BY order_id,item_id)
 SELECT (SELECT count(*) FROM delivered)::text orders,
 (SELECT count(*) FROM delivered WHERE (delivered_at AT TIME ZONE $5)::date<=due_date)::text on_time,
 (SELECT count(*) FROM delivered d WHERE EXISTS(SELECT 1 FROM reduced r WHERE r.order_id=d.id AND r.amount>0))::text reduced,
 coalesce((SELECT trunc(sum(us)) FROM cycles),0)::text total_microseconds,(SELECT avg(us)/1000000 FROM ranked WHERE rn IN((n+1)/2,(n+2)/2))::text median
 WHERE $3::timestamptz IS NOT NULL AND $6::boolean IS NOT NULL`,
      p,
    )
  ).rows[0];
  if (!durations) throw Error("ANALYTICS_QUERY_FAILED");
  const deliveryByItem = new Map<
    string,
    { order_id: string; item_id: string; unit: string; amount: bigint }
  >();
  for (const row of flows) {
    const key = `${row.order_id}/${row.item_id}/${row.unit}`,
      old = deliveryByItem.get(key);
    if (old) old.amount += quantityUnits(row.delivered);
    else
      deliveryByItem.set(key, {
        order_id: row.order_id,
        item_id: row.item_id,
        unit: row.unit,
        amount: quantityUnits(row.delivered),
      });
  }
  const deliveredRows = [...deliveryByItem.values()].map((r) => ({
    order_id: r.order_id,
    item_id: r.item_id,
    unit: r.unit,
    delivered: divide(String(r.amount), "1000000", 6),
  }));
  return [
    ...result,
    metric(
      "MC-037",
      null,
      {},
      balances
        .filter((b) => b.status !== "CANCELLED")
        .map((b) => ({
          order_id: b.order_id,
          item_id: b.item_id,
          unit: b.unit,
          quantity_scale: b.quantity_scale,
          original: b.planned,
          agreed: b.agreed,
        })),
    ),
    metric(
      "MC-038",
      null,
      {
        final_basis:
          "última operação aplicável; histórico inclusive ordens canceladas",
      },
      [
        ...operationGood.map((r) => ({ ...r, component: "operation_good" })),
        ...balances.map((b) => ({
          order_id: b.order_id,
          item_id: b.item_id,
          operation_id: b.final_operation_id,
          unit: b.unit,
          good: b.final_good,
          component: "final_good",
        })),
      ],
    ),
    metric(
      "MC-039",
      null,
      { basis: "fluxo no período" },
      flows.map((r) => ({
        order_id: r.order_id,
        item_id: r.item_id,
        operation_id: r.operation_id,
        unit: r.unit,
        processing_loss: r.processing_loss,
        final_loss: r.final_loss,
        total: r.loss,
      })),
    ),
    metric(
      "MC-041",
      null,
      {},
      balances
        .filter((b) => b.status !== "CANCELLED")
        .map((b) => ({
          order_id: b.order_id,
          item_id: b.item_id,
          unit: b.unit,
          ready: b.ready,
          final_good: b.final_good,
          delivered: b.delivered,
        })),
    ),
    metric(
      "MC-042",
      null,
      {
        orders_distinct: String(
          new Set(
            flows
              .filter((r) => !/^-?0(?:\.0+)?$/u.test(r.delivered))
              .map((r) => r.order_id),
          ).size,
        ),
      },
      deliveredRows,
    ),
    metric("MC-043", percentage(durations.on_time, durations.orders), {
      on_time: durations.on_time,
      delivered_orders: durations.orders,
      scope_reduced: durations.reduced,
    }),
    metric(
      "MC-044",
      divide(
        durations.total_microseconds,
        String(BigInt(durations.orders) * 1000000n),
        6,
      ),
      {
        median_seconds: durations.median,
        sample_count: durations.orders,
        total_microseconds: durations.total_microseconds,
      },
    ),
  ];
}
