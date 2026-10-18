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
import {
  creditAdjustment,
  writeOffReceivable,
  cancelReceivable,
  reverseAdjustment,
  debitAdjustment,
} from "../../src/server/finance/adjustments";
import {
  correctAllocation,
  voidDuplicatePayment,
} from "../../src/server/finance/corrections";
import { canonicalPayments } from "../../src/server/finance/payment-queries";
import {
  writeOffBalance,
  correctionSnapshot,
} from "../../src/server/finance/correction-queries";
import { runTestSql } from "../support/postgres";
const pool = correctionPool();
afterAll(() => pool.end());
test("FG-023 partial writeoff leaves7500 without cash and replays exactly", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    i = { ...identity(f), ...proof, receivableId: d, amountMinor: "2500" },
    r = await writeOffReceivable(pool, i);
  expect(await writeOffReceivable(pool, i)).toEqual({ ...r, replayed: true });
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("7500");
  expect((await debt(pool, f, d))?.status).toBe("OPEN");
  expect(await canonicalPayments(pool, identity(f))).toEqual([]);
  await expect(
    writeOffReceivable(pool, {
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "7501",
    }),
  ).rejects.toThrow("EXCEEDS_OUTSTANDING");
});
test("FG-024 payment7000 plus writeoff3000 settles as WRITTEN_OFF, received7000", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "7000", [{ receivableId: d, amountMinor: "7000" }]);
  await writeOffReceivable(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "3000",
  });
  expect(await tuple(pool, f, p.paymentId)).toEqual(["7000", "0", "7000", "0"]);
  expect((await debt(pool, f, d))?.status).toBe("WRITTEN_OFF");
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("0");
  expect(
    (await writeOffBalance(pool, { ...identity(f), receivableId: d }))
      ?.written_off_minor,
  ).toBe("3000");
});
test("FG-025 full commercial cancellation leaves no money facts", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f);
  await expect(
    cancelReceivable(pool, {
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "9999",
    }),
  ).rejects.toThrow("CANCEL_REQUIRES_FULL_OUTSTANDING");
  await cancelReceivable(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "10000",
  });
  expect((await debt(pool, f, d))?.status).toBe("CANCELLED");
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("0");
  expect(await canonicalPayments(pool, identity(f))).toEqual([]);
});
test("FG-026 paid obligation release and cancellation are one atomic command", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]),
    id = p.allocationIds[0];
  if (!id) throw Error("FIXTURE");
  const i = {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "10000",
    releases: [
      {
        ...proof,
        kind: "RELEASE_ALLOCATION" as const,
        paymentId: p.paymentId,
        amountMinor: "10000",
        withdrawals: [{ allocationId: id, amountMinor: "10000" }],
      },
    ],
  };
  await expect(
    cancelReceivable(pool, { ...i, amountMinor: "10001" }),
  ).rejects.toThrow("EXCEEDS_OUTSTANDING");
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "10000",
    "0",
  ]);
  const r = await cancelReceivable(pool, i);
  expect(await cancelReceivable(pool, i)).toEqual({ ...r, replayed: true });
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "0",
    "10000",
  ]);
  expect((await debt(pool, f, d))?.status).toBe("CANCELLED");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.financial_corrections WHERE client_operation_id='${i.clientOperationId}'`,
    ),
  ).toBe("1");
});
test("FG-027 REALLOCATE4000 conserves payment and both origin/destination balances", async () => {
  const f = await financeFixture(pool),
    d1 = await obligation(pool, f),
    d2 = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d1, amountMinor: "10000" },
    ]),
    allocationId = p.allocationIds[0];
  if (!allocationId) throw Error("FIXTURE");
  const i = {
      ...identity(f),
      ...proof,
      kind: "REALLOCATE" as const,
      paymentId: p.paymentId,
      amountMinor: "4000",
      withdrawals: [{ allocationId, amountMinor: "4000" }],
      allocations: [{ receivableId: d2, amountMinor: "4000" }],
    },
    r = await correctAllocation(pool, i);
  expect(await correctAllocation(pool, i)).toEqual({ ...r, replayed: true });
  expect(await tuple(pool, f, p.paymentId)).toEqual([
    "10000",
    "0",
    "10000",
    "0",
  ]);
  expect((await debt(pool, f, d1))?.outstanding_minor).toBe("4000");
  expect((await debt(pool, f, d2))?.outstanding_minor).toBe("6000");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_allocations WHERE correction_id='${r.entityId}'`,
    ),
  ).toBe("1");
  await expect(
    correctAllocation(pool, {
      ...i,
      ...identity(f),
      allocations: [{ receivableId: d2, amountMinor: "3999" }],
    }),
  ).rejects.toThrow("CORRECTION_CONSERVATION");
});
test("FG-028 full duplicate correction preserves original gross and repairs canonical allocation", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    p1 = await pay(pool, f),
    p2 = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]);
  const i = {
      ...identity(f),
      ...proof,
      kind: "VOID_DUPLICATE" as const,
      paymentId: p2.paymentId,
      canonicalPaymentId: p1.paymentId,
      amountMinor: "10000",
      allocations: [{ receivableId: d, amountMinor: "10000" }],
    },
    r = await voidDuplicatePayment(pool, i);
  expect(await voidDuplicatePayment(pool, i)).toEqual({ ...r, replayed: true });
  expect(await tuple(pool, f, p1.paymentId)).toEqual([
    "10000",
    "0",
    "10000",
    "0",
  ]);
  expect(await tuple(pool, f, p2.paymentId)).toEqual(["0", "0", "0", "0"]);
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("0");
  expect(
    (await canonicalPayments(pool, identity(f))).map((p) => p.gross_minor),
  ).toEqual(["10000"]);
  expect(
    runTestSql(
      `SELECT gross_minor FROM app.payments WHERE id='${p2.paymentId}'`,
    ),
  ).toBe("10000");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.outbox_messages WHERE client_operation_id='${i.clientOperationId}'`,
    ),
  ).toBe("0");
  const p3 = await pay(pool, f);
  await expect(
    voidDuplicatePayment(pool, {
      ...i,
      ...identity(f),
      paymentId: p1.paymentId,
      canonicalPaymentId: p3.paymentId,
      allocations: [],
    }),
  ).rejects.toThrow("INVALID_CANONICAL_PAYMENT");
});
test("FG-043 reversing500 of CREDIT2000 preserves WRITE_OFF1000 and leaves7500", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    credit = await creditAdjustment(pool, {
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "2000",
    });
  await writeOffReceivable(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "1000",
  });
  await reverseAdjustment(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "500",
    originalAdjustmentId: credit.entityId,
  });
  expect((await debt(pool, f, d))?.outstanding_minor).toBe("7500");
  expect(
    await writeOffBalance(pool, { ...identity(f), receivableId: d }),
  ).toMatchObject({ credit_minor: "1500", written_off_minor: "1000" });
  await expect(
    reverseAdjustment(pool, {
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "1501",
      originalAdjustmentId: credit.entityId,
    }),
  ).rejects.toThrow("ADJUSTMENT_ORIGIN_LIMIT");
  const debit = await debitAdjustment(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "1000",
  });
  await pay(pool, f, "8500", [{ receivableId: d, amountMinor: "8500" }]);
  await expect(
    reverseAdjustment(pool, {
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "1",
      originalAdjustmentId: debit.entityId,
    }),
  ).rejects.toThrow("EXCEEDS_OUTSTANDING");
});
test("FG-052 financial effective and knowledge cutoffs preserve historical gross without fictitious refund", async () => {
  const f = await financeFixture(pool),
    p1 = await pay(pool, f),
    p2 = await pay(pool, f),
    before = runTestSql(
      "SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')",
    );
  await voidDuplicatePayment(pool, {
    ...identity(f),
    ...proof,
    kind: "VOID_DUPLICATE",
    paymentId: p2.paymentId,
    canonicalPaymentId: p1.paymentId,
    amountMinor: "10000",
  });
  const after = runTestSql(
      "SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')",
    ),
    history = await correctionSnapshot(pool, {
      ...identity(f),
      effectiveCutoff: before,
      knowledgeCutoff: after,
    }),
    current = await correctionSnapshot(pool, {
      ...identity(f),
      effectiveCutoff: after,
      knowledgeCutoff: after,
    }),
    old = await correctionSnapshot(pool, {
      ...identity(f),
      effectiveCutoff: before,
      knowledgeCutoff: before,
    });
  expect(history.map((p) => p.gross_minor)).toEqual(["10000", "10000"]);
  expect(old.map((p) => p.restated_gross_minor)).toEqual(["10000", "10000"]);
  expect(current.find((p) => p.payment_id === p2.paymentId)).toMatchObject({
    gross_minor: "0",
    allocated_minor: "0",
    unallocated_minor: "0",
    reversed_minor: "0",
  });
  expect(history.reduce((s, p) => s + BigInt(p.restated_gross_minor), 0n)).toBe(
    10000n,
  );
});
