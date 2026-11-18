import { randomUUID } from "node:crypto";
import { beforeAll, expect, test, afterAll } from "vitest";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { createQuoteSeries } from "../../src/server/customers-sales/quote-commands";
import {
  reserveUpload,
  objectMetadata,
} from "../../src/server/files/object-commands";
import { runtimePool, outboxFixture } from "../support/outbox";
import { runTestSql } from "../support/postgres";
import { withTransactionContext } from "../../src/server/db/transaction-context";
const user = runtimePool("user", 1),
  system = runtimePool("system"),
  pub = runtimePool("public");
let a: Awaited<ReturnType<typeof outboxFixture>>,
  b: typeof a,
  quoteA: string,
  quoteB: string,
  objectA: string,
  objectB: string,
  worker: string,
  manager: string;
const identity = (f: typeof a) => ({
  organizationId: f.organizationId,
  verifiedUserId: f.userId,
  clientOperationId: randomUUID(),
  correlationId: randomUUID(),
});
const context = (f: typeof a) => ({
  mode: "USER" as const,
  organizationId: f.organizationId,
  userId: f.userId,
  commandName: "ObjectMetadata",
});
const input = (f: typeof a, q: string) => ({
  ...identity(f),
  quoteId: q,
  expectedQuoteVersion: "1",
  declaredMime: "image/png" as const,
  reservedBytes: "1024",
  purpose: "EVIDENCE" as const,
});
beforeAll(async () => {
  a = await outboxFixture(user);
  b = await outboxFixture(user);
  for (const f of [a, b]) {
    const customer = await createCustomer(user, {
        ...identity(f),
        displayName: "Files RLS",
        kind: "PERSON",
      }),
      q = await createQuoteSeries(user, {
        ...identity(f),
        customerId: customer.entityId,
        templateVersion: "quote-v1",
      }),
      r = await reserveUpload(user, input(f, q.quoteId));
    if (f === a) {
      quoteA = q.quoteId;
      objectA = r.objectId;
    } else {
      quoteB = q.quoteId;
      objectB = r.objectId;
    }
  }
  worker = randomUUID();
  manager = randomUUID();
  runTestSql(
    `INSERT INTO auth.users(id,email)VALUES('${worker}','${worker}@example.test'),('${manager}','${manager}@example.test');INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at)VALUES(gen_random_uuid(),'${a.organizationId}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${worker}','WORKER','ACTIVE','W',now()),(gen_random_uuid(),'${a.organizationId}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${manager}','MANAGER','ACTIVE','M',now());`,
  );
});
afterAll(async () => {
  await Promise.all([user.end(), system.end(), pub.end()]);
});
test("object/link A/B isolation, altered tenant and cross-tenant aggregate IDs fail closed; manager allowed", async () => {
  await expect(
    objectMetadata(user, { ...identity(a), objectId: objectB }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
  await expect(
    objectMetadata(user, {
      ...identity(a),
      organizationId: b.organizationId,
      objectId: objectB,
    }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
  await expect(reserveUpload(user, input(a, quoteB))).rejects.toThrow(
    "QUOTE_NOT_FOUND",
  );
  expect(
    (
      await objectMetadata(user, {
        ...identity(a),
        verifiedUserId: manager,
        objectId: objectA,
      })
    ).id,
  ).toBe(objectA);
  const rows = await withTransactionContext(user, context(a), (c) =>
    c.query("SELECT stored_object_id FROM app.quote_attachments"),
  );
  expect(rows.rows.map((r) => r.stored_object_id)).toEqual([objectA]);
});
test("missing/empty/invalid context, worker, public and system cannot read quote objects or attachments", async () => {
  for (const table of ["stored_objects", "quote_attachments"]) {
    expect((await user.query(`SELECT id FROM app.${table}`)).rowCount).toBe(0);
    const rows = await withTransactionContext(
      user,
      { ...context(a), userId: worker },
      (c) => c.query(`SELECT id FROM app.${table}`),
    );
    expect(rows.rowCount).toBe(0);
    expect((await system.query(`SELECT id FROM app.${table}`)).rowCount).toBe(
      0,
    );
    if (table === "stored_objects")
      expect((await pub.query(`SELECT id FROM app.${table}`)).rowCount).toBe(0);
    else
      await expect(pub.query(`SELECT id FROM app.${table}`)).rejects.toThrow(
        "permission denied",
      );
  }
  await expect(
    reserveUpload(user, { ...input(a, quoteA), verifiedUserId: worker }),
  ).rejects.toThrow();
  const c = await user.connect();
  try {
    await c.query("BEGIN");
    await c.query(
      "SELECT set_config('app.mode','USER',true),set_config('app.organization_id','invalid',true),set_config('app.user_id','',true)",
    );
    expect((await c.query("SELECT id FROM app.stored_objects")).rowCount).toBe(
      0,
    );
    await c.query("ROLLBACK");
  } finally {
    c.release();
  }
});
test("reused connection rollback/savepoint never retain object scope", async () => {
  await withTransactionContext(user, context(a), async (c) => {
    expect((await c.query("SELECT id FROM app.stored_objects")).rowCount).toBe(
      1,
    );
    await c.query("SAVEPOINT s");
    await c.query("SELECT set_config('app.organization_id',$1,true)", [
      b.organizationId,
    ]);
    expect((await c.query("SELECT id FROM app.stored_objects")).rowCount).toBe(
      0,
    );
    await c.query("ROLLBACK TO SAVEPOINT s");
    expect((await c.query("SELECT id FROM app.stored_objects")).rowCount).toBe(
      1,
    );
  });
  expect((await user.query("SELECT id FROM app.stored_objects")).rowCount).toBe(
    0,
  );
});
test("suspended membership cannot read metadata nor replay old reservation receipt", async () => {
  const requested = { ...input(a, quoteA), verifiedUserId: manager },
    r = await reserveUpload(user, requested);
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE organization_id='${a.organizationId}' AND user_id='${manager}';`,
  );
  await expect(
    objectMetadata(user, {
      ...identity(a),
      verifiedUserId: manager,
      objectId: r.objectId,
    }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
  await expect(reserveUpload(user, requested)).rejects.toThrow();
});
test("cross-tenant quote/object attachment FKs, same-object second association, immutable keys and fact updates rejected", async () => {
  await expect(
    withTransactionContext(
      user,
      { ...context(a), commandName: "AttachReservedObject" },
      async (c) => {
        await c.query(
          "INSERT INTO app.quote_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,stored_object_id,purpose) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,'EVIDENCE')",
          [
            randomUUID(),
            a.organizationId,
            randomUUID(),
            randomUUID(),
            quoteA,
            objectB,
          ],
        );
      },
    ),
  ).rejects.toThrow();
  await expect(
    withTransactionContext(
      user,
      { ...context(a), commandName: "AttachReservedObject" },
      async (c) => {
        await c.query(
          "INSERT INTO app.quote_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,stored_object_id,purpose) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,'EVIDENCE')",
          [
            randomUUID(),
            a.organizationId,
            randomUUID(),
            randomUUID(),
            quoteA,
            objectA,
          ],
        );
      },
    ),
  ).rejects.toThrow();
  await expect(
    user.query("UPDATE app.quote_attachments SET purpose='REFERENCE'"),
  ).rejects.toThrow("permission denied");
  await expect(
    withTransactionContext(
      user,
      { ...context(a), commandName: "FinalizeUpload" },
      (c) =>
        c.query(
          "UPDATE app.stored_objects SET object_key='changed',version=version+1 WHERE id=$1",
          [objectA],
        ),
    ),
  ).rejects.toThrow("IMMUTABLE_OBJECT");
});
