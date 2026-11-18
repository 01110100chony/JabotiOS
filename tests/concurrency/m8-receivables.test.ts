import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  financeFixture,
  financeIdentity as identity,
  manualObligation,
} from "../support/finance";
import { runTestSql } from "../support/postgres";
import { issueReceivable } from "../../src/server/finance/receivables";
import {
  receivableBalance,
  customerOutstanding,
  overdueReceivables,
} from "../../src/server/finance/receivable-queries";
import { createJob } from "../../src/server/execution/field-commands";
import { createProductionOrder } from "../../src/server/execution/textile-commands";
import { textileDraft } from "../support/textile";
const pool = runtimePool("user", 8);
let f: Awaited<ReturnType<typeof financeFixture>>;
beforeAll(async () => {
  f = await financeFixture(pool);
});
afterAll(async () => {
  await pool.end();
});
test("manual obligation seals exact principal, snapshots and civil due date; replay is atomic", async () => {
  const i = manualObligation(f),
    r = await Promise.all([issueReceivable(pool, i), issueReceivable(pool, i)]);
  expect(r[0].entityId).toBe(r[1].entityId);
  expect(r.map((x) => x.replayed).sort()).toEqual([false, true]);
  const b = await receivableBalance(pool, {
    ...identity(f),
    receivableId: r[0].entityId,
  });
  expect(b).toMatchObject({
    principal_minor: "10000",
    outstanding_minor: "10000",
    allocated_minor: "0",
    status: "OPEN",
    overdue: true,
    origin_kind: "MANUAL",
    customer_name_snapshot: "Cliente Têxtil",
    due_date: "2026-09-01",
  });
  expect(
    await customerOutstanding(pool, {
      ...identity(f),
      customerId: f.customerId,
    }),
  ).toEqual({ outstanding_minor: "10000", overdue_minor: "10000" });
  expect(
    (await overdueReceivables(pool, identity(f))).map((x) => x.id),
  ).toContain(r[0].entityId);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}'`,
    ),
  ).toBe("1");
  await expect(
    issueReceivable(pool, { ...i, principalMinor: "10001" }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
});
test("different operation keys dedupe commercial origin; mismatch cannot overwrite sealed due date/principal", async () => {
  const i = manualObligation(f),
    r = await issueReceivable(pool, i);
  expect((await issueReceivable(pool, { ...i, ...identity(f) })).entityId).toBe(
    r.entityId,
  );
  for (const patch of [
    { principalMinor: "9999" },
    { dueDate: "2026-11-01" },
    { description: "Changed" },
  ])
    await expect(
      issueReceivable(pool, { ...i, ...identity(f), ...patch }),
    ).rejects.toThrow("COMMERCIAL_ORIGIN_CONFLICT");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.receivables WHERE origin_key='${i.source.kind === "MANUAL" ? i.source.key : ""}'`,
    ),
  ).toBe("1");
});
test("Field and Textile without accepted quote retain their own canonical source", async () => {
  const job = await createJob(pool, {
    ...identity(f),
    customerId: f.customerId,
    title: "Avulso",
    addressSnapshot: "Rua 1",
  });
  const order = await createProductionOrder(pool, textileDraft(f));
  for (const source of [
    { kind: "JOB" as const, id: job.jobId },
    { kind: "PRODUCTION_ORDER" as const, id: order.orderId },
  ]) {
    const r = await issueReceivable(pool, { ...manualObligation(f), source });
    expect(
      await receivableBalance(pool, {
        ...identity(f),
        receivableId: r.entityId,
      }),
    ).toMatchObject({ origin_kind: source.kind, origin_key: source.id });
  }
});
test("invalid money/date/identity and absent installment agreement leave no partial facts", async () => {
  for (const patch of [
    { principalMinor: "1.2" },
    { principalMinor: "1e4" },
    { principalMinor: "0" },
    { principalMinor: "9000000000000001" },
    { dueDate: "2026-02-30" },
    { installmentNo: 2 },
    { source: { kind: "JOB" as const, id: randomUUID() } },
  ]) {
    const i = { ...manualObligation(f), ...patch };
    await expect(issueReceivable(pool, i)).rejects.toThrow();
    expect(
      runTestSql(
        `SELECT(SELECT count(*) FROM app.receivables WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')`,
      ),
    ).toBe("0");
  }
  const i = {
    ...manualObligation(f),
    installmentNo: 2,
    installmentAgreementReason: "Parcela 2 acordada expressamente",
  };
  expect((await issueReceivable(pool, i)).entityId).toBeTruthy();
});

test("receipt failure rolls back issued fact and audit in the real transaction", async () => {
  const i = manualObligation(f);
  runTestSql(
    `ALTER TABLE app.command_receipts ADD CONSTRAINT m8_receipt_failure_probe CHECK(client_operation_id<>'${i.clientOperationId}'::uuid) NOT VALID`,
  );
  try {
    await expect(issueReceivable(pool, i)).rejects.toThrow(
      "m8_receipt_failure_probe",
    );
  } finally {
    runTestSql(
      "ALTER TABLE app.command_receipts DROP CONSTRAINT m8_receipt_failure_probe",
    );
  }
  expect(
    runTestSql(
      `SELECT(SELECT count(*) FROM app.receivables WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')`,
    ),
  ).toBe("0");
});
