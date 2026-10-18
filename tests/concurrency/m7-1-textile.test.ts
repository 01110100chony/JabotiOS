import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createQuoteSeries,
  addQuoteItem,
  sendQuote,
  acceptQuoteManual,
} from "../../src/server/customers-sales/quote-commands";
import {
  claimOutbox,
  finalizeOutbox,
  readClaimedOutbox,
} from "../../src/server/platform/outbox";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
import { convertAcceptedQuoteToTextile } from "../../src/server/execution/textile-conversion";
import { convertAcceptedQuoteToField } from "../../src/server/execution/field-lifecycle";
import { runtimePool } from "../support/outbox";
import {
  textileFixture,
  textileDraft,
  textileIdentity as identity,
  textileMember,
} from "../support/textile";
import { runTestSql } from "../support/postgres";
import {
  createProductionOrder,
  releaseProductionOrder,
  editDraftProductionItem,
  assignOperation,
} from "../../src/server/execution/textile-commands";
import {
  productionItems,
  assignedOperations,
  orderProgress,
  productionBoard,
} from "../../src/server/execution/textile-queries";
import {
  reserveTextileUpload,
  textileObjectMetadata,
  attachReservedTextileObject,
  rejectTextileUpload,
} from "../../src/server/execution/textile-files";
import {
  createServiceRequest,
  qualifyRequest,
} from "../../src/server/customers-sales/intake-commands";
import { convertRequestToTextile } from "../../src/server/execution/textile-conversion";
import { convertRequestToField } from "../../src/server/execution/field-lifecycle";
const pool = runtimePool("user", 8);
const system = runtimePool("system");
let f: Awaited<ReturnType<typeof textileFixture>>;
beforeAll(async () => {
  f = await textileFixture(pool);
});
afterAll(async () => {
  await Promise.all([pool.end(), system.end()]);
});
test("concurrent replay creates one complete aggregate and rejects hash mismatch", async () => {
  const i = textileDraft(f),
    r = await Promise.all([
      createProductionOrder(pool, i),
      createProductionOrder(pool, i),
    ]);
  expect(r[0].orderId).toBe(r[1].orderId);
  expect(r.map((x) => x.replayed).sort()).toEqual([false, true]);
  await expect(
    createProductionOrder(pool, { ...i, title: "Changed" }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.production_operations WHERE order_id='${r[0].orderId}'`,
    ),
  ).toBe("2");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}'`,
    ),
  ).toBe("1");
});
test("invalid creation rolls back aggregate, audit and receipt; exact lexical quantities are required", async () => {
  for (const patch of [
    { items: [] },
    { operations: [] },
    {
      items: [
        {
          position: 1,
          description: "x",
          unit: "UN",
          quantityScale: 0,
          plannedQuantity: "0.1",
        },
      ],
    },
    {
      operations: [
        { sequenceNo: 1, name: "x", required: true },
        { sequenceNo: 1, name: "y", required: true },
      ],
    },
  ]) {
    const i = { ...textileDraft(f), ...patch };
    await expect(createProductionOrder(pool, i)).rejects.toThrow();
    expect(
      runTestSql(
        `SELECT(SELECT count(*) FROM app.production_orders WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}')`,
      ),
    ).toBe("0");
  }
});
test("DRAFT edits seal at READY and stale transition has no effect", async () => {
  const r = await createProductionOrder(pool, textileDraft(f)),
    item = (
      await productionItems(pool, { ...identity(f), orderId: r.orderId })
    )[0];
  if (!item) throw Error("fixture");
  await editDraftProductionItem(pool, {
    ...identity(f),
    itemId: item.id,
    expectedVersion: "1",
    position: 1,
    description: "New",
    unit: "UN",
    quantityScale: 0,
    plannedQuantity: "12",
  });
  await releaseProductionOrder(pool, {
    ...identity(f),
    orderId: r.orderId,
    expectedVersion: "1",
  });
  await expect(
    releaseProductionOrder(pool, {
      ...identity(f),
      orderId: r.orderId,
      expectedVersion: "1",
    }),
  ).rejects.toThrow("STALE_VERSION");
  await expect(
    editDraftProductionItem(pool, {
      ...identity(f),
      itemId: item.id,
      expectedVersion: "2",
      position: 1,
      description: "New",
      unit: "UN",
      quantityScale: 0,
      plannedQuantity: "13",
    }),
  ).rejects.toThrow("SEALED_PRODUCTION_ORDER");
});
test("worker sees only own operation, minimum order/items and authorized links; reassignment revokes access", async () => {
  const r = await createProductionOrder(pool, textileDraft(f)),
    w = textileMember(f.organizationId),
    ops = await assignedOperations(pool, {
      ...identity(f),
      orderId: r.orderId,
    });
  const first = ops[0];
  if (!first) throw Error("fixture");
  await assignOperation(pool, {
    ...identity(f),
    operationId: first.id,
    expectedVersion: "1",
    membershipId: w.membershipId,
  });
  const q = {
    organizationId: f.organizationId,
    verifiedUserId: w.userId,
    orderId: r.orderId,
  };
  expect((await assignedOperations(pool, q)).map((x) => x.id)).toEqual([
    first.id,
  ]);
  expect(await productionItems(pool, q)).toHaveLength(1);
  expect((await orderProgress(pool, q))?.id).toBe(r.orderId);
  await expect(productionBoard(pool, q)).rejects.toThrow("FORBIDDEN");
  const upload = await reserveTextileUpload(pool, {
    ...q,
    ...identity({ organizationId: f.organizationId, userId: w.userId }),
    operationId: first.id,
    expectedVersion: "1",
    declaredMime: "image/png",
    reservedBytes: "100",
    purpose: "REFERENCE",
  });
  expect(
    (await textileObjectMetadata(pool, { ...q, objectId: upload.entityId }))
      .purpose,
  ).toBe("REFERENCE");
  await attachReservedTextileObject(pool, {
    ...identity({ organizationId: f.organizationId, userId: w.userId }),
    orderId: r.orderId,
    operationId: first.id,
    objectId: upload.entityId,
    purpose: "REFERENCE",
  });
  await assignOperation(pool, {
    ...identity(f),
    operationId: first.id,
    expectedVersion: "2",
    membershipId: f.membershipId,
  });
  expect(await assignedOperations(pool, q)).toHaveLength(0);
  await expect(
    textileObjectMetadata(pool, { ...q, objectId: upload.entityId }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
  await rejectTextileUpload(pool, {
    ...identity(f),
    objectId: upload.entityId,
    expectedVersion: "1",
    reason: "Unused",
  });
  const count = await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: f.userId,
      commandName: "OrderProgress",
    },
    async (c) =>
      (
        await c.query<{ attachment_count: string }>(
          "SELECT attachment_count FROM app_private.textile_file_usage($1)",
          [r.orderId],
        )
      ).rows[0]?.attachment_count,
  );
  expect(count).toBe("0");
});
test("Field versus Textile request conversion serializes to one destination and retries return it", async () => {
  const req = await createServiceRequest(pool, {
    ...identity(f),
    customerId: f.customerId,
    description: "Work",
    source: "MANUAL",
  });
  await qualifyRequest(pool, {
    ...identity(f),
    requestId: req.entityId,
    expectedVersion: "1",
  });
  const base = {
      ...identity(f),
      requestId: req.entityId,
      expectedVersion: "2",
      title: "Converted",
    },
    draft = textileDraft(f);
  const results = await Promise.allSettled([
    convertRequestToTextile(pool, { ...draft, ...base }),
    convertRequestToField(pool, {
      ...base,
      clientOperationId: identity(f).clientOperationId,
    }),
  ]);
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((x) => x.status === "rejected")).toHaveLength(1);
  const row = runTestSql(
    `SELECT num_nonnulls(converted_job_id,converted_order_id,converted_series_id) FROM app.service_requests WHERE id='${req.entityId}'`,
  );
  expect(row).toBe("1");
  const win = results[0];
  if (win?.status === "fulfilled") {
    const retry = await convertRequestToTextile(pool, {
      ...draft,
      ...base,
      clientOperationId: identity(f).clientOperationId,
    });
    expect(retry.orderId).toBe(win.value.orderId);
  }
});
async function acceptance(long = false) {
  const q = await createQuoteSeries(pool, {
    ...identity(f),
    customerId: f.customerId,
    templateVersion: "quote-v1",
  });
  await addQuoteItem(pool, {
    ...identity(f),
    quoteId: q.quoteId,
    expectedVersion: "1",
    position: 1,
    description: long ? "T".repeat(9000) : "Camisas",
    unit: long ? "CUSTOM_".repeat(12) : "UN",
    quantityScale: long ? 2 : 0,
    quantity: long ? "1.23" : "10",
    unitPriceMinor: "100",
    discountMinor: "0",
  });
  await sendQuote(pool, {
    ...identity(f),
    quoteId: q.quoteId,
    expectedVersion: "2",
    validUntil: new Date(Date.now() + 86400000).toISOString(),
  });
  let done = false;
  for (let n = 0; n < 30 && !done; n++) {
    const claims = await claimOutbox(system, 20);
    for (const claim of claims) {
      const message = await readClaimedOutbox(system, claim);
      if (
        message?.message_type === "QUOTE_PDF" &&
        typeof message.payload === "object" &&
        message.payload !== null &&
        "quoteId" in message.payload &&
        message.payload.quoteId === q.quoteId
      ) {
        await processQuotePdf(system, claim, Date.now() + 30000, {
          async put() {},
        });
        done = true;
      } else await finalizeOutbox(system, claim, { kind: "DONE" });
    }
  }
  if (!done) throw Error("PDF_CLAIM_MISSING");
  return acceptQuoteManual(pool, {
    ...identity(f),
    quoteId: q.quoteId,
    expectedVersion: "3",
    acceptorName: "Cliente",
  });
}
test("accepted long descriptions/custom units retain exact operational scope and historical PDF", async () => {
  const a = await acceptance(true),
    draft = textileDraft(f),
    r = await convertAcceptedQuoteToTextile(pool, {
      ...draft,
      acceptanceId: a.entityId,
      expectedVersion: "1",
    }),
    items = await productionItems(pool, { ...identity(f), orderId: r.orderId });
  expect(items[0]?.description).toBe("T".repeat(9000));
  expect(items[0]?.unit).toBe("CUSTOM_".repeat(12));
  expect(items[0]?.planned_quantity).toBe("1.230000");
  await expect(
    convertAcceptedQuoteToField(pool, {
      ...identity(f),
      acceptanceId: a.entityId,
      expectedVersion: "1",
    }),
  ).rejects.toThrow("DESTINATION_ALREADY_CONVERTED");
});
test("accepted quote Field versus Textile race creates exactly one permanent destination", async () => {
  const a = await acceptance(),
    draft = textileDraft(f),
    results = await Promise.allSettled([
      convertAcceptedQuoteToTextile(pool, {
        ...draft,
        acceptanceId: a.entityId,
        expectedVersion: "1",
      }),
      convertAcceptedQuoteToField(pool, {
        ...identity(f),
        acceptanceId: a.entityId,
        expectedVersion: "1",
      }),
    ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  expect(
    runTestSql(
      `SELECT num_nonnulls(converted_job_id,converted_order_id) FROM app.quote_acceptances WHERE id='${a.entityId}'`,
    ),
  ).toBe("1");
});
