import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  financeFixture,
  financeIdentity as identity,
  manualObligation,
} from "../support/finance";
import {
  recordManualPayment,
  allocatePayment,
  assertAllocationChronology,
} from "../../src/server/finance/payments";
import { issueReceivable } from "../../src/server/finance/receivables";
import { paymentBalance } from "../../src/server/finance/payment-queries";
import {
  reservePaymentUpload,
  paymentObjectMetadata,
} from "../../src/server/finance/payment-files";
import { financeQuery } from "../../src/server/finance/receivable-queries";
import { runTestSql } from "../support/postgres";
const pool = runtimePool("user", 8);
afterAll(async () => {
  await pool.end();
});
const pay = (f: {
  organizationId: string;
  userId: string;
  customerId: string;
}) => ({
  ...identity(f),
  customerId: f.customerId,
  grossMinor: "10000",
  currency: "BRL",
  confirmedAt: new Date().toISOString(),
  method: "CASH" as const,
  payerName: "Cliente",
});
test("same-operation concurrent manual composite returns the same payment and all allocation IDs", async () => {
  const f = await financeFixture(pool),
    d = await issueReceivable(pool, manualObligation(f)),
    i = {
      ...pay(f),
      allocations: [{ receivableId: d.entityId, amountMinor: "10000" }],
    },
    r = await Promise.all([
      recordManualPayment(pool, i),
      recordManualPayment(pool, i),
    ]);
  expect(r[0].paymentId).toBe(r[1].paymentId);
  expect(r[0].allocationIds).toEqual(r[1].allocationIds);
  expect(r.map((x) => x.replayed).sort()).toEqual([false, true]);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payments WHERE organization_id='${f.organizationId}'`,
    ),
  ).toBe("1");
});
test("invalid later allocation in a composite rolls back earlier allocation, payment, audit and receipt", async () => {
  const f = await financeFixture(pool),
    d = await issueReceivable(pool, manualObligation(f)),
    i = {
      ...pay(f),
      allocations: [
        { receivableId: d.entityId, amountMinor: "3000" },
        { receivableId: d.entityId, amountMinor: "8000" },
      ],
    };
  await expect(recordManualPayment(pool, i)).rejects.toThrow(
    "INSUFFICIENT_UNALLOCATED",
  );
  expect(
    runTestSql(
      `SELECT(SELECT count(*) FROM app.payments WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.payment_allocations WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')`,
    ),
  ).toBe("0");
});
test("repeated allocations to the same obligation remain append-only N:N facts", async () => {
  const f = await financeFixture(pool),
    d = await issueReceivable(pool, manualObligation(f)),
    p = await recordManualPayment(pool, pay(f));
  for (const amount of ["3000", "3000", "4000"])
    await allocatePayment(pool, {
      ...identity(f),
      paymentId: p.paymentId,
      currency: "BRL",
      allocations: [{ receivableId: d.entityId, amountMinor: amount }],
    });
  expect(
    (await paymentBalance(pool, { ...identity(f), paymentId: p.paymentId }))
      .unallocated_minor,
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_allocations WHERE payment_id='${p.paymentId}'`,
    ),
  ).toBe("3");
});
test("PostgreSQL microsecond chronology permits123789 after123456 and rejects123000 or123455", async () => {
  const f = await financeFixture(pool),
    origin = "2026-10-18T12:00:00.123456Z";
  await financeQuery(pool, identity(f), "PaymentBalance", async (c) => {
    await assertAllocationChronology(
      c,
      "2026-10-18T12:00:00.123789Z",
      origin,
      origin,
    );
    for (const effect of [
      "2026-10-18T12:00:00.123000Z",
      "2026-10-18T12:00:00.123455Z",
    ])
      await expect(
        assertAllocationChronology(c, effect, origin, origin),
      ).rejects.toThrow("INVALID_FINANCIAL_CHRONOLOGY");
    expect(
      (
        await c.query<{ v: string }>(
          "SELECT to_char($1::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.US') AS v",
          ["2026-10-18T12:00:00.123789Z"],
        )
      ).rows[0]?.v,
    ).toBe("2026-10-18 12:00:00.123789");
  });
});
test("concurrent receipt reservations share organization quota and keep one typed attachment", async () => {
  const f = await financeFixture(pool),
    p = await recordManualPayment(pool, pay(f));
  runTestSql(
    `UPDATE app.organizations SET object_quota_bytes=500,version=version+1 WHERE id='${f.organizationId}'`,
  );
  const input = () => ({
      ...identity(f),
      paymentId: p.paymentId,
      declaredMime: "image/png" as const,
      reservedBytes: "300",
    }),
    r = await Promise.allSettled([
      reservePaymentUpload(pool, input()),
      reservePaymentUpload(pool, input()),
    ]);
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const win = r.find((x) => x.status === "fulfilled");
  if (win?.status !== "fulfilled") throw Error("FIXTURE");
  expect(
    (
      await paymentObjectMetadata(pool, {
        ...identity(f),
        objectId: win.value.entityId,
      })
    ).status,
  ).toBe("PENDING");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payment_attachments WHERE payment_id='${p.paymentId}'`,
    ),
  ).toBe("1");
});
