import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  correctionPool,
  financeFixture,
  financeIdentity,
  obligation,
  pay,
} from "../support/corrections";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { fieldMember } from "../support/field";
import {
  analyticsReport,
  type AnalyticsReport,
} from "../../src/server/analytics/report";
import { type MetricId } from "../../src/server/analytics/model";
import {
  seedAnalytics,
  common,
  commonColumns,
  literal,
  jobSql,
  visitSql,
  seriesSql,
  quoteSql,
  acceptanceSql,
  orderSql,
  itemSql,
  operationSql,
  eventSql,
  ruleSql,
  occurrenceSql,
} from "../support/analytics";
const pool = correctionPool();
afterAll(() => pool.end());
let report: AnalyticsReport;
let fixture: Awaited<ReturnType<typeof financeFixture>>;
let itemId: string,
  operationId: string,
  activeItemId: string,
  activeOperationId: string;
beforeAll(async () => {
  const f = await financeFixture(pool);
  fixture = f;
  const c2 = (
    await createCustomer(pool, {
      ...financeIdentity(f),
      displayName: "Segundo cliente",
      kind: "PERSON",
    })
  ).entityId;
  const c3 = (
    await createCustomer(pool, {
      ...financeIdentity(f),
      displayName: "Sem serviço",
      kind: "PERSON",
    })
  ).entityId;
  const member = fieldMember(f.organizationId);
  const prev = jobSql(f, {
      completed: "2026-08-10T13:00:00Z",
      ready: "2026-08-08T13:00:00Z",
    }),
    j1 = jobSql(f),
    j2 = jobSql(f, {
      customer: c2,
      ready: "2026-09-09T13:00:00Z",
      completed: "2026-09-11T13:00:00Z",
    }),
    j3 = jobSql(f, {
      customer: c2,
      ready: "2026-09-10T13:00:00Z",
      completed: "2026-09-12T13:00:00Z",
    }),
    draft = jobSql(f, { status: "DRAFT" }),
    ready = jobSql(f, { status: "READY" });
  const v1 = visitSql(f, j1.id, {
      start: "2026-09-08T13:00:00Z",
      end: "2026-09-08T15:00:00Z",
    }),
    v2 = visitSql(f, j1.id, {
      kind: "RETURN",
      start: "2026-09-08T16:00:00Z",
      end: "2026-09-08T17:00:00Z",
    }),
    no = visitSql(f, ready.id, {
      status: "NO_SHOW",
      start: "2026-09-12T13:00:00Z",
      end: "2026-09-12T15:00:00Z",
    }),
    scheduled = visitSql(f, ready.id, {
      status: "SCHEDULED",
      start: "2026-09-15T13:00:00Z",
      end: "2026-09-15T15:00:00Z",
    });
  const s1 = seriesSql(f),
    q1 = quoteSql(f, s1.id, {
      status: "REJECTED",
      rejected: "2026-09-01T12:00:00Z",
    }),
    q2 = quoteSql(f, s1.id, {
      revision: 2,
      previous: q1.id,
      status: "REJECTED",
      amount: "15000",
      sent: "2026-09-02T10:00:00Z",
      rejected: "2026-09-02T16:00:00Z",
    }),
    q3 = quoteSql(f, s1.id, { revision: 3, previous: q2.id, status: "DRAFT" }),
    s2 = seriesSql(f),
    q4 = quoteSql(f, s2.id, { status: "ACCEPTED", amount: "20000" });
  const order = orderSql(f),
    item = itemSql(f, order.id),
    cut = operationSql(f, order.id),
    sew = operationSql(f, order.id, 2);
  itemId = item.id;
  operationId = sew.id;
  const active = orderSql(f),
    activeItem = itemSql(f, active.id),
    activeOp = operationSql(f, active.id, 1, "IN_PROGRESS");
  activeItemId = activeItem.id;
  activeOperationId = activeOp.id;
  const delivered = [
    orderSql(f, { status: "DELIVERED" }),
    orderSql(f, { status: "DELIVERED" }),
    orderSql(f, { status: "DELIVERED", due: "2026-09-03" }),
  ];
  const deliveredFacts = delivered.flatMap((o) => {
    const i = itemSql(f, o.id),
      op = operationSql(f, o.id);
    return [
      i,
      op,
      eventSql(f, o.id, i.id, op.id, "GOOD", "100"),
      eventSql(f, o.id, i.id, op.id, "DELIVERY", "100", {
        at: "2026-09-04T10:00:00Z",
      }),
    ];
  });
  const rule = ruleSql(f),
    due = occurrenceSql(f, rule.id, "2026-09-15"),
    snooze = occurrenceSql(f, rule.id, "2026-09-16", {
      status: "SNOOZED",
      snooze: "2027-09-20",
    }),
    converted = occurrenceSql(f, rule.id, "2026-09-03", {
      status: "CONVERTED",
      job: j1.id,
    }),
    dismissed = occurrenceSql(f, rule.id, "2026-09-04", {
      status: "DISMISSED",
    });
  const facts = [
    eventSql(f, order.id, item.id, cut.id, "GOOD", "100"),
    eventSql(f, order.id, item.id, sew.id, "GOOD", "95", {
      at: "2026-09-03T12:00:00Z",
    }),
    eventSql(f, order.id, item.id, sew.id, "LOSS", "5", {
      at: "2026-09-03T12:00:00Z",
    }),
    eventSql(f, order.id, item.id, sew.id, "FINAL_LOSS", "2", {
      at: "2026-09-03T16:00:00Z",
    }),
    eventSql(f, order.id, item.id, sew.id, "DELIVERY", "60", {
      at: "2026-09-03T17:00:00Z",
    }),
    eventSql(f, active.id, activeItem.id, activeOp.id, "GOOD", "54"),
    eventSql(f, active.id, activeItem.id, activeOp.id, "LOSS", "5"),
    eventSql(f, active.id, activeItem.id, activeOp.id, "REWORK_OPEN", "10"),
    eventSql(f, active.id, activeItem.id, activeOp.id, "REWORK_PASS", "20"),
    eventSql(f, active.id, activeItem.id, activeOp.id, "REWORK_RESOLVE", "6"),
  ];
  const assign = (table: string, parent: string, id: string, mid: string) =>
    `INSERT INTO app.${table}(${commonColumns},${parent},membership_id) VALUES(${common(f, randomUUID())},${literal(id)},${literal(mid)});`;
  seedAnalytics(
    f,
    `${[prev, j1, j2, j3, draft, ready, v1, v2, no, scheduled, s1, q1, q2, q3, s2, q4, order, item, cut, sew, active, activeItem, activeOp, ...delivered, ...deliveredFacts, rule, due, snooze, converted, dismissed, ...facts].map((r) => r.sql).join("\n")}
    ${acceptanceSql(f, s2.id, q4.id)}
    ${assign("job_assignments", "job_id", ready.id, f.membershipId)}${assign("visit_assignments", "visit_id", scheduled.id, f.membershipId)}${assign("visit_assignments", "visit_id", scheduled.id, member.membershipId)}
    UPDATE app.customers SET created_at='2026-09-01T03:00:00Z' WHERE id IN (${literal(f.customerId)},${literal(c2)},${literal(c3)});
    UPDATE app.jobs SET recurrence_occurrence_id=${literal(converted.id)} WHERE id=${literal(j1.id)};
  `,
  );
  const a = await obligation(pool, f, "6000"),
    b = await obligation(pool, f, "4000");
  await pay(pool, f, "12000", [
    { receivableId: a, amountMinor: "6000" },
    { receivableId: b, amountMinor: "4000" },
  ]);
  seedAnalytics(
    f,
    `UPDATE app.receivables SET issued_at='2026-09-03T10:00:00Z',recurrence_occurrence_id=${literal(converted.id)} WHERE id IN (${literal(a)},${literal(b)});`,
  );
  report = await analyticsReport(pool, {
    ...financeIdentity(f),
    group: "all",
    start: "2026-09-01",
    end: "2026-10-01",
  });
});
function get(id: MetricId) {
  const m = report.metrics.find((m) => m.id === id);
  if (!m) throw Error(id);
  return m;
}
test.each<[MetricId, string]>([
  ["MC-009", "2"],
  ["MC-010", "2"],
  ["MC-011", "1"],
  ["MC-012", "1"],
  ["MC-013", "50.00"],
  ["MC-014", "15000"],
  ["MC-015", "14400.000000"],
  ["MC-016", "2"],
  ["MC-017", "3"],
  ["MC-018", "1"],
  ["MC-019", "2"],
  ["MC-020", "1"],
  ["MC-021", "1"],
  ["MC-022", "1"],
  ["MC-023", "172800.000000"],
  ["MC-024", "14400.000000"],
  ["MC-025", "3"],
  ["MC-026", "1"],
  ["MC-027", "10000"],
  ["MC-028", "0"],
  ["MC-030", "100.00"],
  ["MC-031", "1"],
  ["MC-032", "1"],
  ["MC-033", "1"],
  ["MC-034", "10000"],
  ["MC-035", "10000"],
  ["MC-043", "66.67"],
  ["MC-044", "259200.000000"],
])("%s independent literal golden = %s", (id, value) =>
  expect(get(id).value).toBe(value),
);
test("MC-029 last service ignores a later no-show and includes only complete commitments", () => {
  const row = get("MC-029").rows.find(
    (r) => r.customer_id === fixture.customerId,
  );
  expect(row?.last_service).toContain("2026-09-09");
  expect(
    get("MC-029").rows.filter((r) => r.last_service === null),
  ).toHaveLength(1);
});
test("MC-036 input100 good60 loss5 pending4 yields unclassified31 WIP35", () => {
  const row = get("MC-036").rows.find(
    (r) => r.operation_id === activeOperationId,
  );
  expect(row).toMatchObject({
    input: "100.000000",
    good: "60.000000",
    loss: "5.000000",
    pending: "4.000000",
    unclassified: "31.000000",
    wip: "35.000000",
  });
});
test("MC-037 plan is preserved per item without multiplication by two operations", () =>
  expect(get("MC-037").rows.find((r) => r.item_id === itemId)).toMatchObject({
    original: "100.000000",
    agreed: "100.000000",
  }));
