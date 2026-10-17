import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createQuoteSeries,
  addQuoteItem,
  issueQuoteCapability,
  generateQuoteCapabilityToken,
} from "../../src/server/customers-sales/quote-commands";
import {
  quoteSeriesHistory,
  quoteLines,
  quoteOpportunity,
  quoteCapabilityMetadata,
} from "../../src/server/customers-sales/quote-queries";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { runtimePool, outboxFixture } from "../support/outbox";
import { runTestSql } from "../support/postgres";
const user = runtimePool("user", 1),
  system = runtimePool("system"),
  pub = runtimePool("public");
let a: Awaited<ReturnType<typeof outboxFixture>>,
  b: typeof a,
  customerA: string,
  customerB: string,
  seriesA: Awaited<ReturnType<typeof createQuoteSeries>>,
  seriesB: typeof seriesA,
  worker: string,
  manager: string;
const identity = (f: typeof a) => ({
  organizationId: f.organizationId,
  verifiedUserId: f.userId,
  clientOperationId: randomUUID(),
  correlationId: randomUUID(),
});
beforeAll(async () => {
  a = await outboxFixture(user);
  b = await outboxFixture(user);
  customerA = (
    await createCustomer(user, {
      ...identity(a),
      displayName: "Quote A",
      kind: "PERSON",
    })
  ).entityId;
  customerB = (
    await createCustomer(user, {
      ...identity(b),
      displayName: "Quote B",
      kind: "PERSON",
    })
  ).entityId;
  seriesA = await createQuoteSeries(user, {
    ...identity(a),
    customerId: customerA,
    templateVersion: "v1",
  });
  seriesB = await createQuoteSeries(user, {
    ...identity(b),
    customerId: customerB,
    templateVersion: "v1",
  });
  await addQuoteItem(user, {
    ...identity(a),
    quoteId: seriesA.quoteId,
    expectedVersion: "1",
    position: 1,
    description: "Tenant A line",
    unit: "UN",
    quantityScale: 0,
    quantity: "1",
    unitPriceMinor: "100",
    discountMinor: "0",
  });
  await addQuoteItem(user, {
    ...identity(b),
    quoteId: seriesB.quoteId,
    expectedVersion: "1",
    position: 1,
    description: "Tenant B line",
    unit: "UN",
    quantityScale: 0,
    quantity: "1",
    unitPriceMinor: "100",
    discountMinor: "0",
  });
  await issueQuoteCapability(user, {
    ...identity(b),
    quoteId: seriesB.quoteId,
    token: generateQuoteCapabilityToken(),
    action: "VIEW_QUOTE",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  runTestSql(`ALTER TABLE app.quotes DISABLE TRIGGER quotes_guard;
   UPDATE app.quotes SET status='ACCEPTED',sent_at=now(),valid_until=now()+interval '1 day',presented_snapshot='{}',snapshot_sha256=sha256(convert_to('historical fixture','UTF8')),version=version+1 WHERE id='${seriesB.quoteId}';
   ALTER TABLE app.quotes ENABLE TRIGGER quotes_guard;
   INSERT INTO app.quote_acceptances(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,quote_id,accepted_at,channel,acceptor_name,snapshot_sha256,presented_snapshot)
   VALUES(gen_random_uuid(),'${b.organizationId}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesB.seriesId}','${seriesB.quoteId}',now(),'MANUAL','Fixture',sha256(convert_to('historical fixture','UTF8')),'{}');`);
  worker = randomUUID();
  manager = randomUUID();
  runTestSql(`INSERT INTO auth.users(id,email) VALUES('${worker}','${worker}@example.test'),('${manager}','${manager}@example.test');
 INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at) VALUES
 (gen_random_uuid(),'${a.organizationId}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${worker}','WORKER','ACTIVE','Worker',now()),
 (gen_random_uuid(),'${a.organizationId}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${manager}','MANAGER','ACTIVE','Manager',now());`);
});
afterAll(async () => {
  await Promise.all([user.end(), system.end(), pub.end()]);
});
const context = (org = a.organizationId, userId = a.userId) =>
  ({
    mode: "USER",
    organizationId: org,
    userId,
    commandName: "QuoteSeriesHistory",
  }) as const;
test("tenant A/B, altered organization/id and WORKER do not expose commercial data", async () => {
  expect(
    await quoteOpportunity(user, {
      organizationId: a.organizationId,
      verifiedUserId: a.userId,
      seriesId: seriesB.seriesId,
    }),
  ).toBeNull();
  expect(
    await quoteSeriesHistory(user, {
      organizationId: b.organizationId,
      verifiedUserId: a.userId,
      seriesId: seriesB.seriesId,
    }),
  ).toEqual([]);
  expect(
    await quoteSeriesHistory(user, {
      organizationId: a.organizationId,
      verifiedUserId: worker,
      seriesId: seriesA.seriesId,
    }),
  ).toEqual([]);
  expect(
    await quoteLines(user, {
      organizationId: a.organizationId,
      verifiedUserId: worker,
      quoteId: seriesA.quoteId,
    }),
  ).toEqual([]);
  await expect(
    createQuoteSeries(user, {
      ...identity(a),
      verifiedUserId: worker,
      customerId: customerA,
      templateVersion: "v1",
    }),
  ).rejects.toThrow();
  await expect(
    createQuoteSeries(user, {
      ...identity(a),
      customerId: customerB,
      templateVersion: "v1",
    }),
  ).rejects.toThrow("CUSTOMER_NOT_FOUND");
  expect(
    (
      await createQuoteSeries(user, {
        ...identity(a),
        verifiedUserId: manager,
        customerId: customerA,
        templateVersion: "v1",
      })
    ).organizationId,
  ).toBe(a.organizationId);
});
test("PUBLIC/SYSTEM direct domain access and mode switching are denied", async () => {
  for (const table of [
    "quote_series",
    "quotes",
    "quote_items",
    "quote_acceptances",
    "public_capabilities",
  ]) {
    if (table === "quotes")
      expect((await system.query(`SELECT id FROM app.${table}`)).rowCount).toBe(
        0,
      );
    else
      await expect(system.query(`SELECT id FROM app.${table}`)).rejects.toThrow(
        "permission denied",
      );
    if (["quotes", "quote_acceptances", "public_capabilities"].includes(table))
      expect((await pub.query(`SELECT id FROM app.${table}`)).rowCount).toBe(0);
    else
      await expect(pub.query(`SELECT id FROM app.${table}`)).rejects.toThrow(
        "permission denied",
      );
  }
  await expect(
    withTransactionContext(system, context(), async () => null),
  ).rejects.toThrow("Database rejected");
});
test("missing/empty/invalid context, pool reuse and rollback/savepoint fail closed", async () => {
  for (const value of ["", "invalid"]) {
    const client = await user.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT set_config('app.mode','USER',true),set_config('app.organization_id',$1,true),set_config('app.user_id',$2,true)",
        [value, a.userId],
      );
      expect((await client.query("SELECT id FROM app.quotes")).rowCount).toBe(
        0,
      );
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  }
  await withTransactionContext(user, context(), async (c) => {
    await c.query("SAVEPOINT org_scope");
    await c.query("SELECT set_config('app.organization_id',$1,true)", [
      b.organizationId,
    ]);
    expect((await c.query("SELECT id FROM app.quotes")).rowCount).toBe(0);
    await c.query("ROLLBACK TO org_scope");
    expect(
      (
        await c.query("SELECT id FROM app.quotes WHERE id=$1", [
          seriesA.quoteId,
        ])
      ).rowCount,
    ).toBe(1);
  });
  expect((await user.query("SELECT id FROM app.quotes")).rowCount).toBe(0);
});
test("suspended original principal cannot replay an existing successful command", async () => {
  const input = {
    ...identity(a),
    customerId: customerA,
    templateVersion: "v1",
  };
  await createQuoteSeries(user, input);
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE organization_id='${a.organizationId}' AND user_id='${a.userId}'`,
  );
  try {
    await expect(createQuoteSeries(user, input)).rejects.toThrow();
    expect(
      await quoteOpportunity(user, {
        organizationId: a.organizationId,
        verifiedUserId: a.userId,
        seriesId: seriesA.seriesId,
      }),
    ).toBeNull();
  } finally {
    runTestSql(
      `UPDATE app.memberships SET status='ACTIVE',suspended_at=NULL,version=version+1 WHERE organization_id='${a.organizationId}' AND user_id='${a.userId}'`,
    );
  }
});
test("capability metadata omits hash and bound tenant FK prevents forged relation", async () => {
  await issueQuoteCapability(user, {
    ...identity(a),
    quoteId: seriesA.quoteId,
    token: generateQuoteCapabilityToken(),
    action: "VIEW_QUOTE",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  expect(
    (
      await quoteCapabilityMetadata(user, {
        organizationId: a.organizationId,
        verifiedUserId: a.userId,
        quoteId: seriesA.quoteId,
      })
    )[0],
  ).not.toHaveProperty("token_hash");
  await expect(
    issueQuoteCapability(user, {
      ...identity(a),
      quoteId: seriesB.quoteId,
      token: generateQuoteCapabilityToken(),
      action: "VIEW_QUOTE",
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    }),
  ).rejects.toThrow("QUOTE_NOT_FOUND");
  expect(
    runTestSql(`DO $t$ BEGIN
 BEGIN INSERT INTO app.public_capabilities(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,token_hash,action,expires_at)
 VALUES(gen_random_uuid(),'${a.organizationId}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${seriesB.quoteId}',sha256(convert_to(gen_random_uuid()::text,'UTF8')),'VIEW_QUOTE',now()+interval '1 hour');
 RAISE EXCEPTION 'FK_NOT_ENFORCED';EXCEPTION WHEN foreign_key_violation THEN NULL;END;
 END $t$;SELECT 'TENANT_FK_ENFORCED';`),
  ).toBe("TENANT_FK_ENFORCED");
});
test("SENT parent seals item edits/deletes and quote/series commercial snapshots", async () => {
  const local = await createQuoteSeries(user, {
    ...identity(a),
    customerId: customerA,
    templateVersion: "v1",
  });
  const line = await addQuoteItem(user, {
    ...identity(a),
    quoteId: local.quoteId,
    expectedVersion: "1",
    position: 1,
    description: "Sealed",
    unit: "UN",
    quantityScale: 0,
    quantity: "1",
    unitPriceMinor: "100",
    discountMinor: "0",
  });
  // Sealed historical fixture; production SendQuote is intentionally introduced in M5.3.
  runTestSql(`ALTER TABLE app.quotes DISABLE TRIGGER quotes_guard;
 UPDATE app.quotes SET status='SENT',sent_at=now(),valid_until=now()+interval '1 day',presented_snapshot='{"version":1}',snapshot_sha256=sha256(convert_to('snapshot','UTF8')),version=version+1 WHERE id='${local.quoteId}';
 ALTER TABLE app.quotes ENABLE TRIGGER quotes_guard;`);
  await expect(
    withTransactionContext(
      user,
      { ...context(), commandName: "EditQuoteItem" },
      (c) =>
        c.query(
          "UPDATE app.quote_items SET description='forbidden',version=version+1 WHERE id=$1",
          [line.entityId],
        ),
    ),
  ).resolves.toMatchObject({ rowCount: 0 });
  await expect(
    withTransactionContext(
      user,
      { ...context(), commandName: "RemoveDraftQuoteItem" },
      (c) =>
        c.query("DELETE FROM app.quote_items WHERE id=$1", [line.entityId]),
    ),
  ).resolves.toMatchObject({ rowCount: 0 });
  await expect(
    withTransactionContext(
      user,
      { ...context(), commandName: "EditDraftQuote" },
      (c) =>
        c.query(
          "UPDATE app.quotes SET terms='forbidden',version=version+1 WHERE id=$1",
          [local.quoteId],
        ),
    ),
  ).resolves.toMatchObject({ rowCount: 0 });
  await expect(
    withTransactionContext(user, context(), (c) =>
      c.query(
        "UPDATE app.quote_series SET customer_id=$2,version=version+1 WHERE id=$1",
        [local.seriesId, customerB],
      ),
    ),
  ).rejects.toThrow("SEALED_QUOTE_SERIES");
});

test("every new relation has an adversarial nonempty tenant-B fixture and denies A reads", async () => {
  for (const table of [
    "quote_series",
    "quotes",
    "quote_items",
    "quote_acceptances",
    "public_capabilities",
  ]) {
    expect(
      Number(
        runTestSql(
          `SELECT count(*) FROM app.${table} WHERE organization_id='${b.organizationId}'`,
        ),
      ),
    ).toBeGreaterThan(0);
    expect(
      await withTransactionContext(
        user,
        context(),
        async (c) =>
          (
            await c.query(
              `SELECT id FROM app.${table} WHERE organization_id=$1`,
              [b.organizationId],
            )
          ).rowCount,
      ),
    ).toBe(0);
  }
});
