import { beforeAll, afterAll, test, expect } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  textileFixture,
  textileDraft,
  textileIdentity as id,
  textileMember,
} from "../support/textile";
import { runTestSql } from "../support/postgres";
import {
  createProductionOrder,
  releaseProductionOrder,
  type ProductionOperationInput,
} from "../../src/server/execution/textile-commands";
import {
  assignedOperations,
  productionItems,
  orderProgress,
  quantityHistory,
  quantityEventsByIds,
} from "../../src/server/execution/textile-queries";
import {
  startProductionOrder,
  startOperation,
  completeOperation,
} from "../../src/server/execution/textile-lifecycle";
import { recordGood } from "../../src/server/execution/textile-quantity";
import {
  itemBalances,
  operationBalance,
  quantityUnits,
} from "../../src/server/execution/textile-balances";
import {
  recordDelivery,
  recordFinalLoss,
  reduceScope,
  reduceProductionScope,
  compensateQuantity,
  markReadyForDelivery,
  deliverOrder,
  cancelProductionOrder,
} from "../../src/server/execution/textile-delivery";
const pool = runtimePool("user", 8);
let f: Awaited<ReturnType<typeof textileFixture>>;
beforeAll(async () => {
  f = await textileFixture(pool);
});
afterAll(() => pool.end());
async function prepared(two = false) {
  const draft = textileDraft(f),
    operations: ProductionOperationInput[] = two
      ? draft.operations
      : [
          {
            sequenceNo: 1,
            name: "Acabamento",
            required: true,
            responsibleMembershipId: f.membershipId,
          },
        ],
    r = await createProductionOrder(pool, { ...draft, operations });
  await releaseProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "1",
  });
  const ops = await assignedOperations(pool, { ...id(f), orderId: r.orderId }),
    item = (await productionItems(pool, { ...id(f), orderId: r.orderId }))[0];
  if (!item || !ops[0]) throw Error("fixture");
  return { orderId: r.orderId, ops, item, op: ops[0] };
}
async function versions(orderId: string) {
  return Object.fromEntries(
    (await assignedOperations(pool, { ...id(f), orderId })).map((o) => [
      o.id,
      o.version,
    ]),
  );
}
async function complete(
  r: Awaited<ReturnType<typeof prepared>>,
  quantity = "10",
) {
  await startProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "2",
  });
  const events: string[] = [];
  for (const op of r.ops) {
    const v = (await versions(r.orderId))[op.id];
    if (!v) throw Error("fixture");
    await startOperation(pool, {
      ...id(f),
      operationId: op.id,
      expectedVersion: v,
    });
    const g = await recordGood(pool, {
      ...id(f),
      operationId: op.id,
      itemId: r.item.id,
      expectedVersion: (await versions(r.orderId))[op.id] ?? "",
      quantity,
    });
    events.push(g.entityId);
    await completeOperation(pool, {
      ...id(f),
      operationId: op.id,
      expectedVersion: (await versions(r.orderId))[op.id] ?? "",
    });
  }
  return events;
}
async function finalInput(
  r: Awaited<ReturnType<typeof prepared>>,
  quantity: string,
) {
  const op = r.ops.at(-1);
  if (!op) throw Error("fixture");
  return {
    ...id(f),
    operationId: op.id,
    itemId: r.item.id,
    quantity,
    expectedVersion: (await versions(r.orderId))[op.id] ?? "",
  };
}
test("partial delivery remains open, exact agreement is required and delivered order never reopens", async () => {
  const r = await prepared();
  await complete(r);
  await recordDelivery(pool, await finalInput(r, "6"));
  expect(
    (await orderProgress(pool, { ...id(f), orderId: r.orderId }))?.status,
  ).toBe("IN_PROGRESS");
  await expect(
    reduceScope(pool, {
      ...id(f),
      orderId: r.orderId,
      itemId: r.item.id,
      expectedVersion: (await versions(r.orderId))[r.op.id] ?? "",
      quantity: "5",
      reason: "Invalid below delivered",
    }),
  ).rejects.toThrow("TEXTILE_CONSERVATION");
  await markReadyForDelivery(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "3",
  });
  await expect(
    deliverOrder(pool, { ...id(f), orderId: r.orderId, expectedVersion: "4" }),
  ).rejects.toThrow("AGREED_QUANTITY_NOT_DELIVERED");
  await recordDelivery(pool, await finalInput(r, "4"));
  await deliverOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "4",
  });
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0],
  ).toMatchObject({
    delivered_quantity: "10.000000",
    ready_quantity: "0.000000",
  });
  await expect(
    startProductionOrder(pool, {
      ...id(f),
      orderId: r.orderId,
      expectedVersion: "5",
    }),
  ).rejects.toThrow("INVALID_ORDER_TRANSITION");
  await expect(
    cancelProductionOrder(pool, {
      ...id(f),
      orderId: r.orderId,
      expectedVersion: "5",
      reason: "No reopen",
    }),
  ).rejects.toThrow("ORDER_CLOSED");
});
test("pre-start scope freezes input; later compensation and reductions affect agreed only", async () => {
  const r = await prepared(),
    reduction = await reduceScope(pool, {
      ...id(f),
      orderId: r.orderId,
      itemId: r.item.id,
      expectedVersion: "1",
      quantity: "2",
      reason: "Agreed before start",
    });
  await complete(r, "8");
  expect(
    (await operationBalance(pool, { ...id(f), operationId: r.op.id }))[0]
      ?.input_quantity,
  ).toBe("8.000000");
  await compensateQuantity(pool, {
    ...id(f),
    orderId: r.orderId,
    compensations: [{ originalEventId: reduction.entityId, quantity: "2" }],
    operationVersions: await versions(r.orderId),
    reason: "Recording error in scope",
  });
  expect(
    (await operationBalance(pool, { ...id(f), operationId: r.op.id }))[0]
      ?.input_quantity,
  ).toBe("8.000000");
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0]
      ?.agreed_quantity,
  ).toBe("10.000000");
  await expect(
    markReadyForDelivery(pool, {
      ...id(f),
      orderId: r.orderId,
      expectedVersion: "3",
    }),
  ).rejects.toThrow("ORDER_NOT_READY_FOR_DELIVERY");
  await reduceProductionScope(pool, {
    ...id(f),
    orderId: r.orderId,
    itemId: r.item.id,
    expectedVersion: (await versions(r.orderId))[r.op.id] ?? "",
    quantity: "2",
    reason: "Explicit new agreement",
  });
  await markReadyForDelivery(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "3",
  });
  expect(
    (await operationBalance(pool, { ...id(f), operationId: r.op.id }))[0]
      ?.input_quantity,
  ).toBe("8.000000");
});
test("compensation before startup restores initial availability; after-start reduction preserves original production", async () => {
  const r = await prepared(),
    reduction = await reduceScope(pool, {
      ...id(f),
      orderId: r.orderId,
      itemId: r.item.id,
      expectedVersion: "1",
      quantity: "2",
      reason: "Scope",
    });
  await compensateQuantity(pool, {
    ...id(f),
    orderId: r.orderId,
    compensations: [{ originalEventId: reduction.entityId, quantity: "1" }],
    operationVersions: await versions(r.orderId),
    reason: "Correct scope entry",
  });
  expect(
    (await operationBalance(pool, { ...id(f), operationId: r.op.id }))[0]
      ?.input_quantity,
  ).toBe("9.000000");
  await complete(r, "9");
  await reduceScope(pool, {
    ...id(f),
    orderId: r.orderId,
    itemId: r.item.id,
    expectedVersion: (await versions(r.orderId))[r.op.id] ?? "",
    quantity: "1",
    reason: "Later agreement",
  });
  expect(
    (await operationBalance(pool, { ...id(f), operationId: r.op.id }))[0]
      ?.input_quantity,
  ).toBe("9.000000");
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0],
  ).toMatchObject({
    planned_quantity: "10.000000",
    agreed_quantity: "8.000000",
    final_good_quantity: "9.000000",
  });
});
test("final loss on ready order needs explicit atomic scope reduction; current state is never silently reopened", async () => {
  const r = await prepared();
  await complete(r);
  await markReadyForDelivery(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "3",
  });
  const loss = { ...(await finalInput(r, "1")), reason: "Confirmed damage" };
  await expect(recordFinalLoss(pool, loss)).rejects.toThrow(
    "ORDER_NOT_READY_FOR_DELIVERY",
  );
  await recordFinalLoss(pool, {
    ...loss,
    ...id(f),
    scopeReductionQuantity: "1",
  });
  expect(
    (await orderProgress(pool, { ...id(f), orderId: r.orderId }))?.status,
  ).toBe("READY_FOR_DELIVERY");
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0],
  ).toMatchObject({
    agreed_quantity: "9.000000",
    final_good_quantity: "9.000000",
    ready_quantity: "9.000000",
  });
  await recordDelivery(pool, await finalInput(r, "9"));
  await deliverOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "4",
  });
});
test("upstream correction cannot invalidate downstream; explicit batch preserves both completed equations", async () => {
  const r = await prepared(true),
    events = await complete(r),
    first = events[0],
    second = events[1],
    last = r.ops[1];
  if (!first || !second || !last) throw Error("fixture");
  const base = {
    ...id(f),
    orderId: r.orderId,
    compensations: [{ originalEventId: first, quantity: "1" }],
    replacements: [
      {
        operationId: r.op.id,
        itemId: r.item.id,
        kind: "LOSS" as const,
        quantity: "1",
      },
    ],
    operationVersions: await versions(r.orderId),
    reason: "Good was recorded as ten instead of nine",
  };
  await expect(compensateQuantity(pool, base)).rejects.toThrow(
    "TEXTILE_CONSERVATION",
  );
  await compensateQuantity(pool, {
    ...base,
    ...id(f),
    compensations: [
      ...base.compensations,
      { originalEventId: second, quantity: "1" },
    ],
  });
  expect(
    (await operationBalance(pool, { ...id(f), operationId: r.op.id }))[0],
  ).toMatchObject({
    good_quantity: "9.000000",
    loss_quantity: "1.000000",
    input_quantity: "10.000000",
  });
  expect(
    (await operationBalance(pool, { ...id(f), operationId: last.id }))[0],
  ).toMatchObject({ good_quantity: "9.000000", input_quantity: "9.000000" });
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0]
      ?.final_good_quantity,
  ).toBe("9.000000");
  expect(
    runTestSql(
      `SELECT quantity::text FROM app.production_quantity_events WHERE id='${first}'`,
    ),
  ).toBe("10.000000");
});
test("real concurrent delivery versus final loss cannot consume the same good unit twice", async () => {
  const r = await prepared();
  await complete(r);
  const v = await finalInput(r, "10"),
    race = await Promise.allSettled([
      recordDelivery(pool, v),
      recordFinalLoss(pool, {
        ...v,
        ...id(f),
        quantity: "1",
        reason: "Damaged",
      }),
    ]);
  expect(race.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(race.filter((x) => x.status === "rejected")).toHaveLength(1);
  const balance = (
    await itemBalances(pool, { ...id(f), orderId: r.orderId })
  )[0];
  if (!balance) throw Error("fixture");
  expect(quantityUnits(balance.ready_quantity) >= 0n).toBe(true);
});
test("delivery compensation requires evidence of recording error and concurrent overcompensation rolls back", async () => {
  const r = await prepared();
  await complete(r);
  const delivery = await recordDelivery(pool, await finalInput(r, "10")),
    base = {
      ...id(f),
      orderId: r.orderId,
      compensations: [{ originalEventId: delivery.entityId, quantity: "6" }],
      operationVersions: await versions(r.orderId),
      reason: "Incorrect delivery entry",
    };
  await expect(compensateQuantity(pool, base)).rejects.toThrow(
    "DELIVERY_RECORD_ERROR_EVIDENCE_REQUIRED",
  );
  const one = {
      ...base,
      ...id(f),
      deliveryCorrectionEvidence: "Signed paper confirms four units",
    },
    two = { ...one, ...id(f) },
    race = await Promise.allSettled([
      compensateQuantity(pool, one),
      compensateQuantity(pool, two),
    ]);
  expect(race.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(race.filter((x) => x.status === "rejected")).toHaveLength(1);
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0]
      ?.delivered_quantity,
  ).toBe("4.000000");
  const winner = race[0]?.status === "fulfilled" ? one : two;
  expect((await compensateQuantity(pool, winner)).replayed).toBe(true);
});
test("cancelling a ready order preserves preparation timestamps and quantity history; workers cannot manage delivery/scope/corrections", async () => {
  const r = await prepared();
  await complete(r);
  await markReadyForDelivery(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "3",
  });
  const w = textileMember(f.organizationId),
    worker = id({ organizationId: f.organizationId, userId: w.userId });
  await expect(
    recordDelivery(pool, { ...(await finalInput(r, "1")), ...worker }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    reduceScope(pool, {
      ...worker,
      orderId: r.orderId,
      itemId: r.item.id,
      expectedVersion: "4",
      quantity: "1",
      reason: "No permission",
    }),
  ).rejects.toThrow("FORBIDDEN");
  await cancelProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "4",
    reason: "Cancelled by customer",
  });
  expect(
    runTestSql(
      `SELECT ready_for_delivery_at IS NOT NULL AND cancelled_at IS NOT NULL FROM app.production_orders WHERE id='${r.orderId}'`,
    ),
  ).toBe("t");
  expect(
    await quantityHistory(pool, { ...id(f), orderId: r.orderId }),
  ).toHaveLength(1);
  await expect(
    recordFinalLoss(pool, {
      ...(await finalInput(r, "1")),
      reason: "No ordinary records",
    }),
  ).rejects.toThrow("ORDER_CLOSED");
});