test("MC-038 final good95 minus final loss2 is93, never195", () =>
  expect(
    get("MC-038").rows.find(
      (r) => r.item_id === itemId && r.component === "final_good",
    ),
  ).toMatchObject({ operation_id: operationId, good: "93.000000" }));
test("MC-039 losses preserve item+operation grain and distinguish final losses", () =>
  expect(
    get("MC-039").rows.find(
      (r) => r.item_id === itemId && r.operation_id === operationId,
    ),
  ).toMatchObject({
    processing_loss: "5.000000",
    final_loss: "2.000000",
    total: "7.000000",
  }));
test("MC-040 OPEN10 PASS20 RESOLVE6 gives pending4, effort20, no extra production26", () => {
  expect(
    get("MC-040").rows.find(
      (r) => r.item_id === activeItemId && r.component === "pending",
    ),
  ).toMatchObject({ pending: "4.000000" });
  expect(
    get("MC-040").rows.find(
      (r) => r.item_id === activeItemId && r.component === "passes",
    ),
  ).toMatchObject({ passes: "20.000000" });
});
test("MC-041 final95 loss2 delivered60 gives ready33", () =>
  expect(get("MC-041").rows.find((r) => r.item_id === itemId)).toMatchObject({
    ready: "33.000000",
    final_good: "93.000000",
    delivered: "60.000000",
  }));
test("MC-042 partial delivery60 counts once despite two operations", () =>
  expect(
    get("MC-042")
      .rows.filter((r) => r.item_id === itemId)
      .map((r) => r.delivered),
  ).toEqual(["60.000000"]));
