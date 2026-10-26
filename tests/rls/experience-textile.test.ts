import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  textileFixture,
  textileDraft,
  textileIdentity as id,
  textileMember,
} from "../support/textile";
import {
  createProductionOrder,
  releaseProductionOrder,
  assignOperation,
} from "../../src/server/execution/textile-commands";
import {
  startProductionOrder,
  startOperation,
  completeOperation,
  skipOperation,
} from "../../src/server/execution/textile-lifecycle";
import {
  assignedOperations,
  productionItems,
  operationDetail,
} from "../../src/server/execution/textile-queries";
import {
  recordGood,
  recordLoss,
  openRework,
  recordReworkPass,
  resolveRework,
  type RecordQuantityInput,
} from "../../src/server/execution/textile-quantity";
import {
  recordDelivery,
  recordFinalLoss,
  reduceScope,
  compensateQuantity,
} from "../../src/server/execution/textile-delivery";
import {
  textileOrderReadiness,
  textileOperationPrerequisites,
  textileQuantityComposition,
  textileQuantityEvent,
  textileCorrectionReview,
} from "../../src/server/execution/textile-readiness";
const pool = runtimePool("user", 2);
afterAll(() => pool.end());
type Fixture = Awaited<ReturnType<typeof textileFixture>>;
async function prepared(f: Fixture, quantity = "100", one = false) {
  const draft = textileDraft(f),
    first = draft.items[0];
  if (!first) throw Error("FIXTURE");
  const r = await createProductionOrder(pool, {
    ...draft,
    items: [{ ...first, plannedQuantity: quantity }],
    operations: one ? draft.operations.slice(0, 1) : draft.operations,
  });
  await releaseProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "1",
  });
  const ops = await assignedOperations(pool, { ...id(f), orderId: r.orderId }),
    item = (await productionItems(pool, { ...id(f), orderId: r.orderId }))[0];
  if (!item || !ops[0]) throw Error("FIXTURE");
  return { orderId: r.orderId, ops, item };
}
async function version(f: Fixture, operationId: string) {
  const op = await operationDetail(pool, { ...id(f), operationId });
  if (!op) throw Error("FIXTURE");
  return op.version;
}
async function post(
  f: Fixture,
  operationId: string,
  itemId: string,
  quantity: string,
  command: (p: typeof pool, i: RecordQuantityInput) => Promise<unknown>,
) {
  return command(pool, {
    ...id(f),
    operationId,
    itemId,
    quantity,
    expectedVersion: await version(f, operationId),
  });
}
test("EXP Textile shows last-stage final output, rework effort, losses, partial delivery and compensation with exact origins", async () => {
  const f = await textileFixture(pool),
    w = await prepared(f),
    first = w.ops[0],
    last = w.ops[1];
  if (!first || !last) throw Error("FIXTURE");
  await startProductionOrder(pool, {
    ...id(f),
    orderId: w.orderId,
    expectedVersion: "2",
  });
  await startOperation(pool, {
    ...id(f),
    operationId: first.id,
    expectedVersion: await version(f, first.id),
  });
  await post(f, first.id, w.item.id, "100", recordGood);
  await completeOperation(pool, {
    ...id(f),
    operationId: first.id,
    expectedVersion: await version(f, first.id),
  });
  await startOperation(pool, {
    ...id(f),
    operationId: last.id,
    expectedVersion: await version(f, last.id),
  });
  await post(f, last.id, w.item.id, "85", recordGood);
  await post(f, last.id, w.item.id, "10", openRework);
  await post(f, last.id, w.item.id, "20", recordReworkPass);
  await post(f, last.id, w.item.id, "6", resolveRework);
  const active = await textileOperationPrerequisites(pool, {
    ...id(f),
    orderId: w.orderId,
    operationIds: [last.id],
  });
  expect(active[0]?.balances[0]).toMatchObject({
    good_quantity: "91.000000",
    pending_quantity: "4.000000",
    rework_pass_quantity: "20.000000",
    unclassified_quantity: "5.000000",
  });
  await post(f, last.id, w.item.id, "5", recordLoss);
  await post(f, last.id, w.item.id, "4", resolveRework);
  await completeOperation(pool, {
    ...id(f),
    operationId: last.id,
    expectedVersion: await version(f, last.id),
  });
  await recordFinalLoss(pool, {
    ...id(f),
    operationId: last.id,
    itemId: w.item.id,
    expectedVersion: await version(f, last.id),
    quantity: "2",
    reason: "Falha final conferida",
  });
  const delivered = await recordDelivery(pool, {
    ...id(f),
    operationId: last.id,
    itemId: w.item.id,
    expectedVersion: await version(f, last.id),
    quantity: "60",
  });
  await reduceScope(pool, {
    ...id(f),
    orderId: w.orderId,
    itemId: w.item.id,
    expectedVersion: await version(f, first.id),
    quantity: "7",
    reason: "Redução expressamente combinada",
  });
  const q = { ...id(f), orderId: w.orderId, itemId: w.item.id };
  const composition = await textileQuantityComposition(pool, q);
  expect(composition?.itemBalance).toMatchObject({
    planned_quantity: "100.000000",
    agreed_quantity: "93.000000",
    operation_good_quantity: "95.000000",
    final_good_quantity: "93.000000",
    delivered_quantity: "60.000000",
    ready_quantity: "33.000000",
    processing_loss_quantity: "5.000000",
  });
  expect((await textileOrderReadiness(pool, q))?.readyToPrepareDelivery).toBe(
    true,
  );
  expect((await textileOrderReadiness(pool, q))?.readyToCloseDelivery).toBe(
    false,
  );
  const lastFacts = await textileQuantityComposition(pool, {
    ...q,
    filter: "final",
  });
  expect(lastFacts?.facts.every((e) => e.operation_id === last.id)).toBe(true);
  await compensateQuantity(pool, {
    ...id(f),
    orderId: w.orderId,
    compensations: [{ originalEventId: delivered.entityId, quantity: "10" }],
    operationVersions: { [last.id]: await version(f, last.id) },
    reason: "Corrigir digitação da entrega",
    deliveryCorrectionEvidence: "Conferência do comprovante com o cliente",
  });
  const event = await textileQuantityEvent(pool, {
    ...id(f),
    orderId: w.orderId,
    eventId: delivered.entityId,
  });
  expect(event?.selected).toMatchObject({
    quantity: "60.000000",
    compensated_quantity: "10.000000",
    effective_quantity: "50.000000",
  });
  expect(event?.compensations).toHaveLength(1);
  const review = await textileCorrectionReview(pool, {
    ...id(f),
    orderId: w.orderId,
    eventIds: [delivered.entityId],
  });
  expect(review?.rows[0]).toMatchObject({
    id: delivered.entityId,
    effective_quantity: "50.000000",
    unit: "UN",
  });
  const intruder = await textileFixture(pool);
  expect(
    await textileCorrectionReview(pool, {
      ...id(intruder),
      orderId: w.orderId,
      eventIds: [delivered.entityId],
    }),
  ).toBeNull();
  const corrected = await textileQuantityComposition(pool, q);
  expect(corrected?.itemBalance).toMatchObject({
    delivered_quantity: "50.000000",
    ready_quantity: "43.000000",
  });
  const correctionId = event?.compensations[0]?.id;
  if (!correctionId) throw Error("FIXTURE");
  expect(
    (
      await textileQuantityEvent(pool, {
        ...id(f),
        orderId: w.orderId,
        eventId: correctionId,
      })
    )?.original?.id,
  ).toBe(delivered.entityId);
}, 60000);
test("EXP Textile totals use all101 events while the history pages contain25 and retain exact original lookup", async () => {
  const f = await textileFixture(pool),
    w = await prepared(f, "150", true),
    op = w.ops[0];
  if (!op) throw Error("FIXTURE");
  await startProductionOrder(pool, {
    ...id(f),
    orderId: w.orderId,
    expectedVersion: "2",
  });
  await startOperation(pool, {
    ...id(f),
    operationId: op.id,
    expectedVersion: await version(f, op.id),
  });
  for (let n = 0; n < 101; n++)
    await post(f, op.id, w.item.id, "1", recordGood);
  const q = { ...id(f), orderId: w.orderId, itemId: w.item.id },
    seen = new Set<string>();
  let cursor: string | undefined,
    pageCount = 0,
    earliest: string | undefined;
  do {
    const page = await textileQuantityComposition(pool, {
      ...q,
      ...(cursor ? { cursor } : {}),
    });
    if (!page) throw Error("FIXTURE");
    expect(page.itemBalance?.final_good_quantity).toBe("101.000000");
    expect(page.facts.length).toBeLessThanOrEqual(25);
    for (const e of page.facts) {
      expect(seen.has(e.id)).toBe(false);
      seen.add(e.id);
      earliest = e.id;
    }
    pageCount++;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  expect(seen.size).toBe(101);
  expect(pageCount).toBe(5);
  if (!earliest) throw Error("FIXTURE");
  expect(
    (
      await textileQuantityEvent(pool, {
        ...id(f),
        orderId: w.orderId,
        eventId: earliest,
      })
    )?.selected.id,
  ).toBe(earliest);
  expect(() =>
    textileQuantityComposition(pool, { ...q, cursor: "bad" }),
  ).toThrow("INVALID_QUANTITY_CURSOR");
  expect(() =>
    textileQuantityComposition(pool, { ...q, filter: "invented" }),
  ).toThrow("INVALID_QUANTITY_FILTER");
}, 120000);
test("EXP Textile preserves the start input basis when scope and its compensation change after production starts", async () => {
  const f = await textileFixture(pool),
    w = await prepared(f, "10", true),
    op = w.ops[0];
  if (!op) throw Error("FIXTURE");
  const reduction = await reduceScope(pool, {
    ...id(f),
    orderId: w.orderId,
    itemId: w.item.id,
    quantity: "2",
    expectedVersion: await version(f, op.id),
    reason: "Acordo antes da produção",
  });
  await startProductionOrder(pool, {
    ...id(f),
    orderId: w.orderId,
    expectedVersion: "2",
  });
  await startOperation(pool, {
    ...id(f),
    operationId: op.id,
    expectedVersion: await version(f, op.id),
  });
  await reduceScope(pool, {
    ...id(f),
    orderId: w.orderId,
    itemId: w.item.id,
    quantity: "1",
    expectedVersion: await version(f, op.id),
    reason: "Acordo depois do início",
  });
  await compensateQuantity(pool, {
    ...id(f),
    orderId: w.orderId,
    compensations: [{ originalEventId: reduction.entityId, quantity: "2" }],
    operationVersions: { [op.id]: await version(f, op.id) },
    reason: "Corrigir redução anterior",
  });
  const composition = await textileQuantityComposition(pool, {
    ...id(f),
    orderId: w.orderId,
    itemId: w.item.id,
    operationId: op.id,
  });
  expect(composition?.operationBalance?.input_quantity).toBe("8.000000");
  expect(composition?.inputBasis?.scope_reduction_before_start).toBe(
    "2.000000",
  );
  expect(composition?.itemBalance?.agreed_quantity).toBe("9.000000");
});
test("EXP Textile denies global worker quantities and exposes only the assigned operation, including immediate reassignment and tenant isolation", async () => {
  const f = await textileFixture(pool),
    b = await textileFixture(pool),
    w = await prepared(f, "10"),
    foreign = await prepared(b, "10"),
    worker = textileMember(f.organizationId),
    first = w.ops[0],
    last = w.ops[1];
  if (!first || !last) throw Error("FIXTURE");
  await assignOperation(pool, {
    ...id(f),
    operationId: first.id,
    expectedVersion: await version(f, first.id),
    membershipId: worker.membershipId,
  });
  const own = {
    ...id({ ...f, userId: worker.userId }),
    orderId: w.orderId,
    itemId: w.item.id,
  };
  await expect(textileQuantityComposition(pool, own)).rejects.toThrow(
    "FORBIDDEN",
  );
  await expect(textileOrderReadiness(pool, own)).rejects.toThrow("FORBIDDEN");
  await expect(
    textileCorrectionReview(pool, { ...own, eventIds: [first.id] }),
  ).rejects.toThrow("FORBIDDEN");
  expect(
    (await textileQuantityComposition(pool, { ...own, operationId: first.id }))
      ?.itemBalance,
  ).toBeNull();
  expect(
    await textileQuantityComposition(pool, { ...own, operationId: last.id }),
  ).toBeNull();
  expect(
    (
      await textileOperationPrerequisites(pool, {
        ...own,
        operationIds: [first.id, last.id],
      })
    ).map((o) => o.id),
  ).toEqual([first.id]);
  expect(
    await textileQuantityComposition(pool, {
      ...id(f),
      orderId: foreign.orderId,
      itemId: foreign.item.id,
    }),
  ).toBeNull();
  await assignOperation(pool, {
    ...id(f),
    operationId: first.id,
    expectedVersion: await version(f, first.id),
    membershipId: f.membershipId,
  });
  expect(
    await textileQuantityComposition(pool, { ...own, operationId: first.id }),
  ).toBeNull();
  expect(
    (await pool.query("SELECT id FROM app.production_quantity_events")).rows,
  ).toEqual([]);
});

test("EXP Textile keeps incompatible units separate and selects the last applicable operation after authorized skips", async () => {
  const f = await textileFixture(pool),
    draft = textileDraft(f),
    firstItem = draft.items[0];
  if (!firstItem) throw Error("FIXTURE");
  const r = await createProductionOrder(pool, {
    ...draft,
    items: [
      { ...firstItem, plannedQuantity: "10" },
      {
        position: 2,
        description: "Tecido",
        unit: "M",
        quantityScale: 3,
        plannedQuantity: "2.500",
      },
    ],
  });
  await releaseProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "1",
  });
  const ops = await assignedOperations(pool, { ...id(f), orderId: r.orderId }),
    first = ops[0],
    last = ops[1],
    items = await productionItems(pool, { ...id(f), orderId: r.orderId });
  if (!first || !last || items.length !== 2) throw Error("FIXTURE");
  await skipOperation(pool, {
    ...id(f),
    operationId: last.id,
    expectedVersion: await version(f, last.id),
    reason: "Acabamento dispensado por acordo",
    skipEffect: "BYPASS_NO_OUTPUT",
  });
  await startProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "2",
  });
  await startOperation(pool, {
    ...id(f),
    operationId: first.id,
    expectedVersion: await version(f, first.id),
  });
  for (const item of items)
    await post(
      f,
      first.id,
      item.id,
      item.unit === "M" ? "1.250" : "7",
      recordGood,
    );
  const state = await textileOrderReadiness(pool, {
    ...id(f),
    orderId: r.orderId,
  });
  expect(state?.items.map((i) => [i.unit, i.final_good_quantity])).toEqual([
    ["UN", "7.000000"],
    ["M", "1.250000"],
  ]);
  for (const item of items) {
    const c = await textileQuantityComposition(pool, {
      ...id(f),
      orderId: r.orderId,
      itemId: item.id,
      filter: "final",
    });
    expect(c?.finalOperation?.id).toBe(first.id);
    expect(
      c?.facts.every(
        (e) => e.unit === item.unit && e.operation_id === first.id,
      ),
    ).toBe(true);
  }
  const skipped = await prepared(f, "10");
  for (const op of skipped.ops)
    await skipOperation(pool, {
      ...id(f),
      operationId: op.id,
      expectedVersion: await version(f, op.id),
      reason: "Roteiro dispensado; nenhum serviço produzido",
      skipEffect: "BYPASS_NO_OUTPUT",
    });
  const none = await textileQuantityComposition(pool, {
    ...id(f),
    orderId: skipped.orderId,
    itemId: skipped.item.id,
    filter: "final",
  });
  expect(none?.finalOperation).toBeNull();
  expect(none?.itemBalance?.final_good_quantity).toBe("0");
  expect(none?.facts).toEqual([]);
}, 60000);