test("terminal delivery recording correction preserves exact agreed equality and original facts", async () => {
  const r = await prepared();
  await complete(r);
  const d = await recordDelivery(pool, await finalInput(r, "10"));
  await markReadyForDelivery(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "3",
  });
  await deliverOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "4",
  });
  const base = {
    ...id(f),
    orderId: r.orderId,
    compensations: [{ originalEventId: d.entityId, quantity: "1" }],
    operationVersions: await versions(r.orderId),
    reason: "Incorrect quantity on delivery slip",
    deliveryCorrectionEvidence: "Signed slip confirms nine",
  };
  await expect(compensateQuantity(pool, base)).rejects.toThrow(
    "AGREED_QUANTITY_NOT_DELIVERED",
  );
  await compensateQuantity(pool, {
    ...base,
    ...id(f),
    replacements: [
      {
        operationId: r.op.id,
        itemId: r.item.id,
        kind: "SCOPE_REDUCTION",
        quantity: "1",
      },
    ],
  });
  expect(
    (await orderProgress(pool, { ...id(f), orderId: r.orderId }))?.status,
  ).toBe("DELIVERED");
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0],
  ).toMatchObject({
    agreed_quantity: "9.000000",
    delivered_quantity: "9.000000",
    ready_quantity: "1.000000",
  });
  expect(
    await quantityEventsByIds(pool, {
      ...id(f),
      orderId: r.orderId,
      eventIds: [d.entityId],
    }),
  ).toHaveLength(1);
  const other = await prepared();
  await expect(
    quantityEventsByIds(pool, {
      ...id(f),
      orderId: other.orderId,
      eventIds: [d.entityId],
    }),
  ).rejects.toThrow("INVALID_COMPENSATION_ORIGIN");
});

