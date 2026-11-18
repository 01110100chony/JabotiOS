import { afterAll, expect, test } from "vitest";
import {
  correctionPool,
  financeFixture,
  financeIdentity as identity,
  pay,
  proof,
} from "../support/corrections";
import { financeMember } from "../support/finance";
import { runtimePool } from "../support/outbox";
import {
  recordEffectiveReversal,
  restorePayment,
} from "../../src/server/finance/payment-effects";
import {
  effectiveReversals,
  restorations,
} from "../../src/server/finance/payment-effect-queries";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { runTestSql } from "../support/postgres";
const pool = correctionPool(),
  single = runtimePool("user", 1),
  pub = runtimePool("public"),
  sys = runtimePool("system");
afterAll(() => Promise.all([pool.end(), single.end(), pub.end(), sys.end()]));
test("new effective facts enforce tenant/membership/role/mode and invalid context under actual runtime roles", async () => {
  const f = await financeFixture(pool),
    b = await financeFixture(pool),
    p = await pay(pool, f),
    m = financeMember(f.organizationId, "MANAGER"),
    w = financeMember(f.organizationId),
    i = {
      ...identity(f),
      verifiedUserId: m.userId,
      ...proof,
      paymentId: p.paymentId,
      amountMinor: "1000",
      kind: "REFUND" as const,
      withdrawals: [],
    },
    r = await recordEffectiveReversal(pool, i);
  await restorePayment(pool, {
    ...identity(f),
    verifiedUserId: m.userId,
    ...proof,
    paymentId: p.paymentId,
    amountMinor: "500",
    reversalId: r.entityId,
  });
  expect(
    await effectiveReversals(single, {
      ...identity(b),
      paymentId: p.paymentId,
    }),
  ).toEqual([]);
  expect(
    await restorations(single, { ...identity(b), paymentId: p.paymentId }),
  ).toEqual([]);
  await expect(
    effectiveReversals(pool, {
      organizationId: f.organizationId,
      verifiedUserId: w.userId,
      paymentId: p.paymentId,
    }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    recordEffectiveReversal(pool, { ...i, verifiedUserId: w.userId }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    restorePayment(pool, {
      ...identity(f),
      ...proof,
      verifiedUserId: w.userId,
      paymentId: p.paymentId,
      reversalId: r.entityId,
      amountMinor: "1",
    }),
  ).rejects.toThrow("FORBIDDEN");
  await withTransactionContext(
    single,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: w.userId,
      commandName: "EffectiveReversals",
    },
    async (c) => {
      for (const table of ["payment_reversals", "payment_restorations"])
        expect((await c.query(`SELECT id FROM app.${table}`)).rows).toEqual([]);
    },
  );
  await expect(
    recordEffectiveReversal(pool, { ...i, ...identity(b) }),
  ).rejects.toThrow("FINANCIAL_LOCK_DENIED");
  for (const t of ["payment_reversals", "payment_restorations"]) {
    expect((await single.query(`SELECT id FROM app.${t}`)).rows).toEqual([]);
    await expect(pub.query(`SELECT id FROM app.${t}`)).rejects.toThrow(
      "permission denied",
    );
    // M12 SYSTEM effects require a live inbox claim; absent context exposes none.
    expect((await sys.query(`SELECT id FROM app.${t}`)).rows).toEqual([]);
  }
  for (const org of ["", "invalid"]) {
    const c = await single.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.mode','USER',true),set_config('app.organization_id',$1,true)",
        [org],
      );
      for (const table of ["payment_reversals", "payment_restorations"])
        expect((await c.query(`SELECT id FROM app.${table}`)).rows).toEqual([]);
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
  }
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${m.membershipId}'`,
  );
  await expect(
    recordEffectiveReversal(pool, {
      ...i,
      ...identity(f),
      verifiedUserId: m.userId,
    }),
  ).rejects.toThrow("FORBIDDEN");
});
test("narrow origin locking permits no runtime update/delete and transaction rollback clears context", async () => {
  const f = await financeFixture(pool),
    p = await pay(pool, f),
    r = await recordEffectiveReversal(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      amountMinor: "1000",
      kind: "REFUND",
      withdrawals: [],
    });
  await expect(single.query("SET ROLE app_row_locker")).rejects.toThrow();
  await expect(
    withTransactionContext(
      single,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "RestorePayment",
      },
      async (c) => {
        await c.query("SELECT app_private.lock_organization()");
        await c.query(
          "SELECT app_private.lock_financial_rows('PAYMENT',$1::uuid[])",
          [[p.paymentId]],
        );
        await c.query(
          "SELECT app_private.lock_financial_rows('REVERSAL',$1::uuid[])",
          [[r.entityId]],
        );
        for (const t of ["payment_reversals", "payment_restorations"])
          for (const sql of [
            `UPDATE app.${t} SET amount_minor=1`,
            `DELETE FROM app.${t}`,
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
    (await single.query("SELECT * FROM app.payment_reversals")).rows,
  ).toEqual([]);
});
