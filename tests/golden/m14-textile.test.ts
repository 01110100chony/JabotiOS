import { afterAll, expect, test } from "vitest";
import {
  correctionPool,
  financeFixture,
  financeIdentity as identity,
} from "../support/corrections";
import { analyticsReport } from "../../src/server/analytics/report";
import {
  seedAnalytics,
  orderSql,
  itemSql,
  operationSql,
  eventSql,
} from "../support/analytics";
const pool = correctionPool();
afterAll(() => pool.end());
test("MC-037 original100 reduction10 agreed90, separate units; MC-042 deliveries60+40=100", async () => {
  const f = await financeFixture(pool),
    reduced = orderSql(f),
    ri = itemSql(f, reduced.id),
    ro = operationSql(f, reduced.id, 1, "IN_PROGRESS"),
    delivered = orderSql(f, { status: "DELIVERED" }),
    di = itemSql(f, delivered.id),
    dop = operationSql(f, delivered.id),
    metres = itemSql(f, reduced.id, "3.125", "M", 2);
  seedAnalytics(
    f,
    reduced.sql +
      ri.sql +
      metres.sql +
      ro.sql +
      eventSql(f, reduced.id, ri.id, ro.id, "SCOPE_REDUCTION", "10", {
        at: "2026-09-01T09:00:00Z",
      }).sql +
      delivered.sql +
      di.sql +
      dop.sql +
      eventSql(f, delivered.id, di.id, dop.id, "GOOD", "100").sql +
      eventSql(f, delivered.id, di.id, dop.id, "DELIVERY", "60", {
        at: "2026-09-03T10:00:00Z",
      }).sql +
      eventSql(f, delivered.id, di.id, dop.id, "DELIVERY", "40", {
        at: "2026-09-04T10:00:00Z",
      }).sql,
  );
  const r = await analyticsReport(pool, {
      ...identity(f),
      group: "textile",
      start: "2026-09-01",
      end: "2026-10-01",
    }),
    planned = r.metrics.find((m) => m.id === "MC-037"),
    qty = r.metrics.find((m) => m.id === "MC-042");
  expect(planned?.rows.find((x) => x.item_id === ri.id)).toMatchObject({
    original: "100.000000",
    agreed: "90.000000",
    unit: "UN",
  });
  expect(planned?.rows.find((x) => x.item_id === metres.id)).toMatchObject({
    original: "3.125000",
    agreed: "3.125000",
    unit: "M",
    quantity_scale: "3",
  });
  expect(planned?.value).toBeNull();
  expect(qty?.rows.find((x) => x.item_id === di.id)).toMatchObject({
    delivered: "100.000000",
  });
});
test("MC-043 scope-reduced metadata respects historical K after a later quantity correction", async () => {
  const f = await financeFixture(pool),
    o = orderSql(f, { status: "DELIVERED" }),
    i = itemSql(f, o.id),
    op = operationSql(f, o.id),
    delivery = eventSql(f, o.id, i.id, op.id, "DELIVERY", "100", {
      at: "2026-09-04T10:00:00Z",
    });
  seedAnalytics(
    f,
    o.sql +
      i.sql +
      op.sql +
      eventSql(f, o.id, i.id, op.id, "GOOD", "100").sql +
      delivery.sql +
      eventSql(f, o.id, i.id, op.id, "COMPENSATION", "10", {
        at: "2026-10-02T10:00:00Z",
        original: delivery.id,
      }).sql +
      eventSql(f, o.id, i.id, op.id, "SCOPE_REDUCTION", "10", {
        at: "2026-10-02T10:00:00Z",
      }).sql,
  );
  for (const [knowledgeAt, reduced] of [
    ["2026-09-30T23:00:00Z", "0"],
    ["2026-10-10T23:00:00Z", "1"],
  ]) {
    const r = await analyticsReport(pool, {
      ...identity(f),
      metricIds: ["MC-043"],
      start: "2026-09-01",
      end: "2026-10-01",
      knowledgeAt,
    });
    expect(r.metrics[0]).toMatchObject({
      value: "100.00",
      components: { scope_reduced: reduced, delivered_orders: "1" },
    });
  }
});
