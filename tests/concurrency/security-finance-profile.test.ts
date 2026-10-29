import { mkdir, writeFile } from "node:fs/promises";
import { afterAll, expect, test } from "vitest";
import type { Pool, PoolClient } from "pg";
import {
  correctionPool,
  financeFixture,
  financeIdentity,
  obligation,
  pay,
  proof,
  tuple,
  debt,
} from "../support/corrections";
import { runTestSql } from "../support/postgres";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { recordEffectiveReversal } from "../../src/server/finance/payment-effects";
import { financeQuery } from "../../src/server/finance/receivable-queries";

const pool = correctionPool();
afterAll(() => pool.end());

// Instrument actual Promise-based transactions, never replace SQL or results.
function countedPool(
  source: Pool,
  record: (sql: string) => void,
  beforeQuery?: (client: PoolClient, sql: string) => Promise<void>,
): Pool {
  const wrapClient = (client: PoolClient): PoolClient =>
    new Proxy(client, {
      get(target, key) {
        if (key === "query")
          return new Proxy(target.query, {
            apply(query, _receiver: unknown, args: unknown[]) {
              const first = args[0];
              let sql: string | undefined;
              if (typeof first === "string") sql = first;
              else if (
                first !== null &&
                typeof first === "object" &&
                "text" in first &&
                typeof first.text === "string"
              )
                sql = first.text;
              if (sql !== undefined) {
                record(sql);
                if (beforeQuery)
                  return beforeQuery(target, sql).then(() =>
                    Reflect.apply(query, target, args),
                  );
              }
              return Reflect.apply(query, target, args);
            },
          });
        const member: unknown = Reflect.get(target, key, target);
        return typeof member === "function" ? member.bind(target) : member;
      },
    });
  return new Proxy(source, {
    get(target, key) {
      if (key === "connect")
        return new Proxy(target.connect, {
          apply(connect, _receiver: unknown, args: unknown[]) {
            if (args.length) return Reflect.apply(connect, target, args);
            return target.connect().then(wrapClient);
          },
        });
      const member: unknown = Reflect.get(target, key, target);
      return typeof member === "function" ? member.bind(target) : member;
    },
  });
}

test.each([1, 10, 101])(
  "SEC financial profile preserves exact balances for %i origins",
  async (count) => {
    const f = await financeFixture(pool);
    const d = await obligation(pool, f, String(count));
    const p = await pay(pool, f, String(count));
    const origins = runTestSql(`WITH inserted AS (
    INSERT INTO app.payment_allocations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,receivable_id,currency,amount_minor,effective_at)
    SELECT gen_random_uuid(),'${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'${p.paymentId}','${d}','BRL',1,clock_timestamp()
    FROM generate_series(1,${count}) RETURNING id
  ) SELECT string_agg(id::text,',') FROM inserted`);
    const plan = await withTransactionContext(
      pool,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "ReceivableBalance",
      },
      async (c) =>
        (
          await c.query(
            "EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT b.receivable_id,b.raw_outstanding_minor FROM app_read.receivable_balances b WHERE b.receivable_id=$1",
            [d],
          )
        ).rows,
    );
    let debtReads = 0,
      queries = 0;
    const measuredPool = countedPool(pool, (sql) => {
      queries++;
      if (sql.includes("app_read.receivable_balances")) debtReads++;
    });
    const started = performance.now();
    try {
      await recordEffectiveReversal(measuredPool, {
        ...financeIdentity(f),
        ...proof,
        paymentId: p.paymentId,
        kind: "REFUND",
        amountMinor: String(count),
        withdrawals: origins
          .split(",")
          .map((allocationId) => ({ allocationId, amountMinor: "1" })),
      });
    } finally {
      const elapsedMs = performance.now() - started;
      await mkdir("test-results/security", { recursive: true });
      await writeFile(
        `test-results/security/finance-profile-${count}.json`,
        JSON.stringify(
          { count, elapsedMs, queries, debtReads, distinctDebts: 1, plan },
          null,
          2,
        ),
      );
      console.info(
        JSON.stringify({
          event: "SEC_FINANCE_PROFILE",
          origins: count,
          elapsedMs,
          queries,
          debtReads,
        }),
      );
    }
    expect(await tuple(pool, f, p.paymentId)).toEqual([
      String(count),
      String(count),
      "0",
      "0",
    ]);
    expect((await debt(pool, f, d))?.outstanding_minor).toBe(String(count));
    // Fixed work per touched debt, rather than two full balance queries per origin.
    expect(debtReads).toBeLessThanOrEqual(8);
  },
  180000,
);

