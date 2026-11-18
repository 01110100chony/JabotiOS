import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  textileFixture,
  textileDraft,
  textileIdentity as identity,
  textileMember,
} from "../support/textile";
import { runTestSql } from "../support/postgres";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import {
  createProductionOrder,
  assignOperation,
} from "../../src/server/execution/textile-commands";
import {
  orderProgress,
  assignedOperations,
} from "../../src/server/execution/textile-queries";
const pool = runtimePool("user", 1),
  publicPool = runtimePool("public"),
  systemPool = runtimePool("system");
let f: Awaited<ReturnType<typeof textileFixture>>,
  b: Awaited<ReturnType<typeof textileFixture>>,
  orderId: string;
beforeAll(async () => {
  f = await textileFixture(pool);
  b = await textileFixture(pool);
  orderId = (await createProductionOrder(pool, textileDraft(f))).orderId;
});
afterAll(async () => {
  await Promise.all([pool.end(), publicPool.end(), systemPool.end()]);
});
test("A/B tenant, missing/empty/invalid context and reused pool fail closed", async () => {
  expect(await orderProgress(pool, { ...identity(b), orderId })).toBeNull();
  const c = await pool.connect();
  try {
    expect(
      (await c.query("SELECT id FROM app.production_orders")).rows,
    ).toHaveLength(0);
    for (const value of ["", "invalid"]) {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.organization_id',$1,true),set_config('app.mode','USER',true)",
        [value],
      );
      expect(
        (await c.query("SELECT id FROM app.production_orders")).rows,
      ).toHaveLength(0);
      await c.query("ROLLBACK");
    }
  } finally {
    c.release();
  }
  expect((await orderProgress(pool, { ...identity(f), orderId }))?.id).toBe(
    orderId,
  );
  expect(
    (await pool.query("SELECT id FROM app.production_orders")).rows,
  ).toHaveLength(0);
});
test("worker assignment scope and suspension; lock-only order policy cannot write", async () => {
  const w = textileMember(f.organizationId),
    ops = await assignedOperations(pool, { ...identity(f), orderId }),
    op = ops[0];
  if (!op) throw Error("fixture");
  await assignOperation(pool, {
    ...identity(f),
    operationId: op.id,
    membershipId: w.membershipId,
    expectedVersion: "1",
  });
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: w.userId,
      commandName: "RecordGood",
    },
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      expect(
        (
          await c.query(
            "SELECT id FROM app.production_orders WHERE id=$1 FOR UPDATE",
            [orderId],
          )
        ).rowCount,
      ).toBe(1);
      await c.query("SAVEPOINT denial");
      await expect(
        c.query(
          "UPDATE app.production_orders SET title='spoof',version=version+1 WHERE id=$1",
          [orderId],
        ),
      ).rejects.toThrow();
      await c.query("ROLLBACK TO SAVEPOINT denial");
      expect(
        (await c.query("SELECT id FROM app.production_operations")).rows.map(
          (x) => x.id,
        ),
      ).toEqual([op.id]);
    },
  );
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${w.membershipId}'`,
  );
  expect(
    await assignedOperations(pool, {
      organizationId: f.organizationId,
      verifiedUserId: w.userId,
      orderId,
    }),
  ).toHaveLength(0);
});
test("runtime cannot assume helpers, public and system have no Textile grants", async () => {
  await expect(pool.query("SET ROLE app_authz_reader")).rejects.toThrow();
  await expect(
    publicPool.query("SELECT id FROM app.production_orders"),
  ).rejects.toThrow("permission denied");
  await expect(
    systemPool.query("SELECT id FROM app.production_orders"),
  ).rejects.toThrow("permission denied");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' AND c.relname IN ('production_orders','production_items','production_operations','production_quantity_events','production_order_attachments','production_operation_attachments') AND c.relrowsecurity AND c.relforcerowsecurity",
    ),
  ).toBe("6");
});
test("savepoint and rollback do not leak tenant context into pool reuse", async () => {
  await expect(
    withTransactionContext(
      pool,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "OrderProgress",
      },
      async (c) => {
        await c.query("SAVEPOINT probe");
        expect(
          (
            await c.query("SELECT id FROM app.production_orders WHERE id=$1", [
              orderId,
            ])
          ).rowCount,
        ).toBe(1);
        await c.query("ROLLBACK TO SAVEPOINT probe");
        throw Error("forced rollback");
      },
    ),
  ).rejects.toThrow("forced rollback");
  expect(
    (await pool.query("SELECT id FROM app.production_orders")).rowCount,
  ).toBe(0);
  expect(await orderProgress(pool, { ...identity(b), orderId })).toBeNull();
});
test("security_invoker item balances are management-only; worker helper never returns another operation", async () => {
  const w = textileMember(f.organizationId);
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: f.userId,
      commandName: "ItemBalances",
    },
    async (c) => {
      expect(
        (
          await c.query(
            "SELECT item_id FROM app_read.production_item_balances WHERE order_id=$1",
            [orderId],
          )
        ).rowCount,
      ).toBe(1);
    },
  );
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: b.organizationId,
      userId: b.userId,
      commandName: "ItemBalances",
    },
    async (c) => {
      expect(
        (
          await c.query(
            "SELECT item_id FROM app_read.production_item_balances WHERE order_id=$1",
            [orderId],
          )
        ).rowCount,
      ).toBe(0);
    },
  );
  const op = (await assignedOperations(pool, { ...identity(f), orderId }))[1];
  if (!op) throw Error("fixture");
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: w.userId,
      commandName: "OperationBalance",
    },
    async (c) => {
      expect(
        (await c.query("SELECT * FROM app_read.production_item_balances"))
          .rowCount,
      ).toBe(0);
      expect(
        (
          await c.query(
            "SELECT * FROM app_private.textile_operation_balances($1)",
            [op.id],
          )
        ).rowCount,
      ).toBe(0);
    },
  );
  expect(
    (await pool.query("SELECT * FROM app_read.production_item_balances"))
      .rowCount,
  ).toBe(0);
  expect(
    runTestSql(
      "SELECT reloptions::text FROM pg_class WHERE oid='app_read.production_item_balances'::regclass",
    ),
  ).toContain("security_invoker=true");
});
