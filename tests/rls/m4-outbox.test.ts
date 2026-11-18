import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import {
  claimOutbox,
  readClaimedOutbox,
  replayOutbox,
  finalizeOutbox,
} from "../../src/server/platform/outbox";
import { runtimePool, outboxFixture, seedEffect } from "../support/outbox";
import { runTestSql } from "../support/postgres";
const user = runtimePool("user", 1),
  system = runtimePool("system", 1),
  pub = runtimePool("public", 1);
let a: Awaited<ReturnType<typeof outboxFixture>>,
  b: typeof a,
  id: string,
  other: string;
beforeAll(async () => {
  a = await outboxFixture(user);
  b = await outboxFixture(user);
  id = await seedEffect(user, a);
  other = await seedEffect(user, b);
});
afterAll(async () => {
  await Promise.all([user.end(), system.end(), pub.end()]);
});
function context(
  org = a.organizationId,
  userId = a.userId,
  commandName = "ReadyOutbox",
) {
  return { mode: "USER", organizationId: org, userId, commandName } as const;
}
test("tenant A/B, altered identity, suspension, WORKER and PUBLIC fail closed", async () => {
  expect(
    await withTransactionContext(user, context(), async (c) =>
      (await c.query("SELECT id FROM app.outbox_messages")).rows.map(
        (r) => r.id,
      ),
    ),
  ).toEqual([id]);
  expect(
    await withTransactionContext(
      user,
      context(b.organizationId),
      async (c) =>
        (await c.query("SELECT id FROM app.outbox_messages")).rowCount,
    ),
  ).toBe(0);
  const worker = randomUUID(),
    manager = randomUUID();
  runTestSql(`INSERT INTO auth.users(id,email) VALUES('${worker}','${worker}@example.test'),('${manager}','${manager}@example.test');
 INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at) VALUES
 ('${randomUUID()}','${a.organizationId}','SYSTEM','${randomUUID()}','${randomUUID()}','${worker}','WORKER','ACTIVE','Worker',now()),
 ('${randomUUID()}','${a.organizationId}','SYSTEM','${randomUUID()}','${randomUUID()}','${manager}','MANAGER','ACTIVE','Manager',now());`);
  expect(
    await withTransactionContext(
      user,
      context(a.organizationId, worker),
      async (c) =>
        (await c.query("SELECT id FROM app.outbox_messages")).rowCount,
    ),
  ).toBe(0);
  await expect(
    replayOutbox(user, {
      organizationId: a.organizationId,
      verifiedUserId: manager,
      id,
      expectedVersion: "1",
      reason: "retry",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    }),
  ).rejects.toThrow();
  await expect(pub.query("SELECT id FROM app.outbox_messages")).rejects.toThrow(
    "permission denied",
  );
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE organization_id='${a.organizationId}' AND user_id='${a.userId}'`,
  );
  expect(
    await withTransactionContext(
      user,
      context(),
      async (c) =>
        (await c.query("SELECT id FROM app.outbox_messages")).rowCount,
    ),
  ).toBe(0);
  runTestSql(
    `UPDATE app.memberships SET status='ACTIVE',suspended_at=NULL,version=version+1 WHERE organization_id='${a.organizationId}' AND user_id='${a.userId}'`,
  );
});
test("missing/empty/invalid context and pooled reuse/rollback/savepoint leave no access", async () => {
  for (const mode of ["", "INVALID", "USER"]) {
    const c = await user.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.mode',$1,true),set_config('app.organization_id','invalid',true)",
        [mode],
      );
      expect(
        (await c.query("SELECT id FROM app.outbox_messages")).rowCount,
      ).toBe(0);
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  }
  await withTransactionContext(user, context(), async (c) => {
    await c.query("SAVEPOINT tenant_scope");
    await c.query("SELECT set_config('app.organization_id',$1,true)", [
      b.organizationId,
    ]);
    expect((await c.query("SELECT id FROM app.outbox_messages")).rowCount).toBe(
      0,
    );
    await c.query("ROLLBACK TO SAVEPOINT tenant_scope");
    expect(
      (await c.query("SELECT id FROM app.outbox_messages WHERE id=$1", [id]))
        .rowCount,
    ).toBe(1);
  });
  expect(
    (await user.query("SELECT id FROM app.outbox_messages")).rowCount,
  ).toBe(0);
  expect(
    (await system.query("SELECT id FROM app.outbox_messages")).rowCount,
  ).toBe(0);
});
test("payload/identity/delete are immutable and tenant root FK is enforced", async () => {
  await expect(
    withTransactionContext(
      user,
      context(a.organizationId, a.userId, "ReplayOutbox"),
      (c) =>
        c.query(
          "UPDATE app.outbox_messages SET payload='{}',version=version+1 WHERE id=$1",
          [id],
        ),
    ),
  ).resolves.toMatchObject({ rowCount: 0 });
  await expect(
    withTransactionContext(user, context(), (c) =>
      c.query("DELETE FROM app.outbox_messages WHERE id=$1", [id]),
    ),
  ).rejects.toThrow("permission denied");
  expect(
    runTestSql(
      `SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='app.outbox_messages'::regclass`,
    ),
  ).toBe("t");
  expect(
    runTestSql(
      `SELECT rolcanlogin OR rolsuper OR rolbypassrls FROM pg_roles WHERE rolname='app_queue_claim'`,
    ),
  ).toBe("f");
  expect(
    runTestSql(`DO $test$ BEGIN
  BEGIN INSERT INTO app.outbox_messages(id,organization_id,provenance_source,correlation_id,client_operation_id,scope,message_type,payload_version,payload,idempotency_key)
   VALUES(gen_random_uuid(),gen_random_uuid(),'SYSTEM',gen_random_uuid(),gen_random_uuid(),'TENANT','TEST',1,'{}','test');
   RAISE EXCEPTION 'FK_NOT_ENFORCED'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 END $test$; SELECT 'FK_ENFORCED';`),
  ).toBe("FK_ENFORCED");
});
test("SYSTEM claim derives tenant, cannot read another row or impersonate USER or alter domain", async () => {
  const claims = await claimOutbox(system);
  const ca = claims.find((c) => c.id === id),
    cb = claims.find((c) => c.id === other);
  if (!ca || !cb) throw new Error("Missing fixture claims");
  expect(await readClaimedOutbox(system, ca)).toMatchObject({
    id,
    organization_id: a.organizationId,
  });
  await expect(
    readClaimedOutbox(system, { ...ca, organizationId: b.organizationId }),
  ).rejects.toThrow("STALE_OUTBOX_CLAIM");
  await expect(readClaimedOutbox(system, { ...ca, id: other })).rejects.toThrow(
    "STALE_OUTBOX_CLAIM",
  );
  await expect(
    withTransactionContext(system, context(), async () => null),
  ).rejects.toThrow("Database rejected");
  await withTransactionContext(
    system,
    {
      mode: "SYSTEM",
      systemOperation: "OUTBOX_DELIVER",
      organizationId: ca.organizationId,
      commandName: "FinalizeOutbox",
      claimId: ca.id,
      claimToken: ca.token,
      claimGeneration: ca.generation,
    },
    async (c) => {
      expect(
        (await c.query("SELECT id FROM app.outbox_messages")).rows.map(
          (r) => r.id,
        ),
      ).toEqual([id]);
      expect(
        (
          await c.query(
            "UPDATE app.organizations SET name='Forbidden',version=version+1 WHERE id=$1",
            [a.organizationId],
          )
        ).rowCount,
      ).toBe(0);
      await expect(
        c.query(
          "SELECT app_private.record_command_result($1,$2,$3,'organization',$4::uuid[],$5)",
          [
            randomUUID(),
            ca.token,
            Buffer.alloc(32),
            [a.organizationId],
            randomUUID(),
          ],
        ),
      ).rejects.toThrow("row-level security");
    },
  );
  for (const c of claims) await finalizeOutbox(system, c, { kind: "DONE" });
});
