import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  financeFixture,
  financeIdentity as identity,
  financeMember,
  manualObligation,
} from "../support/finance";
import { runTestSql } from "../support/postgres";
import { issueReceivable } from "../../src/server/finance/receivables";
import { receivableBalance } from "../../src/server/finance/receivable-queries";
import { withTransactionContext } from "../../src/server/db/transaction-context";
const pool = runtimePool("user", 1),
  pub = runtimePool("public"),
  sys = runtimePool("system");
let f: Awaited<ReturnType<typeof financeFixture>>,
  b: Awaited<ReturnType<typeof financeFixture>>,
  id: string;
beforeAll(async () => {
  f = await financeFixture(pool);
  b = await financeFixture(pool);
  id = (await issueReceivable(pool, manualObligation(f))).entityId;
});
afterAll(async () => {
  await Promise.all([pool.end(), pub.end(), sys.end()]);
});
test("FIN denies A/B, absent/empty/invalid context and pool reuse", async () => {
  expect(
    await receivableBalance(pool, { ...identity(b), receivableId: id }),
  ).toBeNull();
  const c = await pool.connect();
  try {
    for (const org of ["", "invalid"]) {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.organization_id',$1,true),set_config('app.mode','USER',true)",
        [org],
      );
      expect(
        (await c.query("SELECT id FROM app.receivables")).rows,
      ).toHaveLength(0);
      await c.query("ROLLBACK");
    }
    expect(
      (await c.query("SELECT * FROM app_read.receivable_balances")).rows,
    ).toHaveLength(0);
  } finally {
    c.release();
  }
  expect(
    (await receivableBalance(pool, { ...identity(f), receivableId: id }))?.id,
  ).toBe(id);
  expect(
    (await pool.query("SELECT id FROM app.receivables")).rows,
  ).toHaveLength(0);
});
test("MANAGER can issue; WORKER/public/system denied; suspended membership fails closed", async () => {
  const m = financeMember(f.organizationId, "MANAGER"),
    w = financeMember(f.organizationId);
  const r = await issueReceivable(pool, {
    ...manualObligation(f),
    verifiedUserId: m.userId,
  });
  expect(r.entityId).toBeTruthy();
  await expect(
    issueReceivable(pool, { ...manualObligation(f), verifiedUserId: w.userId }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(pub.query("SELECT id FROM app.receivables")).rejects.toThrow(
    "permission denied",
  );
  expect((await sys.query("SELECT id FROM app.receivables")).rows).toEqual([]);
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${m.membershipId}'`,
  );
  await expect(
    receivableBalance(pool, {
      organizationId: f.organizationId,
      verifiedUserId: m.userId,
      receivableId: id,
    }),
  ).rejects.toThrow("FORBIDDEN");
});
test("FORCE RLS, no mutation privilege or helper-role assumption; lock helper is scoped and closed", async () => {
  expect(
    runTestSql(
      "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='app.receivables'::regclass",
    ),
  ).toBe("t");
  await expect(pool.query("SET ROLE app_row_locker")).rejects.toThrow();
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: f.userId,
      commandName: "IssueReceivable",
    },
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      expect(
        (
          await c.query(
            "SELECT * FROM app_private.lock_financial_rows('RECEIVABLE',$1::uuid[])",
            [[id]],
          )
        ).rows,
      ).toHaveLength(1);
      for (const sql of [
        "UPDATE app.receivables SET principal_minor=1",
        "DELETE FROM app.receivables",
        "SELECT * FROM app_private.lock_financial_rows('UNSUPPORTED',ARRAY[]::uuid[])",
      ]) {
        await c.query("SAVEPOINT denied");
        await expect(c.query(sql)).rejects.toThrow();
        await c.query("ROLLBACK TO SAVEPOINT denied");
      }
      // ACCOUNT is an active M12 lock kind; this tenant has no provider account.
      expect(
        (
          await c.query(
            "SELECT * FROM app_private.lock_financial_rows('ACCOUNT',ARRAY[]::uuid[])",
          )
        ).rows,
      ).toEqual([]);
    },
  );
  expect(() =>
    runTestSql(
      `UPDATE app.receivables SET due_date='2026-12-01' WHERE id='${id}'`,
    ),
  ).toThrow("append-only");
});
test("wrong tenant customer/source FKs and origin discriminators fail in PostgreSQL", () => {
  const insert = (patch: string) =>
    `INSERT INTO app.receivables SELECT gen_random_uuid(),organization_id,created_at,provenance_source,correlation_id,client_operation_id,${patch} FROM app.receivables WHERE id='${id}'`;
  const tail =
    "'TEST-'||gen_random_uuid(),'BRL',10000,now(),'2026-10-01','Test','Snapshot',NULL,'MANUAL',gen_random_uuid()::text,1,NULL,NULL,NULL";
  expect(() => runTestSql(insert(`'${b.customerId}'::uuid,${tail}`))).toThrow(
    "foreign key",
  );
  expect(() =>
    runTestSql(
      insert(
        `customer_id,'TEST-'||gen_random_uuid(),'BRL',10000,now(),'2026-10-01','Test','Snapshot',NULL,'JOB',gen_random_uuid()::text,1,NULL,NULL,NULL`,
      ),
    ),
  ).toThrow("check constraint");
  for (const amount of ["0", "9000000000000001"])
    expect(() =>
      runTestSql(
        insert(
          `customer_id,'TEST-'||gen_random_uuid(),'BRL',${amount},now(),'2026-10-01','Test','Snapshot',NULL,'MANUAL',gen_random_uuid()::text,1,NULL,NULL,NULL`,
        ),
      ),
    ).toThrow("check constraint");
});
test("savepoint/rollback preserve fail-closed context without partial facts", async () => {
  await expect(
    withTransactionContext(
      pool,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "ReceivableBalance",
      },
      async (c) => {
        await c.query("SAVEPOINT scope");
        await c.query("SELECT set_config('app.organization_id',$1,true)", [
          b.organizationId,
        ]);
        expect(
          (await c.query("SELECT id FROM app.receivables")).rows,
        ).toHaveLength(0);
        await c.query("ROLLBACK TO SAVEPOINT scope");
        expect(
          (await c.query("SELECT id FROM app.receivables WHERE id=$1", [id]))
            .rowCount,
        ).toBe(1);
        throw Error("ROLLBACK_PROBE");
      },
    ),
  ).rejects.toThrow("ROLLBACK_PROBE");
  expect(
    (await pool.query("SELECT * FROM app_read.receivable_balances")).rows,
  ).toHaveLength(0);
});
