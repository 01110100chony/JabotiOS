import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  financeFixture,
  financeIdentity as identity,
  manualObligation,
  financeMember,
} from "../support/finance";
import { issueReceivable } from "../../src/server/finance/receivables";
import {
  recordManualPayment,
  allocatePayment,
  type AllocationRequest,
} from "../../src/server/finance/payments";
import {
  paymentBalance,
  paymentAllocations,
  canonicalPayments,
} from "../../src/server/finance/payment-queries";
import { receivableBalance } from "../../src/server/finance/receivable-queries";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { calculateLineSubtotal } from "../../src/server/finance/money";
import { runTestSql } from "../support/postgres";
const pool = runtimePool("user", 8);
type Fixture = Awaited<ReturnType<typeof financeFixture>>;
afterAll(async () => {
  await pool.end();
});
const debt = async (f: Fixture, amount = "10000") =>
  (
    await issueReceivable(pool, {
      ...manualObligation(f),
      principalMinor: amount,
    })
  ).entityId;
const paymentInput = (
  f: Fixture,
  amount = "10000",
  allocations: AllocationRequest[] = [],
) => ({
  ...identity(f),
  customerId: f.customerId,
  currency: "BRL",
  grossMinor: amount,
  confirmedAt: new Date().toISOString(),
  method: "CASH" as const,
  payerName: "Pagador",
  allocations,
});
const tuple = async (f: Fixture, id: string) => {
  const b = await paymentBalance(pool, { ...identity(f), paymentId: id });
  return [
    b.gross_minor,
    b.reversed_minor,
    b.allocated_minor,
    b.unallocated_minor,
  ];
};
const outstanding = async (f: Fixture, id: string) =>
  (await receivableBalance(pool, { ...identity(f), receivableId: id }))
    ?.outstanding_minor;
