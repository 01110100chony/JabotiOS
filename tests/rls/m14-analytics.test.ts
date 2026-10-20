import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  financeFixture,
  financeIdentity as identity,
  obligation,
  pay,
} from "../support/corrections";
import { fieldMember } from "../support/field";
import { analyticsReport } from "../../src/server/analytics/report";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { financeMetrics } from "../../src/server/analytics/finance";
import {
  seedAnalytics,
  jobSql,
  visitSql,
  orderSql,
  itemSql,
  operationSql,
  eventSql,
  common,
  commonColumns,
  literal,
} from "../support/analytics";
const pool = runtimePool("user", 1),
  other = runtimePool("user", 3),
  publicPool = runtimePool("public"),
  systemPool = runtimePool("system");
afterAll(() =>
  Promise.all([pool.end(), other.end(), publicPool.end(), systemPool.end()]),
);
test("M14 A/B isolation, altered organization and connection reuse fail closed", async () => {
  const a = await financeFixture(pool),
    b = await financeFixture(pool);
  await pay(pool, a, "10000");
  await pay(pool, b, "20000");
  for (const [f, expected] of [
    [a, "10000"],
    [b, "20000"],
    [a, "10000"],
  ] as const) {
    const r = await analyticsReport(pool, { ...identity(f), group: "finance" });
    expect(r.metrics.find((m) => m.id === "MC-002")?.value).toBe(expected);
  }
  await expect(
    analyticsReport(pool, {
      ...identity(a),
      organizationId: b.organizationId,
      group: "all",
    }),
  ).rejects.toThrow("FORBIDDEN");
  const c = await pool.connect();
  try {
    expect(
      (await c.query("SELECT count(*)::text n FROM app.payments")).rows[0]?.n,
    ).toBe("0");
    await c.query("BEGIN");
    await c.query(
      "SELECT set_config('app.organization_id','invalid',true),set_config('app.mode','USER',true)",
    );
    expect(
      (await c.query("SELECT count(*)::text n FROM app.payments")).rows[0]?.n,
    ).toBe("0");
    await c.query("ROLLBACK");
  } finally {
    c.release();
  }
});
test("M14 WORKER cards and CSV DTO contain only assigned work, never financial or tenant totals", async () => {
  const f = await financeFixture(pool),
    w = fieldMember(f.organizationId),
    assigned = jobSql(f, { status: "READY" }),
    hidden = jobSql(f, { status: "READY" }),
    visit = visitSql(f, assigned.id, {
      status: "SCHEDULED",
      start: "2026-09-15T13:00:00Z",
      end: "2026-09-15T15:00:00Z",
    }),
    hiddenVisit = visitSql(f, hidden.id, { status: "SCHEDULED" });
  const order = orderSql(f),
    item = itemSql(f, order.id),
    prior = operationSql(f, order.id, 1, "COMPLETED"),
    op = operationSql(f, order.id, 2, "IN_PROGRESS", w.membershipId);
  seedAnalytics(
    f,
    [
      assigned.sql,
      hidden.sql,
      visit.sql,
      hiddenVisit.sql,
      order.sql,
      item.sql,
      prior.sql,
      op.sql,
      eventSql(f, order.id, item.id, prior.id, "GOOD", "100").sql,
      eventSql(f, order.id, item.id, op.id, "GOOD", "60", {
        at: "2026-09-03T12:00:00Z",
      }).sql,
      `INSERT INTO app.visit_assignments(${commonColumns},visit_id,membership_id) VALUES(${common(f, randomUUID())},${literal(visit.id)},${literal(w.membershipId)});`,
    ].join("\n"),
  );
  const input = {
    organizationId: f.organizationId,
    verifiedUserId: w.userId,
    start: "2026-09-01",
    end: "2026-10-01",
  };
  const r = await analyticsReport(pool, input);
  expect(r.parameters.scope).toBe("ASSIGNED");
  expect(r.metrics.map((m) => m.id)).toEqual(["MC-016", "MC-018", "MC-036"]);
  expect(r.metrics.find((m) => m.id === "MC-016")?.value).toBe("1");
  expect(r.metrics.find((m) => m.id === "MC-018")?.value).toBe("1");
  expect(r.metrics.find((m) => m.id === "MC-036")?.rows[0]).toMatchObject({
    input: "100.000000",
    good: "60.000000",
    wip: "40.000000",
  });
  expect(JSON.stringify(r)).not.toMatch(
    /gross_minor|net_principal|BRL_MINOR|principal:/u,
  );
  await expect(
    analyticsReport(pool, { ...input, group: "finance" }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    analyticsReport(pool, { ...input, group: "all" }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    analyticsReport(pool, { ...input, metricIds: ["MC-041"] }),
  ).rejects.toThrow("FORBIDDEN");
  const t = await analyticsReport(pool, { ...input, group: "textile" });
  expect(t.metrics.map((m) => m.id)).toEqual(["MC-036", "MC-040"]);
  seedAnalytics(
    f,
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now() WHERE id=${literal(w.membershipId)};`,
  );
  await expect(analyticsReport(pool, input)).rejects.toThrow("FORBIDDEN");
});
test("M14 manager is allowed, suspended/disabled organization owner is rejected, P/S cannot impersonate USER", async () => {
  const f = await financeFixture(pool),
    manager = fieldMember(f.organizationId, "MANAGER");
  await obligation(pool, f);
  expect(
    (
      await analyticsReport(pool, {
        organizationId: f.organizationId,
        verifiedUserId: manager.userId,
      })
    ).metrics.length,
  ).toBe(6);
  for (const p of [publicPool, systemPool])
    await expect(analyticsReport(p, identity(f))).rejects.toThrow();
  seedAnalytics(
    f,
    `UPDATE app.organizations SET status='SUSPENDED' WHERE id=${literal(f.organizationId)};`,
  );
  await expect(analyticsReport(pool, identity(f))).rejects.toThrow("FORBIDDEN");
});
test("M14 financial read model uses a consistent READ ONLY REPEATABLE READ snapshot", async () => {
  const f = await financeFixture(pool);
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: f.userId,
      commandName: "AnalyticsReport",
    },
    async (c) => {
      const mode = (
        await c.query(
          "SELECT current_setting('transaction_isolation') isolation,current_setting('transaction_read_only') readonly",
        )
      ).rows[0];
      expect(mode).toEqual({ isolation: "repeatable read", readonly: "on" });
      const p: [string, string, string, string, string, boolean] = [
        "2026-10-01T03:00:00Z",
        "2026-11-01T03:00:00Z",
        new Date().toISOString(),
        new Date().toISOString(),
        "America/Sao_Paulo",
        false,
      ];
      expect(
        (await financeMetrics(c, p)).find((m) => m.id === "MC-002")?.value,
      ).toBe("0");
      await pay(other, f, "10000");
      // New record remains invisible even if K/T advances inside the same snapshot.
      p[2] = new Date().toISOString();
      p[3] = p[2];
      expect(
        (await financeMetrics(c, p)).find((m) => m.id === "MC-002")?.value,
      ).toBe("0");
      await c.query("SAVEPOINT readonly_probe");
      await expect(
        c.query(
          "UPDATE app.organizations SET version=version+1 WHERE id=app_private.context_org()",
        ),
      ).rejects.toThrow(/read-only/iu);
      await c.query("ROLLBACK TO SAVEPOINT readonly_probe");
    },
    "REPEATABLE_READ_READ_ONLY",
  );
  expect(
    (
      await analyticsReport(pool, { ...identity(f), group: "finance" })
    ).metrics.find((m) => m.id === "MC-002")?.value,
  ).toBe("10000");
});
