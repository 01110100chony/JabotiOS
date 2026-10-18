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
  writeOffReceivable,
  creditAdjustment,
  reverseAdjustment,
} from "../../src/server/finance/adjustments";
import {
  releaseAllocation,
  voidDuplicatePayment,
} from "../../src/server/finance/corrections";
import { allocatePayment } from "../../src/server/finance/payments";
import { runTestSql } from "../support/postgres";
const pool = correctionPool();
afterAll(() => pool.end());
test("FG-040 two blocked runtime connections serialize allocation versus writeoff", async () => {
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
        writeOffReceivable(pool, {
          ...identity(f),
          ...proof,
          receivableId: d,
          amountMinor: "10000",
        }),
    );
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("0");
  expect([
    ["10000", "0", "10000", "0"],
    ["10000", "0", "0", "10000"],
  ]).toContainEqual(await tuple(pool, f, p.paymentId));
  expect(
    runTestSql(
      `SELECT coalesce(sum(amount_minor),0) FROM app.receivable_adjustments WHERE receivable_id='${d}'`,
    ),
  ).toBe((await tuple(pool, f, p.paymentId))[2] === "10000" ? "0" : "10000");
});
test("same operation concurrent release replays, changed hash and second overrelease leave no effect", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]),
    a = p.allocationIds[0];
  if (!a) throw Error("FIXTURE");
  const i = {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      kind: "RELEASE_ALLOCATION" as const,
      amountMinor: "6000",
      withdrawals: [{ allocationId: a, amountMinor: "6000" }],
    },
    r = await financeRace(
      f,
      (p) => releaseAllocation(p, i),
      (p) => releaseAllocation(p, i),
    );
  expect(r.every((x) => x.status === "fulfilled")).toBe(true);
  expect(
    r
      .flatMap((x) => (x.status === "fulfilled" ? [x.value.replayed] : []))
      .sort(),
  ).toEqual([false, true]);
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "4000",
    "6000",
  ]);
  await expect(
    releaseAllocation(pool, { ...i, amountMinor: "5000" }),
  ).rejects.toThrow("IDEMPOTENCY_CONFLICT");
  const bad = { ...i, ...identity(f) };
  await expect(releaseAllocation(pool, bad)).rejects.toThrow(
    "ALLOCATION_ORIGIN_LIMIT",
  );
  expect(
    runTestSql(
      `SELECT(SELECT count(*) FROM app.financial_corrections WHERE client_operation_id='${bad.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${bad.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${bad.clientOperationId}')`,
    ),
  ).toBe("0");
});
test("two adjustment reversals cannot exceed one original credit", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    credit = await creditAdjustment(pool, {
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "2000",
    }),
    i = () => ({
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "1500",
      originalAdjustmentId: credit.entityId,
    }),
    r = await financeRace(
      f,
      (p) => reverseAdjustment(p, i()),
      (p) => reverseAdjustment(p, i()),
    );
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("9500");
});
test("VOID safely locks more than100 remaining allocation origins without an artificial lifetime limit", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f, "101"),
    p1 = await pay(pool, f, "101"),
    p2 = await pay(pool, f, "101");
  runTestSql(
    `INSERT INTO app.payment_allocations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,receivable_id,currency,amount_minor,effective_at) SELECT gen_random_uuid(),'${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'${p2.paymentId}','${d}','BRL',1,clock_timestamp() FROM generate_series(1,101)`,
  );
  await voidDuplicatePayment(pool, {
    ...identity(f),
    ...proof,
    kind: "VOID_DUPLICATE",
    paymentId: p2.paymentId,
    canonicalPaymentId: p1.paymentId,
    amountMinor: "101",
  });
  expect(await tuple(pool, f, p2.paymentId)).toEqual(["0", "0", "0", "0"]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("101");
}, 180000);
