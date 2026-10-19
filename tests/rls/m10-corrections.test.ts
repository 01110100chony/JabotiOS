import { afterAll, expect, test } from "vitest";
import {
  correctionPool,
  financeFixture,
  financeIdentity as identity,
  obligation,
  pay,
  proof,
} from "../support/corrections";
import { financeMember } from "../support/finance";
import { runtimePool } from "../support/outbox";
import { runTestSql } from "../support/postgres";
import { creditAdjustment } from "../../src/server/finance/adjustments";
import { releaseAllocation } from "../../src/server/finance/corrections";
import {
  correctionHistory,
  commercialAdjustmentHistory,
} from "../../src/server/finance/correction-queries";
import { withTransactionContext } from "../../src/server/db/transaction-context";
const pool = correctionPool(),
  single = runtimePool("user", 1),
  pub = runtimePool("public"),
  sys = runtimePool("system");
afterAll(() => Promise.all([pool.end(), single.end(), pub.end(), sys.end()]));
const tables = [
  "financial_corrections",
  "receivable_adjustments",
  "allocation_reversals",
];
test("all new facts deny A/B, absent/invalid context, worker, public/system; active manager allowed", async () => {
  const f = await financeFixture(pool),
    b = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [{ receivableId: d, amountMinor: "1000" }]),
    a = p.allocationIds[0];
  if (!a) throw Error("FIXTURE");
  await releaseAllocation(pool, {
    ...identity(f),
    ...proof,
    kind: "RELEASE_ALLOCATION",
    paymentId: p.paymentId,
    amountMinor: "500",
    withdrawals: [{ allocationId: a, amountMinor: "500" }],
  });
  await creditAdjustment(pool, {
    ...identity(f),
    ...proof,
    receivableId: d,
    amountMinor: "1000",
  });
  expect(
    await correctionHistory(single, { ...identity(b), paymentId: p.paymentId }),
  ).toEqual([]);
  expect(
    await commercialAdjustmentHistory(single, {
      ...identity(b),
      receivableId: d,
    }),
  ).toEqual([]);
  for (const t of tables) {
    expect((await single.query(`SELECT id FROM app.${t}`)).rows).toEqual([]);
    await expect(pub.query(`SELECT id FROM app.${t}`)).rejects.toThrow(
      "permission denied",
    );
    // M12 grants SYSTEM read access, scoped by a live inbox claim through RLS.
    expect((await sys.query(`SELECT id FROM app.${t}`)).rows).toEqual([]);
  }
  for (const invalid of ["", "invalid"]) {
    const c = await single.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.mode','USER',true),set_config('app.organization_id',$1,true)",
        [invalid],
      );
      for (const t of tables)
        expect((await c.query(`SELECT id FROM app.${t}`)).rows).toEqual([]);
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
  }
  const w = financeMember(f.organizationId),
    m = financeMember(f.organizationId, "MANAGER");
  await expect(
    correctionHistory(pool, {
      organizationId: f.organizationId,
      verifiedUserId: w.userId,
      paymentId: p.paymentId,
    }),
  ).rejects.toThrow("FORBIDDEN");
  expect(
    await correctionHistory(pool, {
      organizationId: f.organizationId,
      verifiedUserId: m.userId,
      paymentId: p.paymentId,
    }),
  ).toHaveLength(1);
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${m.membershipId}'`,
  );
  await expect(
    correctionHistory(pool, {
      organizationId: f.organizationId,
      verifiedUserId: m.userId,
      paymentId: p.paymentId,
    }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    creditAdjustment(pool, {
      ...identity(b),
      ...proof,
      receivableId: d,
      amountMinor: "1",
    }),
  ).rejects.toThrow("FINANCIAL_LOCK_DENIED");
});
test("locking gives no financial mutation privilege; rollback/savepoint/pool reuse fail closed", async () => {
  const f = await financeFixture(pool),
    d = await obligation(pool, f),
    r = await creditAdjustment(pool, {
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "1000",
    });
  await expect(single.query("SET ROLE app_row_locker")).rejects.toThrow();
  await expect(
    withTransactionContext(
      single,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "ReverseAdjustment",
      },
      async (c) => {
        await c.query("SELECT app_private.lock_organization()");
        await c.query(
          "SELECT app_private.lock_financial_rows('ADJUSTMENT',$1::uuid[])",
          [[r.entityId]],
        );
        for (const t of tables) {
          await c.query("SAVEPOINT denied");
          await expect(
            c.query(`UPDATE app.${t} SET amount_minor=1`),
          ).rejects.toThrow();
          await c.query("ROLLBACK TO SAVEPOINT denied");
          await c.query("SAVEPOINT denied");
          await expect(c.query(`DELETE FROM app.${t}`)).rejects.toThrow();
          await c.query("ROLLBACK TO SAVEPOINT denied");
        }
        throw Error("ROLLBACK_PROBE");
      },
    ),
  ).rejects.toThrow("ROLLBACK_PROBE");
  for (const t of tables)
    expect((await single.query(`SELECT id FROM app.${t}`)).rows).toEqual([]);
});
