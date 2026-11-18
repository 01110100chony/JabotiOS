import { afterAll, expect, test } from "vitest";
import {
  correctionPool,
  financeFixture,
  financeIdentity as identity,
  obligation,
  pay,
  tuple,
  debt,
  proof,
} from "../support/corrections";
import { financeRace } from "../support/finance-race";
import {
  recordEffectiveReversal,
  restorePayment,
} from "../../src/server/finance/payment-effects";
import {
  recordManualPayment,
  allocatePayment,
} from "../../src/server/finance/payments";
import {
  voidDuplicatePayment,
  releaseAllocation,
} from "../../src/server/finance/corrections";
import { runTestSql } from "../support/postgres";
import { correctionSnapshot } from "../../src/server/finance/correction-queries";
import { runtimePool } from "../support/outbox";
const pool = correctionPool();
afterAll(() => pool.end());

for (const consumer of ["reversal", "allocation"] as const)
  test(`older ${consumer} transaction restarts after a newer restoration, preserving every knowledge cutoff`, async () => {
    const f = await financeFixture(pool),
      d = await obligation(pool, f),
      p = await pay(pool, f),
      r = await recordEffectiveReversal(pool, {
        ...identity(f),
        ...proof,
        paymentId: p.paymentId,
        kind: "REFUND",
        amountMinor: "6000",
        withdrawals: [],
      }),
      older = runtimePool("user", 1),
      paused = await older.connect();
    let released = false;
    try {
      // A real BEGIN fixes the older timestamp. PostgreSQL retains it when
      // financeCommand resumes with BEGIN on this one-connection pool.
      await paused.query("BEGIN");
      const cutoff = (
        await paused.query<{ value: string }>(
          `SELECT to_char(transaction_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') value`,
        )
      ).rows[0]?.value;
      if (!cutoff) throw Error("FIXTURE");
      const restored = await restorePayment(pool, {
        ...identity(f),
        ...proof,
        paymentId: p.paymentId,
        reversalId: r.entityId,
        amountMinor: "6000",
      });
      paused.release();
      released = true;
      const operation = identity(f);
      if (consumer === "reversal")
        await recordEffectiveReversal(older, {
          ...operation,
          ...proof,
          paymentId: p.paymentId,
          kind: "REFUND",
          amountMinor: "6000",
          withdrawals: [],
        });
      else
        await allocatePayment(older, {
          ...operation,
          paymentId: p.paymentId,
          currency: "BRL",
          allocations: [{ receivableId: d, amountMinor: "6000" }],
        });
      const effectiveCutoff = runTestSql(
        `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      );
      expect(
        (
          await correctionSnapshot(pool, {
            ...identity(f),
            effectiveCutoff,
            knowledgeCutoff: cutoff,
          })
        ).find((row) => row.payment_id === p.paymentId),
      ).toMatchObject({
        gross_minor: "10000",
        reversed_minor: "6000",
        allocated_minor: "0",
        unallocated_minor: "4000",
      });
      expect(
        runTestSql(`SELECT bool_and(t.created_at>=s.created_at) FROM (
        SELECT created_at FROM app.payment_reversals WHERE client_operation_id='${operation.clientOperationId}'
        UNION ALL SELECT created_at FROM app.payment_allocations WHERE client_operation_id='${operation.clientOperationId}'
        UNION ALL SELECT created_at FROM app.audit_events WHERE client_operation_id='${operation.clientOperationId}'
        UNION ALL SELECT created_at FROM app.command_receipts WHERE client_operation_id='${operation.clientOperationId}'
      )t CROSS JOIN app.payment_restorations s WHERE s.id='${restored.entityId}'`),
      ).toBe("t");
      expect(await tuple(pool, f, p.paymentId)).toEqual(
        consumer === "reversal"
          ? ["10000", "6000", "0", "4000"]
          : ["10000", "0", "6000", "4000"],
      );
    } finally {
      if (!released) {
        await paused.query("ROLLBACK");
        paused.release();
      }
      await older.end();
    }
  });
test("backdated money cannot consume a later correction release, preserving PostgreSQL microseconds", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]),
    allocationId = p.allocationIds[0];
  if (!allocationId) throw Error("FIXTURE");
  const correction = await releaseAllocation(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      kind: "RELEASE_ALLOCATION",
      amountMinor: "6000",
      withdrawals: [{ allocationId, amountMinor: "6000" }],
    }),
    effectiveAt = runTestSql(
      `SELECT to_char((effective_at-interval '1 microsecond') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM app.financial_corrections WHERE id='${correction.entityId}'`,
    );
  await expect(
    recordEffectiveReversal(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      kind: "REFUND",
      amountMinor: "6000",
      withdrawals: [],
      effectiveAt,
    }),
  ).rejects.toThrow("INVALID_FINANCIAL_CHRONOLOGY");
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "4000",
    "6000",
  ]);
});
test("FG-039 barrier-controlled allocation versus refund has exactly one winner", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f),
    r = await financeRace(
      f,
      (pool) =>
        allocatePayment(pool, {
          ...identity(f),
          paymentId: p.paymentId,
          currency: "BRL",
          allocations: [{ receivableId: d, amountMinor: "10000" }],
        }),
      (pool) =>
        recordEffectiveReversal(pool, {
          ...identity(f),
          ...proof,
          paymentId: p.paymentId,
          kind: "REFUND",
          amountMinor: "3000",
          withdrawals: [],
        }),
    );
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const t = await tuple(pool, f, p.paymentId);
  expect([
    ["10000", "3000", "0", "7000"],
    ["10000", "0", "10000", "0"],
  ]).toContainEqual(t);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe(
    t[1] === "3000" ? "10000" : "0",
  );
});
test("concurrent restorations are limited by the specific reversal and never revive allocation", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]),
    a = p.allocationIds[0];
  if (!a) throw Error("FIXTURE");
  const r = await recordEffectiveReversal(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      kind: "REFUND",
      amountMinor: "6000",
      withdrawals: [{ allocationId: a, amountMinor: "6000" }],
    }),
    i = () => ({
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      reversalId: r.entityId,
      amountMinor: "4000",
    }),
    results = await financeRace(
      f,
      (p) => restorePayment(p, i()),
      (p) => restorePayment(p, i()),
    );
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "2000",
    "4000",
    "4000",
  ]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("6000");
});
test("same-operation real reversal and restoration return identical IDs on two connections", async () => {
  const f = await financeFixture(pool),
    p = await pay(pool, f),
    i = {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      kind: "REFUND" as const,
      amountMinor: "3000",
      withdrawals: [],
    },
    r = await financeRace(
      f,
      (p) => recordEffectiveReversal(p, i),
      (p) => recordEffectiveReversal(p, i),
    ),
    ids = r.flatMap((x) =>
      x.status === "fulfilled" ? [x.value.entityId] : [],
    );
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
  expect(
    r
      .flatMap((x) => (x.status === "fulfilled" ? [x.value.replayed] : []))
      .sort(),
  ).toEqual([false, true]);
  const reversalId = ids[0];
  if (!reversalId) throw Error("FIXTURE");
  const s = {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      reversalId,
      amountMinor: "2000",
    },
    restored = await financeRace(
      f,
      (p) => restorePayment(p, s),
      (p) => restorePayment(p, s),
    );
  expect(
    restored
      .flatMap((x) => (x.status === "fulfilled" ? [x.value.replayed] : []))
      .sort(),
  ).toEqual([false, true]);
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "1000",
    "0",
    "9000",
  ]);
});
test("backdated reversal cannot consume principal restored later; rollback removes inserted facts and evidence", async () => {
  const f = await financeFixture(pool),
    p = await recordManualPayment(pool, {
      ...identity(f),
      ...proof,
      customerId: f.customerId,
      grossMinor: "10000",
      confirmedAt: "2026-08-01T00:00:00Z",
      method: "CASH",
      payerName: "Pagador",
    }),
    r = await recordEffectiveReversal(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      kind: "REFUND",
      amountMinor: "6000",
      withdrawals: [],
      effectiveAt: "2026-09-01T00:00:00Z",
    });
  await restorePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    reversalId: r.entityId,
    amountMinor: "6000",
    effectiveAt: "2026-09-03T00:00:00Z",
  });
  const i = {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    kind: "REFUND" as const,
    amountMinor: "6000",
    withdrawals: [],
    effectiveAt: "2026-09-02T00:00:00Z",
  };
  await expect(recordEffectiveReversal(pool, i)).rejects.toThrow(
    "INVALID_FINANCIAL_CHRONOLOGY",
  );
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "0",
    "10000",
  ]);
  expect(
    runTestSql(
      `SELECT(SELECT count(*) FROM app.payment_reversals WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')`,
    ),
  ).toBe("0");
});
test("full money reversal supports more than100 explicit allocation origins; no duplicate VOID with R>0", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f, "101"),
    p = await pay(pool, f, "101"),
    canonical = await pay(pool, f, "101");
  const rows = runTestSql(
    `WITH inserted AS(INSERT INTO app.payment_allocations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,receivable_id,currency,amount_minor,effective_at) SELECT gen_random_uuid(),'${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'${p.paymentId}','${d}','BRL',1,clock_timestamp() FROM generate_series(1,101) RETURNING id) SELECT string_agg(id::text,',') FROM inserted`,
  );
  await recordEffectiveReversal(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    kind: "REFUND",
    amountMinor: "101",
    withdrawals: rows
      .split(",")
      .map((allocationId) => ({ allocationId, amountMinor: "1" })),
  });
  expect(await tuple(pool, f, p.paymentId)).toEqual(["101", "101", "0", "0"]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("101");
  await expect(
    voidDuplicatePayment(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      canonicalPaymentId: canonical.paymentId,
      kind: "VOID_DUPLICATE",
      amountMinor: "101",
    }),
  ).rejects.toThrow("INVALID_DUPLICATE_CORRECTION");
}, 180000);