test("replacement delivery must correct an evidenced existing delivery, and cannot add delivery to a cancelled order", async () => {
  const r = await prepared(),
    events = await complete(r),
    good = events[0];
  if (!good) throw Error("fixture");
  const base = {
    ...id(f),
    orderId: r.orderId,
    compensations: [{ originalEventId: good, quantity: "1" }],
    operationVersions: await versions(r.orderId),
    reason: "Must not create a delivery",
    replacements: [
      {
        itemId: r.item.id,
        operationId: r.op.id,
        kind: "DELIVERY" as const,
        quantity: "1",
      },
    ],
  };
  await expect(compensateQuantity(pool, base)).rejects.toThrow(
    "DELIVERY_RECORD_ERROR_EVIDENCE_REQUIRED",
  );
  await expect(
    compensateQuantity(pool, {
      ...base,
      ...id(f),
      deliveryCorrectionEvidence: "Invalid source",
    }),
  ).rejects.toThrow("INVALID_COMPENSATION_ORIGIN");
  const d = await recordDelivery(pool, await finalInput(r, "1"));
  await cancelProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "3",
    reason: "Cancelled",
  });
  await expect(
    compensateQuantity(pool, {
      ...base,
      ...id(f),
      compensations: [{ originalEventId: d.entityId, quantity: "1" }],
      operationVersions: await versions(r.orderId),
      deliveryCorrectionEvidence: "Slip error",
    }),
  ).rejects.toThrow("ORDER_CLOSED");
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0]
      ?.delivered_quantity,
  ).toBe("1.000000");
});
