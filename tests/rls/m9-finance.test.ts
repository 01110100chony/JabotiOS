import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  financeFixture,
  financeIdentity as identity,
  financeMember,
  manualObligation,
} from "../support/finance";
import { recordManualPayment } from "../../src/server/finance/payments";
import {
  paymentBalance,
  canonicalPayments,
} from "../../src/server/finance/payment-queries";
import { issueReceivable } from "../../src/server/finance/receivables";
import {
  reservePaymentUpload,
  paymentObjectMetadata,
} from "../../src/server/finance/payment-files";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { runTestSql } from "../support/postgres";
const pool = runtimePool("user", 1),
  pub = runtimePool("public"),
  sys = runtimePool("system");
afterAll(async () => {
  await Promise.all([pool.end(), pub.end(), sys.end()]);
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
test("new financial facts/views deny A/B, worker/public/system and invalid/absent context; management works", async () => {
  const f = await financeFixture(pool),
    b = await financeFixture(pool),
    d = await issueReceivable(pool, manualObligation(f)),
    p = await recordManualPayment(pool, {
      ...pay(f),
      allocations: [{ receivableId: d.entityId, amountMinor: "1000" }],
    }),
    w = financeMember(f.organizationId),
    m = financeMember(f.organizationId, "MANAGER");
  expect(await canonicalPayments(pool, identity(b))).toHaveLength(0);
  await expect(
    paymentBalance(pool, { ...identity(b), paymentId: p.paymentId }),
  ).rejects.toThrow("FINANCIAL_TARGET_NOT_FOUND");
  await expect(
    canonicalPayments(pool, {
      organizationId: f.organizationId,
      verifiedUserId: w.userId,
    }),
  ).rejects.toThrow("FORBIDDEN");
  expect(
    (
      await canonicalPayments(pool, {
        organizationId: f.organizationId,
        verifiedUserId: m.userId,
      })
    )[0]?.payment_id,
  ).toBe(p.paymentId);
  for (const table of [
    "payments",
    "payment_allocations",
    "payment_attachments",
  ]) {
    await expect(pub.query(`SELECT id FROM app.${table}`)).rejects.toThrow(
      "permission denied",
    );
    if (table === "payment_attachments")
      await expect(sys.query(`SELECT id FROM app.${table}`)).rejects.toThrow(
        "permission denied",
      );
    else
      expect((await sys.query(`SELECT id FROM app.${table}`)).rows).toEqual([]);
  }
  for (const relation of [
    "app.payments",
    "app.payment_allocations",
    "app.payment_attachments",
    "app_read.payment_balances",
    "app_read.canonical_payment_facts",
  ])
    expect((await pool.query(`SELECT * FROM ${relation}`)).rows).toHaveLength(
      0,
    );
  for (const org of ["", "invalid"]) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.organization_id',$1,true),set_config('app.mode','USER',true)",
        [org],
      );
      expect((await c.query("SELECT * FROM app.payments")).rows).toHaveLength(
        0,
      );
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
  }
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${m.membershipId}'`,
  );
  await expect(
    canonicalPayments(pool, {
      organizationId: f.organizationId,
      verifiedUserId: m.userId,
    }),
  ).rejects.toThrow("FORBIDDEN");
});
test("payment receipts require MANAGEMENT/explicit payment link and never expand assigned worker access", async () => {
  const f = await financeFixture(pool),
    b = await financeFixture(pool),
    p = await recordManualPayment(pool, pay(f)),
    o = await reservePaymentUpload(pool, {
      ...identity(f),
      paymentId: p.paymentId,
      declaredMime: "image/png",
      reservedBytes: "200",
    }),
    w = financeMember(f.organizationId);
  expect(
    (
      await paymentObjectMetadata(pool, {
        ...identity(f),
        objectId: o.entityId,
      })
    ).payment_id,
  ).toBe(p.paymentId);
  await expect(
    paymentObjectMetadata(pool, { ...identity(b), objectId: o.entityId }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
  await expect(
    paymentObjectMetadata(pool, {
      organizationId: f.organizationId,
      verifiedUserId: w.userId,
      objectId: o.entityId,
    }),
  ).rejects.toThrow("FORBIDDEN");
  expect(
    runTestSql(
      `SELECT visibility||'|'||intended_use FROM app.stored_objects WHERE id='${o.entityId}'`,
    ),
  ).toBe("MANAGEMENT|PAYMENT_RECEIPT");
});
test("runtime facts are not writable through lock privilege; savepoint/rollback clears financial context", async () => {
  const f = await financeFixture(pool),
    p = await recordManualPayment(pool, pay(f));
  await expect(pool.query("SET ROLE app_row_locker")).rejects.toThrow();
  await expect(
    withTransactionContext(
      pool,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "AllocatePayment",
      },
      async (c) => {
        await c.query("SELECT app_private.lock_organization()");
        await c.query(
          "SELECT app_private.lock_financial_rows('PAYMENT',$1::uuid[])",
          [[p.paymentId]],
        );
        for (const sql of [
          "UPDATE app.payments SET gross_minor=1",
          "DELETE FROM app.payments",
          "UPDATE app.payment_allocations SET amount_minor=1",
        ]) {
          await c.query("SAVEPOINT denied");
          await expect(c.query(sql)).rejects.toThrow();
          await c.query("ROLLBACK TO SAVEPOINT denied");
        }
        throw Error("ROLLBACK_PROBE");
      },
    ),
  ).rejects.toThrow("ROLLBACK_PROBE");
  expect(
    (await pool.query("SELECT * FROM app_read.payment_balances")).rows,
  ).toHaveLength(0);
});
