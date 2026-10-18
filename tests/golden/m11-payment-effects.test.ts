import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import {
  correctionPool,
  financeFixture,
  financeIdentity as identity,
  obligation,
  pay,
  tuple,
  debt,
  proof,
  type FinanceFixture,
} from "../support/corrections";
import {
  recordEffectiveReversal,
  restorePayment,
  type ReversalInput,
} from "../../src/server/finance/payment-effects";
import {
  recordManualPayment,
  allocatePayment,
} from "../../src/server/finance/payments";
import {
  reversalRestorableBalance,
  reversalAllocationEffects,
} from "../../src/server/finance/payment-effect-queries";
import { financeQuery } from "../../src/server/finance/receivable-queries";
import { runTestSql } from "../support/postgres";
const pool = correctionPool();
afterAll(() => pool.end());
function origin(p: { allocationIds: string[] }) {
  const id = p.allocationIds[0];
  if (!id) throw Error("FIXTURE");
  return id;
}
const input = (
  f: FinanceFixture,
  paymentId: string,
  amountMinor: string,
  allocationId?: string,
  x = "0",
  kind: ReversalInput["kind"] = "REFUND",
): ReversalInput => ({
  ...identity(f),
  ...proof,
  paymentId,
  amountMinor,
  kind,
  withdrawals:
    allocationId && x !== "0" ? [{ allocationId, amountMinor: x }] : [],
});
test.each([
  {
    fg: "014",
    g: "10000",
    r: "10000",
    x: "10000",
    kind: "REFUND" as const,
    expected: ["10000", "10000", "0", "0"],
    o: "10000",
    status: "REVERSED",
  },
  {
    fg: "015",
    g: "10000",
    r: "3000",
    x: "3000",
    kind: "REFUND" as const,
    expected: ["10000", "3000", "7000", "0"],
    o: "3000",
    status: "PARTIALLY_REVERSED",
  },
  {
    fg: "016",
    g: "12000",
    r: "1500",
    x: "0",
    kind: "REFUND" as const,
    expected: ["12000", "1500", "10000", "500"],
    o: "0",
    status: "PARTIALLY_REVERSED",
  },
  {
    fg: "017",
    g: "12000",
    r: "3000",
    x: "1000",
    kind: "REFUND" as const,
    expected: ["12000", "3000", "9000", "0"],
    o: "1000",
    status: "PARTIALLY_REVERSED",
  },
  {
    fg: "019",
    g: "10000",
    r: "6000",
    x: "6000",
    kind: "CHARGEBACK" as const,
    expected: ["10000", "6000", "4000", "0"],
    o: "6000",
    status: "PARTIALLY_REVERSED",
  },
])(
  "FG-$fg exact effective reversal with explicit x and stable replay",
  async (c) => {
    const f = await financeFixture(pool),
      d = await obligation(pool, f),
      p = await pay(pool, f, c.g, [{ receivableId: d, amountMinor: "10000" }]),
      i = input(f, p.paymentId, c.r, origin(p), c.x, c.kind),
      r = await recordEffectiveReversal(pool, i);
    expect(await recordEffectiveReversal(pool, i)).toEqual({
      ...r,
      replayed: true,
    });
    expect(await tuple(pool, f, p.paymentId)).toEqual(c.expected);
    expect((await debt(pool, f, d))?.outstanding_minor).toBe(c.o);
    expect(
      runTestSql(
        `SELECT status FROM app_read.payment_balances WHERE payment_id='${p.paymentId}'`,
      ),
    ).toBe(c.status);
    expect(
      (
        await reversalAllocationEffects(pool, {
          ...identity(f),
          reversalId: r.entityId,
        })
      ).map((x) => x.amount_minor),
    ).toEqual(c.x === "0" ? [] : [c.x]);
    expect(
      runTestSql(
        `SELECT gross_minor FROM app.payments WHERE id='${p.paymentId}'`,
      ),
    ).toBe(c.g);
    expect(
      runTestSql(
        `SELECT source FROM app.audit_events WHERE target_id='${r.entityId}'`,
      ),
    ).toBe(
      c.kind === "CHARGEBACK" ? "CHARGEBACK_EFFECTIVE" : "REVERSAL_EFFECTIVE",
    );
    await expect(
      recordEffectiveReversal(pool, { ...i, amountMinor: "1" }),
    ).rejects.toThrow("IDEMPOTENCY_CONFLICT");
  },
);
test("FG-018 insufficient explicit deallocation rejects before any success fact/audit/receipt", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "12000", [
      { receivableId: d, amountMinor: "10000" },
    ]),
    i = input(f, p.paymentId, "3000");
  await expect(recordEffectiveReversal(pool, i)).rejects.toThrow(
    "ATOMIC_DEALLOCATION_REQUIRED",
  );
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "12000",
    "0",
    "10000",
    "2000",
  ]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("0");
  expect(
    runTestSql(
      `SELECT(SELECT count(*) FROM app.payment_reversals WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.allocation_reversals WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')`,
    ),
  ).toBe("0");
});
test("FG-021 restoration restores principal only and leaves the obligation open", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]),
    r = await recordEffectiveReversal(
      pool,
      input(f, p.paymentId, "6000", origin(p), "6000", "CHARGEBACK"),
    ),
    i = {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      amountMinor: "6000",
      reversalId: r.entityId,
    },
    s = await restorePayment(pool, i);
  expect(await restorePayment(pool, i)).toEqual({ ...s, replayed: true });
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "4000",
    "6000",
  ]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("6000");
  expect(
    (
      await reversalRestorableBalance(pool, {
        ...identity(f),
        reversalId: r.entityId,
      })
    )?.restorable_minor,
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT sum(amount_minor) FROM app.allocation_reversals WHERE payment_reversal_id='${r.entityId}'`,
    ),
  ).toBe("6000");
});
test("FG-022 explicit new allocation after restoration leaves original allocation and withdrawal intact", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]),
    r = await recordEffectiveReversal(
      pool,
      input(f, p.paymentId, "6000", origin(p), "6000"),
    );
  await restorePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    amountMinor: "6000",
    reversalId: r.entityId,
  });
  const i = {
      ...identity(f),
      paymentId: p.paymentId,
      currency: "BRL",
      allocations: [{ receivableId: d, amountMinor: "6000" }],
    },
    a = await allocatePayment(pool, i);
  expect(await allocatePayment(pool, i)).toEqual({ ...a, replayed: true });
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "10000",
    "0",
  ]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("0");
  expect(
    runTestSql(
      `SELECT string_agg(amount_minor::text,',' ORDER BY amount_minor) FROM app.payment_allocations WHERE payment_id='${p.paymentId}'`,
    ),
  ).toBe("6000,10000");
});
test("FG-035 reversal cannot exceed net available principal", async () => {
  const f = await financeFixture(pool),
    p = await pay(pool, f);
  await recordEffectiveReversal(pool, input(f, p.paymentId, "8000"));
  await expect(
    recordEffectiveReversal(pool, input(f, p.paymentId, "2001")),
  ).rejects.toThrow("AMOUNT_EXCEEDS_REVERSIBLE");
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "8000",
    "0",
    "2000",
  ]);
});
test("FG-036 restoration1001 cannot use another reversals remaining balance", async () => {
  const f = await financeFixture(pool),
    p = await pay(pool, f),
    r1 = await recordEffectiveReversal(pool, input(f, p.paymentId, "3000"));
  await recordEffectiveReversal(pool, input(f, p.paymentId, "2000"));
  await restorePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    amountMinor: "2000",
    reversalId: r1.entityId,
  });
  await expect(
    restorePayment(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      amountMinor: "1001",
      reversalId: r1.entityId,
    }),
  ).rejects.toThrow("ORIGIN_RESTORABLE_LIMIT");
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "3000",
    "0",
    "7000",
  ]);
});
test("FG-037 allocation origin limit has priority and never exceeds original6000", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f, "6000"),
    p = await pay(pool, f, "10000", [{ receivableId: d, amountMinor: "6000" }]);
  await recordEffectiveReversal(
    pool,
    input(f, p.paymentId, "5000", origin(p), "5000"),
  );
  await expect(
    recordEffectiveReversal(
      pool,
      input(f, p.paymentId, "2000", origin(p), "1001"),
    ),
  ).rejects.toThrow("ALLOCATION_ORIGIN_LIMIT");
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "5000",
    "1000",
    "4000",
  ]);
});
test("FG-038 x2000 cannot accompany reversal1000", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f, "6000"),
    p = await pay(pool, f, "10000", [{ receivableId: d, amountMinor: "6000" }]);
  await expect(
    recordEffectiveReversal(
      pool,
      input(f, p.paymentId, "1000", origin(p), "2000"),
    ),
  ).rejects.toThrow("REVERSAL_DEALLOCATION_LIMIT");
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "6000",
    "4000",
  ]);
});
test("FG-045 September effective refund of August money retains negative September flow", async () => {
  const f = await financeFixture(pool),
    p = await recordManualPayment(pool, {
      ...identity(f),
      ...proof,
      customerId: f.customerId,
      grossMinor: "10000",
      confirmedAt: "2026-08-15T12:00:00Z",
      method: "CASH",
      payerName: "Pagador",
    }),
    d = randomUUID(),
    a = randomUUID();
  runTestSql(
    `INSERT INTO app.receivables(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number,currency,principal_minor,issued_at,due_date,description,customer_name_snapshot,origin_kind,origin_key,installment_no) VALUES('${d}','${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'${f.customerId}','FG045-${d}','BRL',10000,'2026-08-01T12:00:00Z','2026-08-31','Entrega','Cliente','MANUAL','${d}',1); INSERT INTO app.payment_allocations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,receivable_id,currency,amount_minor,effective_at) VALUES('${a}','${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'${p.paymentId}','${d}','BRL',10000,'2026-08-16T12:00:00Z');`,
  );
  await recordEffectiveReversal(pool, {
    ...input(f, p.paymentId, "3000", a, "3000"),
    effectiveAt: "2026-09-10T12:00:00Z",
  });
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "3000",
    "7000",
    "0",
  ]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("3000");
  const flow = await financeQuery(
    pool,
    identity(f),
    "EffectiveReversals",
    async (c) =>
      (
        await c.query<{ gross: string; reversals: string; net: string }>(
          "WITH g AS(SELECT coalesce(sum(gross_minor),0) v FROM app_read.canonical_payment_facts WHERE confirmed_at>='2026-09-01T00:00:00Z' AND confirmed_at<'2026-10-01T00:00:00Z'),r AS(SELECT coalesce(sum(amount_minor),0) v FROM app.payment_reversals WHERE effective_at>='2026-09-01T00:00:00Z' AND effective_at<'2026-10-01T00:00:00Z') SELECT g.v::text gross,r.v::text reversals,(g.v-r.v)::text net FROM g,r",
        )
      ).rows[0],
  );
  expect(flow).toEqual({ gross: "0", reversals: "3000", net: "-3000" });
});
test("FG-049 partial restoration followed by new reversal conserves all origin facts", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]),
    r1 = await recordEffectiveReversal(
      pool,
      input(f, p.paymentId, "6000", origin(p), "6000"),
    );
  await restorePayment(pool, {
    ...identity(f),
    ...proof,
    paymentId: p.paymentId,
    amountMinor: "2000",
    reversalId: r1.entityId,
  });
  const i = input(f, p.paymentId, "3000", origin(p), "1000");
  await recordEffectiveReversal(pool, i);
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "7000",
    "3000",
    "0",
  ]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("7000");
  expect(
    runTestSql(
      `SELECT sum(amount_minor) FROM app.allocation_reversals WHERE allocation_id='${origin(p)}'`,
    ),
  ).toBe("7000");
});
