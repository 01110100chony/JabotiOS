import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createQuoteSeries,
  createQuoteRevision,
  addQuoteItem,
  editQuoteItem,
  removeDraftQuoteItem,
  issueQuoteCapability,
  revokeCapability,
  generateQuoteCapabilityToken,
  convertRequest,
  editDraftQuote,
} from "../../src/server/customers-sales/quote-commands";
import {
  quoteSeriesHistory,
  quoteLines,
  quoteOpportunity,
  quoteCapabilityMetadata,
  requestConversion,
} from "../../src/server/customers-sales/quote-queries";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  createServiceRequest,
  qualifyRequest,
  closeRequest,
} from "../../src/server/customers-sales/intake-commands";
import { openIntake } from "../../src/server/customers-sales/intake-queries";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { runtimePool, outboxFixture } from "../support/outbox";
import { runTestSql } from "../support/postgres";
const user = runtimePool("user", 8);
let f: Awaited<ReturnType<typeof outboxFixture>>, customerId: string;
const identity = () => ({
  organizationId: f.organizationId,
  verifiedUserId: f.userId,
  clientOperationId: randomUUID(),
  correlationId: randomUUID(),
});
const query = () => ({
  organizationId: f.organizationId,
  verifiedUserId: f.userId,
});
const item = {
  position: 1,
  description: "Serviço exato",
  unit: "M",
  quantityScale: 3,
  quantity: "0.125",
  unitPriceMinor: "100",
  discountMinor: "1",
};
beforeAll(async () => {
  f = await outboxFixture(user);
  customerId = (
    await createCustomer(user, {
      ...identity(),
      displayName: "Cliente de Orçamento",
      kind: "BUSINESS",
    })
  ).entityId;
});
afterAll(async () => {
  await user.end();
});
async function series() {
  return createQuoteSeries(user, {
    ...identity(),
    customerId,
    templateVersion: "quote-v1",
  });
}
test("series/revision created atomically; operation replay and changed hash are explicit", async () => {
  const input = {
    ...identity(),
    customerId,
    templateVersion: "quote-v1",
    terms: "Condição inicial",
  };
  const first = await createQuoteSeries(user, input),
    again = await createQuoteSeries(user, input);
  expect(again).toEqual({ ...first, replayed: true });
  expect(
    (
      await quoteSeriesHistory(user, { ...query(), seriesId: first.seriesId })
    ).map((q) => q.revision_no),
  ).toEqual([1]);
  expect(
    (await quoteOpportunity(user, { ...query(), seriesId: first.seriesId }))
      ?.public_number,
  ).toMatch(/^ORC-\d{4}-[0-9A-F]{16}$/u);
  await expect(
    createQuoteSeries(user, { ...input, terms: "Outro conteúdo" }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
});
test("minimum one revision is a deferred real database constraint; outer rollback leaves no series", async () => {
  const id = randomUUID();
  await expect(
    withTransactionContext(
      user,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "CreateQuoteSeries",
      },
      (c) =>
        c.query(
          `INSERT INTO app.quote_series(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6)`,
          [
            id,
            f.organizationId,
            randomUUID(),
            randomUUID(),
            customerId,
            `empty-${id}`,
          ],
        ),
    ),
  ).rejects.toThrow("QUOTE_SERIES_REQUIRES_REVISION");
  expect(
    runTestSql(`SELECT count(*) FROM app.quote_series WHERE id='${id}'`),
  ).toBe("0");
});
test("line HALF_UP, discount, edit/removal and stale versions preserve exact sum", async () => {
  const made = await series();
  const first = await addQuoteItem(user, {
    ...identity(),
    ...item,
    quoteId: made.quoteId,
    expectedVersion: "1",
  });
  await addQuoteItem(user, {
    ...identity(),
    ...item,
    position: 2,
    quantity: "1.000",
    discountMinor: "0",
    quoteId: made.quoteId,
    expectedVersion: "2",
  });
  let history = await quoteSeriesHistory(user, {
    ...query(),
    seriesId: made.seriesId,
  });
  expect(history[0]?.total_minor).toBe("112");
  const lines = await quoteLines(user, { ...query(), quoteId: made.quoteId });
  expect(lines[0]?.line_total_minor).toBe("12");
  expect(lines[0]?.quantity).toBe("0.125000");
  await editQuoteItem(user, {
    ...identity(),
    ...item,
    quantity: "0.250",
    quoteId: made.quoteId,
    itemId: first.entityId,
    expectedVersion: "3",
    expectedItemVersion: "1",
  });
  await expect(
    editQuoteItem(user, {
      ...identity(),
      ...item,
      quoteId: made.quoteId,
      itemId: first.entityId,
      expectedVersion: "3",
      expectedItemVersion: "1",
    }),
  ).rejects.toThrow("STALE_VERSION");
  const second = lines[1];
  if (!second) throw new Error("line");
  await removeDraftQuoteItem(user, {
    ...identity(),
    quoteId: made.quoteId,
    itemId: second.id,
    expectedVersion: "4",
    expectedItemVersion: "1",
  });
  history = await quoteSeriesHistory(user, {
    ...query(),
    seriesId: made.seriesId,
  });
  expect(history[0]?.total_minor).toBe("24");
  expect(history[0]?.version).toBe("5");
});
test("revision copies multiple snapshots exactly and concurrent creators cannot use stale series version", async () => {
  const made = await series();
  await addQuoteItem(user, {
    ...identity(),
    ...item,
    quoteId: made.quoteId,
    expectedVersion: "1",
  });
  await addQuoteItem(user, {
    ...identity(),
    ...item,
    position: 2,
    quantity: "2.000",
    quoteId: made.quoteId,
    expectedVersion: "2",
  });
  const next = await createQuoteRevision(user, {
    ...identity(),
    seriesId: made.seriesId,
    expectedVersion: "1",
  });
  const before = await quoteLines(user, { ...query(), quoteId: made.quoteId }),
    after = await quoteLines(user, { ...query(), quoteId: next.quoteId });
  expect(
    after.map((l) => [
      l.position,
      l.quantity,
      l.unit_price_minor,
      l.line_total_minor,
      l.description,
    ]),
  ).toEqual(
    before.map((l) => [
      l.position,
      l.quantity,
      l.unit_price_minor,
      l.line_total_minor,
      l.description,
    ]),
  );
  expect(after.map((l) => l.id)).not.toEqual(before.map((l) => l.id));
  const races = await Promise.allSettled([
    createQuoteRevision(user, {
      ...identity(),
      seriesId: made.seriesId,
      expectedVersion: "2",
    }),
    createQuoteRevision(user, {
      ...identity(),
      seriesId: made.seriesId,
      expectedVersion: "2",
    }),
  ]);
  expect(races.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const rejected = races.find((r) => r.status === "rejected");
  expect(rejected?.status === "rejected" ? rejected.reason.message : "").toBe(
    "STALE_VERSION",
  );
  const history = await quoteSeriesHistory(user, {
    ...query(),
    seriesId: made.seriesId,
  });
  expect(history.map((q) => q.revision_no)).toEqual([1, 2, 3]);
  expect(history[1]?.supersedes_id).toBe(made.quoteId);
  expect(history[2]?.supersedes_id).toBe(next.quoteId);
  expect(history[1]?.total_minor).toBe("211");
});
test("ceiling failure rolls back inserted line, quote version, audit and receipt", async () => {
  const made = await series();
  await addQuoteItem(user, {
    ...identity(),
    ...item,
    unit: "UN",
    quantityScale: 0,
    quantity: "1",
    unitPriceMinor: "9000000000000000",
    discountMinor: "0",
    quoteId: made.quoteId,
    expectedVersion: "1",
  });
  const input = {
    ...identity(),
    ...item,
    position: 2,
    unit: "UN",
    quantityScale: 0,
    quantity: "1",
    unitPriceMinor: "1",
    discountMinor: "0",
    quoteId: made.quoteId,
    expectedVersion: "2",
  };
  await expect(addQuoteItem(user, input)).rejects.toThrow(
    "AMOUNT_EXCEEDS_CEILING",
  );
  expect(
    await quoteLines(user, { ...query(), quoteId: made.quoteId }),
  ).toHaveLength(1);
  const q = (
    await quoteSeriesHistory(user, { ...query(), seriesId: made.seriesId })
  )[0];
  expect(q?.version).toBe("2");
  expect(q?.total_minor).toBe("9000000000000000");
  for (const table of ["quote_items", "audit_events", "command_receipts"])
    expect(
      runTestSql(
        `SELECT count(*) FROM app.${table} WHERE client_operation_id='${input.clientOperationId}'`,
      ),
    ).toBe("0");
});
test("quantity/scale/discount invalid input fails rather than rounding or accepting zero", async () => {
  const made = await series();
  for (const bad of [
    { quantity: "0.000" },
    { quantity: "0.0001" },
    { quantity: "1e3" },
    { quantity: "NaN" },
    { quantity: "1.000", discountMinor: "101" },
  ])
    await expect(
      addQuoteItem(user, {
        ...identity(),
        ...item,
        ...bad,
        quoteId: made.quoteId,
        expectedVersion: "1",
      }),
    ).rejects.toThrow();
  expect(
    await quoteLines(user, { ...query(), quoteId: made.quoteId }),
  ).toHaveLength(0);
});
test("concurrent request conversion returns exactly one series, preserves lineage and rejects closure", async () => {
  const req = await createServiceRequest(user, {
    ...identity(),
    customerId,
    description: "Demanda comercial",
    source: "MANUAL",
  });
  await qualifyRequest(user, {
    ...identity(),
    requestId: req.entityId,
    expectedVersion: "1",
  });
  const input = {
    ...identity(),
    requestId: req.entityId,
    expectedVersion: "2",
    templateVersion: "quote-v1",
  };
  const [a, b] = await Promise.all([
    convertRequest(user, input),
    convertRequest(user, { ...input, clientOperationId: randomUUID() }),
  ]);
  expect(a.seriesId).toBe(b.seriesId);
  expect(a.quoteId).toBe(b.quoteId);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_series WHERE service_request_id='${req.entityId}'`,
    ),
  ).toBe("1");
  expect(
    (await requestConversion(user, { ...query(), requestId: req.entityId }))
      ?.seriesId,
  ).toBe(a.seriesId);
  expect(
    (await quoteOpportunity(user, { ...query(), seriesId: a.seriesId }))
      ?.service_request_id,
  ).toBe(req.entityId);
  expect(
    (await openIntake(user, query())).some((r) => r.id === req.entityId),
  ).toBe(false);
  await expect(
    closeRequest(user, {
      ...identity(),
      requestId: req.entityId,
      expectedVersion: "3",
    }),
  ).rejects.toThrow("INVALID_STATE_TRANSITION");
});
test("token is 256-bit hash only, metadata/audit/receipts omit plaintext, revocation is versioned and idempotent", async () => {
  const made = await series(),
    token = generateQuoteCapabilityToken();
  expect(Buffer.from(token, "base64url")).toHaveLength(32);
  const issued = await issueQuoteCapability(user, {
    ...identity(),
    quoteId: made.quoteId,
    action: "ACCEPT_QUOTE",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    token,
  });
  const metadata = await quoteCapabilityMetadata(user, {
    ...query(),
    quoteId: made.quoteId,
  });
  expect(metadata[0]?.id).toBe(issued.entityId);
  expect(metadata[0]).not.toHaveProperty("token_hash");
  const stored = runTestSql(
    `SELECT token_hash::text FROM app.public_capabilities WHERE id='${issued.entityId}'`,
  );
  expect(stored).not.toContain(token);
  expect(stored.length).toBe(66);
  expect(
    runTestSql(
      `SELECT after_summary::text FROM app.audit_events WHERE target_id='${issued.entityId}'`,
    ),
  ).not.toContain(token);
  const input = {
    ...identity(),
    capabilityId: issued.entityId,
    expectedVersion: "1",
    reason: "Link substituído",
  };
  await revokeCapability(user, input);
  expect((await revokeCapability(user, input)).replayed).toBe(true);
  expect(
    (
      await quoteCapabilityMetadata(user, { ...query(), quoteId: made.quoteId })
    )[0]?.revoked_at,
  ).not.toBeNull();
  await expect(
    revokeCapability(user, {
      ...input,
      clientOperationId: randomUUID(),
      expectedVersion: "2",
    }),
  ).rejects.toThrow("CAPABILITY_REVOKED");
});
test("draft edits require expected version and preserve commercial identity", async () => {
  const made = await series();
  await editDraftQuote(user, {
    ...identity(),
    quoteId: made.quoteId,
    expectedVersion: "1",
    terms: "Novo prazo",
    customerNameSnapshot: "Nome apresentado",
    templateVersion: "v2",
  });
  const q = (
    await quoteSeriesHistory(user, { ...query(), seriesId: made.seriesId })
  )[0];
  expect(q).toMatchObject({
    version: "2",
    terms: "Novo prazo",
    template_version: "v2",
    customer_name_snapshot: "Nome apresentado",
  });
  expect(
    (await quoteOpportunity(user, { ...query(), seriesId: made.seriesId }))
      ?.customer_id,
  ).toBe(customerId);
});
