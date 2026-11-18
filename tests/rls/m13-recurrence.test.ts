import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  recurrenceFixture,
  recurrenceIdentity as identity,
} from "../support/recurrence";
import { fieldMember } from "../support/field";
import { runTestSql } from "../support/postgres";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import {
  recurrenceRules,
  occurrenceLineage,
} from "../../src/server/customers-sales/recurrence-queries";
import {
  convertOccurrence,
  generateOccurrences,
} from "../../src/server/customers-sales/recurrence-commands";
const pool = runtimePool("user", 1),
  publicPool = runtimePool("public"),
  system = runtimePool("system");
afterAll(() => Promise.all([pool.end(), publicPool.end(), system.end()]));
let a: Awaited<ReturnType<typeof recurrenceFixture>>,
  b: Awaited<ReturnType<typeof recurrenceFixture>>;
beforeAll(async () => {
  a = await recurrenceFixture(pool);
  b = await recurrenceFixture(pool);
});
function ctx(f: typeof a, name = "RecurrenceRules") {
  return {
    mode: "USER" as const,
    organizationId: f.organizationId,
    userId: f.userId,
    commandName: name,
  };
}
test("M13 RLS A/B and altered tenant/ID prevent recurrence and view leakage", async () => {
  expect(await recurrenceRules(pool, identity(a))).toHaveLength(1);
  await expect(
    occurrenceLineage(pool, { ...identity(a), occurrenceId: b.occurrenceId }),
  ).rejects.toThrow("OCCURRENCE_NOT_FOUND");
  await expect(
    recurrenceRules(pool, { ...identity(a), organizationId: b.organizationId }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    convertOccurrence(pool, {
      ...identity(a),
      occurrenceId: b.occurrenceId,
      expectedVersion: "1",
      target: { kind: "REQUEST" },
    }),
  ).rejects.toThrow("OCCURRENCE_NOT_FOUND");
});
test("M13 no/empty/invalid context exposes zero rows on tables and invoker view", async () => {
  const c = await pool.connect();
  try {
    for (const value of ["", "invalid", randomUUID()]) {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.organization_id',$1,true),set_config('app.mode','USER',true),set_config('app.user_id',$2,true),set_config('app.command_name','RecurrenceRules',true)",
        [value, a.userId],
      );
      for (const relation of [
        "app.recurrence_rules",
        "app.recurrence_occurrences",
        "app_read.recurrence_lineage",
      ]) {
        const r = await c.query<{ n: string }>(
          `SELECT count(*) n FROM ${relation}`,
        );
        expect(r.rows[0]?.n).toBe("0");
      }
      await c.query("ROLLBACK");
    }
  } finally {
    c.release();
  }
  expect(
    (
      await pool.query<{ n: string }>(
        "SELECT count(*) n FROM app.recurrence_rules",
      )
    ).rows[0]?.n,
  ).toBe("0");
});
test("M13 WORKER cannot read rules/opportunities or invoke conversion; manager remains authorized", async () => {
  const worker = fieldMember(a.organizationId),
    manager = fieldMember(a.organizationId, "MANAGER");
  await expect(
    recurrenceRules(pool, { ...identity(a), verifiedUserId: worker.userId }),
  ).rejects.toThrow("FORBIDDEN");
  const n = await withTransactionContext(
    pool,
    { ...ctx(a), userId: worker.userId },
    async (c) =>
      (
        await c.query<{ n: string }>(
          "SELECT count(*) n FROM app.recurrence_occurrences",
        )
      ).rows[0]?.n,
  );
  expect(n).toBe("0");
  expect(
    await recurrenceRules(pool, {
      ...identity(a),
      verifiedUserId: manager.userId,
    }),
  ).toHaveLength(1);
  await expect(
    convertOccurrence(pool, {
      ...identity(a),
      verifiedUserId: worker.userId,
      occurrenceId: a.occurrenceId,
      expectedVersion: "1",
      target: { kind: "REQUEST" },
    }),
  ).rejects.toThrow("FORBIDDEN");
});
test("M13 membership revocation takes effect on the next use of a pooled connection", async () => {
  const m = fieldMember(a.organizationId, "MANAGER");
  expect(
    await recurrenceRules(pool, { ...identity(a), verifiedUserId: m.userId }),
  ).toHaveLength(1);
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=clock_timestamp(),version=version+1 WHERE id='${m.membershipId}'`,
  );
  await expect(
    recurrenceRules(pool, { ...identity(a), verifiedUserId: m.userId }),
  ).rejects.toThrow("FORBIDDEN");
});
test("M13 rule customer FK prevents cross-tenant ownership and nominal identity stays immutable", async () => {
  await expect(
    withTransactionContext(pool, ctx(a, "CreateRecurrenceRule"), (c) =>
      c.query(
        "INSERT INTO app.recurrence_rules(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,description,interval_unit,interval_count,anchor_date,timezone,status,revision_no,effective_from) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,'Inválida','MONTH',1,'2027-01-31','America/Sao_Paulo','ACTIVE',1,'2027-01-01')",
        [
          randomUUID(),
          a.organizationId,
          randomUUID(),
          randomUUID(),
          b.customerId,
        ],
      ),
    ),
  ).rejects.toMatchObject({ code: "23503" });
  await expect(
    withTransactionContext(pool, ctx(a, "SnoozeOccurrence"), (c) =>
      c.query(
        "UPDATE app.recurrence_occurrences SET nominal_due_date='2028-01-01',version=version+1 WHERE id=$1",
        [a.occurrenceId],
      ),
    ),
  ).rejects.toMatchObject({ code: "42501" });
});
test("M13 rollback/savepoint removes facts and transaction context does not survive pool reuse", async () => {
  const before = runTestSql(
    `SELECT count(*) FROM app.recurrence_occurrences WHERE rule_id='${a.ruleId}'`,
  );
  await expect(
    withTransactionContext(pool, ctx(a, "GenerateOccurrences"), async (c) => {
      await c.query("SAVEPOINT probe");
      await c.query("SELECT set_config('app.organization_id',$1,true)", [
        b.organizationId,
      ]);
      expect(
        (
          await c.query<{ n: string }>(
            "SELECT count(*) n FROM app.recurrence_rules",
          )
        ).rows[0]?.n,
      ).toBe("0");
      await c.query("ROLLBACK TO SAVEPOINT probe");
      expect(
        (
          await c.query<{ n: string }>(
            "SELECT count(*) n FROM app.recurrence_rules",
          )
        ).rows[0]?.n,
      ).toBe("1");
      throw Error("ROLLBACK_TEST");
    }),
  ).rejects.toThrow("ROLLBACK_TEST");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.recurrence_occurrences WHERE rule_id='${a.ruleId}'`,
    ),
  ).toBe(before);
  expect(
    (
      await pool.query<{ n: string }>(
        "SELECT count(*) n FROM app.recurrence_rules",
      )
    ).rows[0]?.n,
  ).toBe("0");
});
test("M13 public and SYSTEM runtimes cannot impersonate a user or create commercial/financial effects", async () => {
  await expect(
    generateOccurrences(system, {
      ...identity(a),
      ruleId: a.ruleId,
      throughDate: "2028-01-01",
    }),
  ).rejects.toThrow();
  await expect(recurrenceRules(publicPool, identity(a))).rejects.toThrow();
  for (const table of [
    "recurrence_rules",
    "service_requests",
    "jobs",
    "production_orders",
    "receivables",
    "payments",
  ]) {
    const privilege = runTestSql(
      `SELECT has_table_privilege('app_system_runtime','app.${table}','INSERT')`,
    );
    // SYSTEM already has narrowly scoped PSP insertion on payments; recurrence
    // adds no new INSERT grant on any commercial or financial aggregate.
    expect(privilege).toBe(table === "payments" ? "t" : "f");
  }
});