test("FG-001 full payment/allocation is one atomic command with stable result IDs", async () => {
  const f = await financeFixture(pool),
    d = await debt(f),
    i = paymentInput(f, "10000", [{ receivableId: d, amountMinor: "10000" }]),
    r = await recordManualPayment(pool, i);
  expect(await tuple(f, r.paymentId)).toEqual(["10000", "0", "10000", "0"]);
  expect(await outstanding(f, d)).toBe("0");
  expect(
    (await receivableBalance(pool, { ...identity(f), receivableId: d }))
      ?.status,
  ).toBe("PAID");
  expect(await recordManualPayment(pool, i)).toEqual({ ...r, replayed: true });
  expect(r.allocationIds).toHaveLength(1);
  expect(
    runTestSql(
      `SELECT string_agg(source,',' ORDER BY source) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}'`,
    ),
  ).toBe("PAYMENT_ALLOCATED,PAYMENT_RECORDED");
  await expect(
    allocatePayment(pool, {
      ...identity(f),
      paymentId: r.paymentId,
      currency: "BRL",
      allocations: [{ receivableId: d, amountMinor: "1" }],
    }),
  ).rejects.toThrow();
});
test("FG-002 partial payment preserves principal and leaves7000 due", async () => {
  const f = await financeFixture(pool),
    d = await debt(f),
    i = paymentInput(f, "3000", [{ receivableId: d, amountMinor: "3000" }]),
    r = await recordManualPayment(pool, i);
  expect(await tuple(f, r.paymentId)).toEqual(["3000", "0", "3000", "0"]);
  expect(await outstanding(f, d)).toBe("7000");
  expect(
    (await receivableBalance(pool, { ...identity(f), receivableId: d }))
      ?.status,
  ).toBe("PARTIALLY_PAID");
  expect((await recordManualPayment(pool, i)).allocationIds).toEqual(
    r.allocationIds,
  );
});
test("FG-003 one canonical payment funds6000/4000 without N:N multiplication", async () => {
  const f = await financeFixture(pool),
    d1 = await debt(f, "6000"),
    d2 = await debt(f, "4000"),
    i = paymentInput(f, "10000", [
      { receivableId: d1, amountMinor: "6000" },
      { receivableId: d2, amountMinor: "4000" },
    ]),
    r = await recordManualPayment(pool, i);
  expect(await tuple(f, r.paymentId)).toEqual(["10000", "0", "10000", "0"]);
  expect([await outstanding(f, d1), await outstanding(f, d2)]).toEqual([
    "0",
    "0",
  ]);
  expect(r.allocationIds).toHaveLength(2);
  expect((await recordManualPayment(pool, i)).allocationIds).toEqual(
    r.allocationIds,
  );
  expect(
    (await canonicalPayments(pool, identity(f))).reduce(
      (s, p) => s + BigInt(p.gross_minor),
      0n,
    ),
  ).toBe(10000n);
  expect(
    await paymentAllocations(pool, { ...identity(f), paymentId: r.paymentId }),
  ).toHaveLength(2);
});
test("FG-004 two payments preserve earlier facts and jointly settle one debt", async () => {
  const f = await financeFixture(pool),
    d = await debt(f),
    p1 = await recordManualPayment(
      pool,
      paymentInput(f, "3000", [{ receivableId: d, amountMinor: "3000" }]),
    ),
    p2 = await recordManualPayment(
      pool,
      paymentInput(f, "7000", [{ receivableId: d, amountMinor: "7000" }]),
    );
  expect(await tuple(f, p1.paymentId)).toEqual(["3000", "0", "3000", "0"]);
  expect(await tuple(f, p2.paymentId)).toEqual(["7000", "0", "7000", "0"]);
  expect(await outstanding(f, d)).toBe("0");
  expect(await canonicalPayments(pool, identity(f))).toHaveLength(2);
});
test("FG-005 overpayment preserves12000 gross and2000 unallocated", async () => {
  const f = await financeFixture(pool),
    d = await debt(f),
    r = await recordManualPayment(
      pool,
      paymentInput(f, "12000", [{ receivableId: d, amountMinor: "10000" }]),
    );
  expect(await tuple(f, r.paymentId)).toEqual(["12000", "0", "10000", "2000"]);
  expect(await outstanding(f, d)).toBe("0");
  await expect(
    allocatePayment(pool, {
      ...identity(f),
      paymentId: r.paymentId,
      currency: "BRL",
      allocations: [{ receivableId: d, amountMinor: "2000" }],
    }),
  ).rejects.toThrow("EXCEEDS_OUTSTANDING");
});
test("FG-006 two real connections cannot allocate16000 from10000", async () => {
  const f = await financeFixture(pool),
    d1 = await debt(f, "8000"),
    d2 = await debt(f, "8000"),
    p = await recordManualPayment(pool, paymentInput(f)),
    results = await Promise.allSettled(
      [d1, d2].map((id) =>
        allocatePayment(pool, {
          ...identity(f),
          paymentId: p.paymentId,
          currency: "BRL",
          allocations: [{ receivableId: id, amountMinor: "8000" }],
        }),
      ),
    );
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const failure = results.find((x) => x.status === "rejected");
  expect(
    failure?.status === "rejected" ? String(failure.reason) : "",
  ).toContain("INSUFFICIENT_UNALLOCATED");
  expect(await tuple(f, p.paymentId)).toEqual(["10000", "0", "8000", "2000"]);
  expect([await outstanding(f, d1), await outstanding(f, d2)].sort()).toEqual([
    "0",
    "8000",
  ]);
});
test("FG-007 two payments racing for one obligation produce one allocation", async () => {
  const f = await financeFixture(pool),
    d = await debt(f),
    p1 = await recordManualPayment(pool, paymentInput(f)),
    p2 = await recordManualPayment(pool, paymentInput(f)),
    r = await Promise.allSettled(
      [p1, p2].map((p) =>
        allocatePayment(pool, {
          ...identity(f),
          paymentId: p.paymentId,
          currency: "BRL",
          allocations: [{ receivableId: d, amountMinor: "10000" }],
        }),
      ),
    );
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(await outstanding(f, d)).toBe("0");
  expect(
    [
      (await tuple(f, p1.paymentId))[3],
      (await tuple(f, p2.paymentId))[3],
    ].sort(),
  ).toEqual(["0", "10000"]);
});
test("FG-030 rejects USD without monetary/audit/receipt effect", async () => {
  const f = await financeFixture(pool),
    i = { ...paymentInput(f), currency: "USD" };
  await expect(recordManualPayment(pool, i)).rejects.toThrow(
    "CURRENCY_MISMATCH",
  );
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payments WHERE client_operation_id='${i.clientOperationId}'`,
    ),
  ).toBe("0");
});
test("FG-031 tenant mismatch rejects both application path and composite FK", async () => {
  const f = await financeFixture(pool),
    b = await financeFixture(pool),
    d = await debt(b),
    p = await recordManualPayment(pool, paymentInput(f)),
    i = {
      ...identity(f),
      paymentId: p.paymentId,
      currency: "BRL",
      allocations: [{ receivableId: d, amountMinor: "10000" }],
    };
  await expect(allocatePayment(pool, i)).rejects.toThrow(
    "FINANCIAL_LOCK_DENIED",
  );
  expect(await tuple(f, p.paymentId)).toEqual(["10000", "0", "0", "10000"]);
  expect(await outstanding(b, d)).toBe("10000");
  expect(() =>
    runTestSql(
      `INSERT INTO app.payment_allocations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,receivable_id,currency,amount_minor,effective_at) VALUES(gen_random_uuid(),'${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'${p.paymentId}','${d}','BRL',1,now())`,
    ),
  ).toThrow("foreign key");
});
test("FG-041 smallest minor unit and independent HALF_UP boundary", async () => {
  const f = await financeFixture(pool),
    d = await debt(f, "1"),
    p = await recordManualPayment(
      pool,
      paymentInput(f, "1", [{ receivableId: d, amountMinor: "1" }]),
    );
  expect(await tuple(f, p.paymentId)).toEqual(["1", "0", "1", "0"]);
  expect(await outstanding(f, d)).toBe("0");
  expect(
    calculateLineSubtotal({
      quantity: "0.005",
      unit: "M",
      configuredScale: 3,
      unitPriceMinor: 100n,
    }),
  ).toBe(1n);
  await expect(
    recordManualPayment(pool, paymentInput(f, "0")),
  ).rejects.toThrow();
});
test("FG-042 exact maximum bound rejects9000000000000001", async () => {
  const f = await financeFixture(pool),
    d = await debt(f, "9000000000000000"),
    p = await recordManualPayment(
      pool,
      paymentInput(f, "9000000000000000", [
        { receivableId: d, amountMinor: "9000000000000000" },
      ]),
    );
  expect(await tuple(f, p.paymentId)).toEqual([
    "9000000000000000",
    "0",
    "9000000000000000",
    "0",
  ]);
  expect(await outstanding(f, d)).toBe("0");
  await expect(
    recordManualPayment(pool, paymentInput(f, "9000000000000001")),
  ).rejects.toThrow();
});
test("FG-046 real precommit receipt failure rolls back allocation/audit then same key succeeds", async () => {
  const f = await financeFixture(pool),
    d = await debt(f),
    p = await recordManualPayment(pool, paymentInput(f)),
    i = {
      ...identity(f),
      paymentId: p.paymentId,
      currency: "BRL",
      allocations: [{ receivableId: d, amountMinor: "10000" }],
    };
  runTestSql(
    `ALTER TABLE app.command_receipts ADD CONSTRAINT m9_failure_probe CHECK(client_operation_id<>'${i.clientOperationId}'::uuid) NOT VALID`,
  );
  try {
    await expect(allocatePayment(pool, i)).rejects.toThrow("m9_failure_probe");
  } finally {
    runTestSql(
      "ALTER TABLE app.command_receipts DROP CONSTRAINT m9_failure_probe",
    );
  }
  expect(await tuple(f, p.paymentId)).toEqual(["10000", "0", "0", "10000"]);
  expect(
    runTestSql(
      `SELECT (SELECT count(*) FROM app.payment_allocations WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')`,
    ),
  ).toBe("0");
  await allocatePayment(pool, i);
  expect(await tuple(f, p.paymentId)).toEqual(["10000", "0", "10000", "0"]);
});
test("FG-047 same operation key/payload replays; changed3000→4000 fails", async () => {
  const f = await financeFixture(pool),
    d = await debt(f),
    p = await recordManualPayment(pool, paymentInput(f)),
    i = {
      ...identity(f),
      paymentId: p.paymentId,
      currency: "BRL",
      allocations: [{ receivableId: d, amountMinor: "3000" }],
    },
    r = await allocatePayment(pool, i);
  expect(await allocatePayment(pool, i)).toEqual({ ...r, replayed: true });
  await expect(
    allocatePayment(pool, {
      ...i,
      allocations: [{ receivableId: d, amountMinor: "4000" }],
    }),
  ).rejects.toThrow("IDEMPOTENCY_CONFLICT");
  expect(await tuple(f, p.paymentId)).toEqual(["10000", "0", "3000", "7000"]);
  expect(await outstanding(f, d)).toBe("7000");
});
test("FG-050 third-party requires explicit reason/evidence and O/M; payer/debtor remain distinct", async () => {
  const f = await financeFixture(pool),
    c2 = await createCustomer(pool, {
      ...identity(f),
      displayName: "Devedor distinto",
      kind: "PERSON",
    }),
    d = await issueReceivable(pool, {
      ...manualObligation(f),
      customerId: c2.entityId,
    }),
    p = await recordManualPayment(pool, paymentInput(f)),
    w = financeMember(f.organizationId);
  const i = {
    ...identity(f),
    paymentId: p.paymentId,
    currency: "BRL",
    allocations: [{ receivableId: d.entityId, amountMinor: "10000" }],
  };
  await expect(allocatePayment(pool, i)).rejects.toThrow(
    "THIRD_PARTY_EVIDENCE_REQUIRED",
  );
  await expect(
    allocatePayment(pool, { ...i, verifiedUserId: w.userId }),
  ).rejects.toThrow("FORBIDDEN");
  const r = await allocatePayment(pool, {
    ...i,
    allocations: [
      {
        receivableId: d.entityId,
        amountMinor: "10000",
        thirdPartyReason: "Responsável autorizado pagou",
        thirdPartyEvidence: "RECIBO-50",
      },
    ],
  });
  expect(await tuple(f, p.paymentId)).toEqual(["10000", "0", "10000", "0"]);
  expect(await outstanding(f, d.entityId)).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE target_id='${r.allocationIds[0]}' AND source='THIRD_PARTY_ALLOCATION_APPROVED'`,
    ),
  ).toBe("1");
});
