import { afterAll, expect, test } from "vitest";
import {
  correctionPool,
  financeFixture,
  financeIdentity as identity,
  pay,
  proof,
  obligation,
} from "../support/corrections";
import {
  reversePayment,
  restorePayment,
} from "../../src/server/finance/payment-effects";
import { analyticsReport } from "../../src/server/analytics/report";
import {
  seedAnalytics,
  seriesSql,
  quoteSql,
  acceptanceSql,
  literal,
  orderSql,
  itemSql,
  operationSql,
  eventSql,
  jobSql,
  ruleSql,
  occurrenceSql,
} from "../support/analytics";
import { issueReceivable } from "../../src/server/finance/receivables";
import type { MetricId } from "../../src/server/analytics/model";
const pool = correctionPool();
afterAll(() => pool.end());
const get = (r: Awaited<ReturnType<typeof analyticsReport>>, id: MetricId) => {
  const m = r.metrics.find((m) => m.id === id);
  if (!m) throw Error(id);
  return m;
};
test("M14 half-open period includes exact civil start and excludes exact end, DST uses separate boundaries", async () => {
  const f = await financeFixture(pool),
    a = await pay(pool, f, "3000"),
    b = await pay(pool, f, "7000");
  seedAnalytics(
    f,
    `UPDATE app.payments SET confirmed_at='2026-09-01T03:00:00Z' WHERE id=${literal(a.paymentId)};UPDATE app.payments SET confirmed_at='2026-10-01T03:00:00Z' WHERE id=${literal(b.paymentId)};`,
  );
  const r = await analyticsReport(pool, {
    ...identity(f),
    group: "finance",
    start: "2026-09-01",
    end: "2026-10-01",
  });
  expect(get(r, "MC-002").value).toBe("3000");
  expect(r.parameters.startAt).toBe("2026-09-01T03:00:00.000000Z");
  const dst = await analyticsReport(pool, {
    ...identity(f),
    group: "finance",
    start: "2026-03-08",
    end: "2026-03-09",
    timezone: "America/New_York",
  });
  expect(dst.parameters.startAt).toBe("2026-03-08T05:00:00.000000Z");
  expect(dst.parameters.endAt).toBe("2026-03-09T04:00:00.000000Z");
  for (const options of [
    { start: "2026-02-30" },
    { start: "2026-10-01", end: "2026-10-01" },
    { start: "2020-01-01", end: "2026-10-01" },
    { timezone: "not/a/zone" },
    { snapshotAt: "2026-02-30T00:00:00Z" },
  ])
    await expect(
      analyticsReport(pool, { ...identity(f), ...options }),
    ).rejects.toThrow();
  await expect(
    analyticsReport(pool, {
      ...identity(f),
      knowledgeAt: "2026-09-30T23:00:00Z",
    }),
  ).rejects.toThrow("ANALYTICS_CURRENT_SNAPSHOT_REQUIRED");
});
test("MC-004 refund of August payment gives September -3000, October restoration +1000 with no new gross", async () => {
  const f = await financeFixture(pool),
    p = await pay(pool, f),
    rev = await reversePayment(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      kind: "REFUND",
      amountMinor: "3000",
      withdrawals: [],
    }),
    res = await restorePayment(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      reversalId: rev.entityId,
      amountMinor: "1000",
    });
  seedAnalytics(
    f,
    `UPDATE app.payments SET confirmed_at='2026-08-10T10:00:00Z' WHERE id=${literal(p.paymentId)};UPDATE app.payment_reversals SET effective_at='2026-09-15T10:00:00Z' WHERE id=${literal(rev.entityId)};UPDATE app.payment_restorations SET effective_at='2026-10-10T10:00:00Z' WHERE id=${literal(res.entityId)};`,
  );
  for (const [start, end, value] of [
    ["2026-09-01", "2026-10-01", "-3000"],
    ["2026-10-01", "2026-11-01", "1000"],
  ]) {
    const r = await analyticsReport(pool, {
      ...identity(f),
      group: "finance",
      start,
      end,
    });
    expect(get(r, "MC-002").value).toBe("0");
    expect(get(r, "MC-004").value).toBe(value);
    expect(get(r, "MC-005").components.known_subtotal).toBe(value);
  }
});
test("MC-013 ten first-sent opportunities mature from40% to60%, revisions never grow denominator", async () => {
  const f = await financeFixture(pool);
  let sql = "";
  for (let i = 0; i < 10; i++) {
    const s = seriesSql(f),
      q = quoteSql(f, s.id, { status: i < 6 ? "ACCEPTED" : "SENT" });
    sql += s.sql + q.sql;
    if (i < 6)
      sql += acceptanceSql(
        f,
        s.id,
        q.id,
        i < 4 ? "2026-09-02T10:00:00Z" : "2026-10-02T10:00:00Z",
      );
  }
  seedAnalytics(f, sql);
  for (const [knowledgeAt, value] of [
    ["2026-09-30T23:00:00Z", "40.00"],
    ["2026-10-10T23:00:00Z", "60.00"],
  ]) {
    const r = await analyticsReport(pool, {
      ...identity(f),
      metricIds: ["MC-013"],
      start: "2026-09-01",
      end: "2026-10-01",
      knowledgeAt,
    });
    expect(get(r, "MC-013")).toMatchObject({
      value,
      components: { sent: "10" },
    });
  }
});
test("MC-039 MC-040 MC-042 compensation flows use correction date and never restate prior period", async () => {
  const f = await financeFixture(pool),
    o = orderSql(f),
    i = itemSql(f, o.id),
    op = operationSql(f, o.id);
  const loss = eventSql(f, o.id, i.id, op.id, "LOSS", "5"),
    delivery = eventSql(f, o.id, i.id, op.id, "DELIVERY", "60"),
    pass = eventSql(f, o.id, i.id, op.id, "REWORK_PASS", "20");
  seedAnalytics(
    f,
    o.sql +
      i.sql +
      op.sql +
      eventSql(f, o.id, i.id, op.id, "GOOD", "95").sql +
      loss.sql +
      delivery.sql +
      pass.sql +
      eventSql(f, o.id, i.id, op.id, "COMPENSATION", "2", {
        at: "2026-10-02T10:00:00Z",
        original: loss.id,
      }).sql +
      eventSql(f, o.id, i.id, op.id, "COMPENSATION", "10", {
        at: "2026-10-02T10:00:00Z",
        original: delivery.id,
      }).sql +
      eventSql(f, o.id, i.id, op.id, "COMPENSATION", "3", {
        at: "2026-10-02T10:00:00Z",
        original: pass.id,
      }).sql,
  );
  for (const [start, end, l, d, passes] of [
    ["2026-09-01", "2026-10-01", "5.000000", "60.000000", "20.000000"],
    ["2026-10-01", "2026-11-01", "-2.000000", "-10.000000", "-3.000000"],
  ]) {
    const r = await analyticsReport(pool, {
      ...identity(f),
      group: "textile",
      start,
      end,
    });
    expect(get(r, "MC-039").rows[0]?.total).toBe(l);
    expect(get(r, "MC-042").rows[0]?.delivered).toBe(d);
    expect(
      get(r, "MC-040").rows.find((x) => x.component === "passes")?.passes,
    ).toBe(passes);
  }
});
test("MC-035 recurring6000/4000 U2000 then refund3000 and restoration3000 preserve exact buckets", async () => {
  const f = await financeFixture(pool),
    rule = ruleSql(f),
    j1 = jobSql(f),
    j2 = jobSql(f),
    a = occurrenceSql(f, rule.id, "2026-09-01", {
      status: "CONVERTED",
      job: j1.id,
    }),
    b = occurrenceSql(f, rule.id, "2026-09-02", {
      status: "CONVERTED",
      job: j2.id,
    });
  seedAnalytics(
    f,
    rule.sql +
      j1.sql +
      j2.sql +
      a.sql +
      b.sql +
      `UPDATE app.jobs SET recurrence_occurrence_id=${literal(a.id)} WHERE id=${literal(j1.id)};UPDATE app.jobs SET recurrence_occurrence_id=${literal(b.id)} WHERE id=${literal(j2.id)};`,
  );
  const issue = async (job: string, amount: string) =>
    (
      await issueReceivable(pool, {
        ...identity(f),
        customerId: f.customerId,
        source: { kind: "JOB", id: job },
        principalMinor: amount,
        currency: "BRL",
        dueDate: "2026-09-01",
        description: "Manutenção",
        installmentNo: 1,
      })
    ).entityId;
  const da = await issue(j1.id, "6000"),
    db = await issue(j2.id, "4000"),
    p = await pay(pool, f, "12000", [
      { receivableId: da, amountMinor: "6000" },
      { receivableId: db, amountMinor: "4000" },
    ]);
  const input = { ...identity(f), metricIds: ["MC-035"] as const };
  let r = get(await analyticsReport(pool, input), "MC-035");
  expect(r).toMatchObject({
    value: "10000",
    components: { unallocated: "2000", net_principal: "12000" },
  });
  const alloc = p.allocationIds[1];
  if (!alloc) throw Error("fixture");
  const rev = await reversePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    kind: "REFUND",
    amountMinor: "3000",
    withdrawals: [{ allocationId: alloc, amountMinor: "1000" }],
  });
  r = get(await analyticsReport(pool, input), "MC-035");
  expect(r).toMatchObject({
    value: "9000",
    components: { unallocated: "0", net_principal: "9000" },
  });
  await restorePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    reversalId: rev.entityId,
    amountMinor: "3000",
  });
  r = get(await analyticsReport(pool, input), "MC-035");
  expect(r).toMatchObject({
    value: "9000",
    components: { unallocated: "3000", net_principal: "12000" },
  });
  expect(r.rows.find((x) => x.occurrence_id === a.id)?.amount).toBe("6000");
  expect(r.rows.find((x) => x.occurrence_id === b.id)?.amount).toBe("3000");
});
test("MC-006 negative raw residual is reported instead of clamped to zero", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]);
  seedAnalytics(
    f,
    `UPDATE app.receivables SET principal_minor=9000 WHERE id=${literal(d)};`,
  );
  expect(p.paymentId).toBeTruthy();
  await expect(
    analyticsReport(pool, { ...identity(f), group: "finance" }),
  ).rejects.toThrow("ANALYTICS_NEGATIVE_OUTSTANDING");
});
