import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool, outboxFixture } from "../support/outbox";
import { runTestSql } from "../support/postgres";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  createQuoteSeries,
  addQuoteItem,
  sendQuote,
} from "../../src/server/customers-sales/quote-commands";
import { reserveUpload } from "../../src/server/files/object-commands";
import {
  claimOutbox,
  type OutboxClaim,
} from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
import { withTransactionContext } from "../../src/server/db/transaction-context";
const user = runtimePool("user"),
  system = runtimePool("system", 1);
let f: Awaited<ReturnType<typeof outboxFixture>>,
  q: string,
  reference: string,
  claim: OutboxClaim | undefined;
const identity = () => ({
  organizationId: f.organizationId,
  verifiedUserId: f.userId,
  clientOperationId: randomUUID(),
  correlationId: randomUUID(),
});
function context() {
  if (!claim) throw Error("CLAIM_MISSING");
  return {
    mode: "SYSTEM" as const,
    systemOperation: "PDF" as const,
    organizationId: claim.organizationId,
    claimId: claim.id,
    claimToken: claim.token,
    claimGeneration: claim.generation,
    commandName: "ReadQuotePdf" as const,
    deadlineAt: Date.now() + 15000,
  };
}
beforeAll(async () => {
  f = await outboxFixture(user);
  const c = await createCustomer(user, {
    ...identity(),
    displayName: "PDF RLS",
    kind: "PERSON",
  });
  const series = await createQuoteSeries(user, {
    ...identity(),
    customerId: c.entityId,
    templateVersion: "quote-v1",
  });
  q = series.quoteId;
  await addQuoteItem(user, {
    ...identity(),
    quoteId: q,
    expectedVersion: "1",
    position: 1,
    description: "Documento autorizado",
    unit: "UN",
    quantityScale: 0,
    quantity: "1",
    unitPriceMinor: "100",
    discountMinor: "0",
  });
  reference = (
    await reserveUpload(user, {
      ...identity(),
      quoteId: q,
      expectedQuoteVersion: "2",
      declaredMime: "image/png",
      reservedBytes: "1000",
      purpose: "EVIDENCE",
    })
  ).objectId;
  await sendQuote(user, {
    ...identity(),
    quoteId: q,
    expectedVersion: "2",
    validUntil: new Date(Date.now() + 86400000).toISOString(),
  });
  const message = runTestSql(
    `SELECT id FROM app.outbox_messages WHERE organization_id='${f.organizationId}' AND message_type='QUOTE_PDF'`,
  );
  claim = (await claimOutbox(system, 20)).find((c) => c.id === message);
  if (!claim) throw Error("CLAIM_MISSING");
  await expect(
    processQuotePdf(system, claim, Date.now() + 30000, {
      async put() {
        throw Error("TEST_KEEP_PENDING");
      },
    }),
  ).rejects.toThrow("TEST_KEEP_PENDING");
});
afterAll(async () => {
  if (claim)
    await processQuotePdf(system, claim, Date.now() + 30000, {
      async put() {},
    });
  await Promise.all([user.end(), system.end()]);
});
test("PDF SYSTEM sees only sealed origin quote and its PDF; ordinary reference and broad sales tables remain denied", async () => {
  await withTransactionContext(system, context(), async (c) => {
    expect(
      (await c.query("SELECT id FROM app.quotes")).rows.map((r) => r.id),
    ).toEqual([q]);
    expect(
      (
        await c.query("SELECT id FROM app.stored_objects WHERE id=$1", [
          reference,
        ])
      ).rowCount,
    ).toBe(0);
    expect(
      (await c.query("SELECT purpose FROM app.quote_attachments")).rows.map(
        (r) => r.purpose,
      ),
    ).toEqual(["PDF"]);
    const quota = await c.query<{ used_bytes: string }>(
      "SELECT used_bytes::text FROM app_private.pdf_quota()",
    );
    const actual = runTestSql(
      `SELECT sum(reserved_bytes)::text FROM app.stored_objects WHERE organization_id='${f.organizationId}' AND status IN ('PENDING','READY')`,
    );
    expect(quota.rows[0]?.used_bytes).toBe(actual);
  });
  await expect(
    withTransactionContext(system, context(), (c) =>
      c.query("SELECT id FROM app.quote_series"),
    ),
  ).rejects.toThrow("permission denied");
  // Each expected SQL failure has its own rollback boundary.
  await expect(
    withTransactionContext(system, context(), (c) =>
      c.query("SELECT app_private.lock_stored_object($1)", [reference]),
    ),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
});
test("altered tenant/token/generation and missing context expose no PDF facts; reused connection retains no scope", async () => {
  const valid = context();
  for (const changed of [
    { ...valid, organizationId: randomUUID() },
    { ...valid, claimToken: randomUUID() },
    { ...valid, claimGeneration: String(BigInt(valid.claimGeneration) + 1n) },
  ])
    await withTransactionContext(system, changed, async (c) => {
      expect((await c.query("SELECT id FROM app.quotes")).rowCount).toBe(0);
      expect(
        (await c.query("SELECT id FROM app.stored_objects")).rowCount,
      ).toBe(0);
    });
  expect((await system.query("SELECT id FROM app.quotes")).rowCount).toBe(0);
  expect(
    (await system.query("SELECT id FROM app.stored_objects")).rowCount,
  ).toBe(0);
});
test("expired claim cannot read or mutate PDF state, and USER cannot invoke PDF helper authority", async () => {
  const valid = context();
  runTestSql(
    `ALTER TABLE app.outbox_messages DISABLE TRIGGER outbox_guard;UPDATE app.outbox_messages SET lease_until=now()-interval '1 second' WHERE id='${valid.claimId}';ALTER TABLE app.outbox_messages ENABLE TRIGGER outbox_guard;`,
  );
  try {
    await withTransactionContext(system, valid, async (c) => {
      expect((await c.query("SELECT id FROM app.quotes")).rowCount).toBe(0);
      expect(
        (await c.query("SELECT id FROM app.stored_objects")).rowCount,
      ).toBe(0);
    });
  } finally {
    runTestSql(
      `ALTER TABLE app.outbox_messages DISABLE TRIGGER outbox_guard;UPDATE app.outbox_messages SET lease_until=now()+interval '90 seconds' WHERE id='${valid.claimId}';ALTER TABLE app.outbox_messages ENABLE TRIGGER outbox_guard;`,
    );
  }
  await expect(user.query("SELECT app_private.pdf_quote_id()")).rejects.toThrow(
    "permission denied",
  );
});