test("SEC withdrawal audits preserve interleaved debts and a previously partially withdrawn origin", async () => {
  const f = await financeFixture(pool),
    a = await obligation(pool, f, "3"),
    b = await obligation(pool, f, "2");
  const p = await pay(pool, f, "5", [
    { receivableId: a, amountMinor: "2" },
    { receivableId: b, amountMinor: "1" },
    { receivableId: a, amountMinor: "1" },
    { receivableId: b, amountMinor: "1" },
  ]);
  const [a1, b1, a2, b2] = p.allocationIds;
  if (!a1 || !b1 || !a2 || !b2) throw Error("AUDIT_ORIGINS_MISSING");
  await recordEffectiveReversal(pool, {
    ...financeIdentity(f),
    ...proof,
    paymentId: p.paymentId,
    kind: "REFUND",
    amountMinor: "1",
    withdrawals: [{ allocationId: a1, amountMinor: "1" }],
  });
  const input = {
    ...financeIdentity(f),
    ...proof,
    paymentId: p.paymentId,
    kind: "REFUND" as const,
    amountMinor: "4",
    withdrawals: [b1, a1, b2, a2].map((allocationId) => ({
      allocationId,
      amountMinor: "1",
    })),
  };
  const result = await recordEffectiveReversal(pool, input);
  const rows = await financeQuery(
    pool,
    financeIdentity(f),
    "FinancialChronology",
    async (c) =>
      (
        await c.query<{ target_id: string; before: string; after: string }>(
          "SELECT target_id,before_summary->>'outstandingMinor' AS before,after_summary->>'outstandingMinor' AS after FROM app.audit_events WHERE client_operation_id=$1 AND target_kind='ALLOCATION_REVERSAL'",
          [input.clientOperationId],
        )
      ).rows,
  );
  const events = new Map(
    rows.map((row) => [row.target_id, [row.before, row.after]]),
  );
  const expected = [
    ["0", "1"],
    ["1", "2"],
    ["1", "2"],
    ["2", "3"],
  ];
  expect(rows).toHaveLength(4);
  expect(result.resultIds.slice(1)).toHaveLength(4);
  for (const [index, id] of result.resultIds.slice(1).entries())
    expect(events.get(id)).toEqual(expected[index]);
  expect(await tuple(pool, f, p.paymentId)).toEqual(["5", "5", "0", "0"]);
  expect((await debt(pool, f, a))?.outstanding_minor).toBe("3");
  expect((await debt(pool, f, b))?.outstanding_minor).toBe("2");
});

test("SEC final debt validation fails closed after transaction context loss and rolls back all facts", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f, "2");
  const p = await pay(pool, f, "2", [
    { receivableId: d, amountMinor: "1" },
    { receivableId: d, amountMinor: "1" },
  ]);
  let debtReads = 0;
  const checked = countedPool(
    pool,
    (sql) => {
      if (sql.includes("app_read.receivable_balances")) debtReads++;
    },
    async (c, sql) => {
      if (sql.includes("app_read.receivable_balances") && debtReads === 2)
        await c.query("SELECT set_config('app.user_id','',true)");
    },
  );
  const input = {
    ...financeIdentity(f),
    ...proof,
    paymentId: p.paymentId,
    kind: "REFUND" as const,
    amountMinor: "2",
    withdrawals: p.allocationIds.map((allocationId) => ({
      allocationId,
      amountMinor: "1",
    })),
  };
  await expect(recordEffectiveReversal(checked, input)).rejects.toThrow(
    "FINANCIAL_TARGET_NOT_FOUND",
  );
  expect(await tuple(pool, f, p.paymentId)).toEqual(["2", "0", "2", "0"]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("0");
  expect(
    runTestSql(
      `SELECT (SELECT count(*) FROM app.payment_reversals WHERE client_operation_id='${input.clientOperationId}')+(SELECT count(*) FROM app.allocation_reversals WHERE client_operation_id='${input.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${input.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${input.clientOperationId}')`,
    ),
  ).toBe("0");
});
