import { beforeAll, afterAll, expect, test } from "vitest";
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
  assignOperation,
  type ProductionItemInput,
  type ProductionOperationInput,
} from "../../src/server/execution/textile-commands";
import {
  assignedOperations,
  productionItems,
  orderProgress,
} from "../../src/server/execution/textile-queries";
import {
  startProductionOrder,
  holdProductionOrder,
  startOperation,
  completeOperation,
  skipOperation,
} from "../../src/server/execution/textile-lifecycle";
import {
  recordGood,
  recordLoss,
  openRework,
  recordReworkPass,
  resolveRework,
  recordQuantity,
  type RecordQuantityInput,
} from "../../src/server/execution/textile-quantity";
import {
  operationBalance,
  itemBalances,
  itemOperationBalances,
} from "../../src/server/execution/textile-balances";
const pool = runtimePool("user", 8);
let f: Awaited<ReturnType<typeof textileFixture>>;
beforeAll(async () => {
  f = await textileFixture(pool);
});
afterAll(() => pool.end());
async function running(
  patch: {
    items?: ProductionItemInput[];
    operations?: ProductionOperationInput[];
  } = {},
) {
  const r = await createProductionOrder(pool, { ...textileDraft(f), ...patch });
  await releaseProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "1",
  });
  await startProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "2",
  });
  return {
    orderId: r.orderId,
    ops: await assignedOperations(pool, { ...id(f), orderId: r.orderId }),
    items: await productionItems(pool, { ...id(f), orderId: r.orderId }),
  };
}
async function version(operationId: string, orderId: string) {
  const o = (await assignedOperations(pool, { ...id(f), orderId })).find(
    (o) => o.id === operationId,
  );
  if (!o) throw Error("FIXTURE_OP");
  return o.version;
}
async function post(
  command: (p: typeof pool, i: RecordQuantityInput) => Promise<unknown>,
  orderId: string,
  operationId: string,
  itemId: string,
  quantity: string,
) {
  return command(pool, {
    ...id(f),
    operationId,
    itemId,
    quantity,
    expectedVersion: await version(operationId, orderId),
  });
}
test("all items and units conserve independently; no partial transfer or final double counting", async () => {
  const r = await running({
      items: [
        {
          position: 1,
          description: "A",
          unit: "UN",
          quantityScale: 0,
          plannedQuantity: "10",
        },
        {
          position: 2,
          description: "B",
          unit: "KG",
          quantityScale: 3,
          plannedQuantity: "0.250",
        },
      ],
    }),
    first = r.ops[0],
    last = r.ops[1],
    a = r.items[0],
    b = r.items[1];
  if (!first || !last || !a || !b) throw Error("fixture");
  await expect(
    startOperation(pool, {
      ...id(f),
      operationId: last.id,
      expectedVersion: "1",
    }),
  ).rejects.toThrow("PREVIOUS_OPERATION_OPEN");
  await startOperation(pool, {
    ...id(f),
    operationId: first.id,
    expectedVersion: "1",
  });
  await post(recordGood, r.orderId, first.id, a.id, "8");
  await post(recordLoss, r.orderId, first.id, a.id, "2");
  await post(recordGood, r.orderId, first.id, b.id, "0.200");
  await expect(
    completeOperation(pool, {
      ...id(f),
      operationId: first.id,
      expectedVersion: await version(first.id, r.orderId),
    }),
  ).rejects.toThrow("OPERATION_NOT_BALANCED");
  await post(recordLoss, r.orderId, first.id, b.id, "0.050");
  await completeOperation(pool, {
    ...id(f),
    operationId: first.id,
    expectedVersion: await version(first.id, r.orderId),
  });
  await startOperation(pool, {
    ...id(f),
    operationId: last.id,
    expectedVersion: "1",
  });
  const input = await operationBalance(pool, {
    ...id(f),
    operationId: last.id,
  });
  expect(input.map((x) => x.input_quantity)).toEqual(["8.000000", "0.200000"]);
  await post(recordGood, r.orderId, last.id, a.id, "8");
  await post(recordGood, r.orderId, last.id, b.id, "0.200");
  await completeOperation(pool, {
    ...id(f),
    operationId: last.id,
    expectedVersion: await version(last.id, r.orderId),
  });
  const final = await itemBalances(pool, { ...id(f), orderId: r.orderId });
  expect(final.map((x) => x.final_good_quantity)).toEqual([
    "8.000000",
    "0.200000",
  ]);
  expect(final.map((x) => x.processing_loss_quantity)).toEqual([
    "2.000000",
    "0.050000",
  ]);
  expect(final.map((x) => x.planned_quantity)).toEqual([
    "10.000000",
    "0.250000",
  ]);
});
test("rework resolve moves pending to good; repeated passes measure effort without units", async () => {
  const r = await running(),
    op = r.ops[0],
    item = r.items[0];
  if (!op || !item) throw Error("fixture");
  await startOperation(pool, {
    ...id(f),
    operationId: op.id,
    expectedVersion: "1",
  });
  await post(recordGood, r.orderId, op.id, item.id, "6");
  await post(recordLoss, r.orderId, op.id, item.id, "1");
  await post(openRework, r.orderId, op.id, item.id, "3");
  await post(recordReworkPass, r.orderId, op.id, item.id, "9");
  await post(resolveRework, r.orderId, op.id, item.id, "2");
  expect(
    (await operationBalance(pool, { ...id(f), operationId: op.id }))[0],
  ).toMatchObject({
    good_quantity: "8.000000",
    loss_quantity: "1.000000",
    pending_quantity: "1.000000",
    rework_pass_quantity: "9.000000",
  });
  await expect(
    post(resolveRework, r.orderId, op.id, item.id, "2"),
  ).rejects.toThrow("TEXTILE_CONSERVATION");
  await expect(
    post(recordGood, r.orderId, op.id, item.id, "1"),
  ).rejects.toThrow("TEXTILE_CONSERVATION");
  await expect(
    completeOperation(pool, {
      ...id(f),
      operationId: op.id,
      expectedVersion: await version(op.id, r.orderId),
    }),
  ).rejects.toThrow("OPERATION_NOT_BALANCED");
  await post(resolveRework, r.orderId, op.id, item.id, "1");
  await completeOperation(pool, {
    ...id(f),
    operationId: op.id,
    expectedVersion: await version(op.id, r.orderId),
  });
  expect(
    (await operationBalance(pool, { ...id(f), operationId: op.id }))[0]
      ?.good_quantity,
  ).toBe("9.000000");
});
test("ordinary quantities are blocked on hold, stale concurrent commands cannot create extra units", async () => {
  const r = await running(),
    op = r.ops[0],
    item = r.items[0];
  if (!op || !item) throw Error("fixture");
  await startOperation(pool, {
    ...id(f),
    operationId: op.id,
    expectedVersion: "1",
  });
  await holdProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "3",
    reason: "Paused",
  });
  await expect(
    post(recordGood, r.orderId, op.id, item.id, "1"),
  ).rejects.toThrow("INVALID_QUANTITY_OPERATION");
  await startProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "4",
  });
  const one = {
      ...id(f),
      operationId: op.id,
      itemId: item.id,
      quantity: "9",
      expectedVersion: "2",
    },
    two = { ...one, ...id(f) };
  const race = await Promise.allSettled([
    recordGood(pool, one),
    recordGood(pool, two),
  ]);
  expect(race.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(
    (await operationBalance(pool, { ...id(f), operationId: op.id }))[0]
      ?.good_quantity,
  ).toBe("9.000000");
  const winner = race[0]?.status === "fulfilled" ? one : two;
  expect((await recordGood(pool, winner)).replayed).toBe(true);
  expect(
    (await orderProgress(pool, { ...id(f), orderId: r.orderId }))?.status,
  ).toBe("IN_PROGRESS");
});
test("first/intermediate/final/all skips never create good and bypass the prior available output", async () => {
  const r = await running({
      operations: [
        { sequenceNo: 10, name: "Skip first", required: true },
        {
          sequenceNo: 20,
          name: "Actual",
          required: true,
          responsibleMembershipId: f.membershipId,
        },
        { sequenceNo: 30, name: "Skip last", required: false },
      ],
    }),
    a = r.ops[0],
    b = r.ops[1],
    c = r.ops[2],
    item = r.items[0];
  if (!a || !b || !c || !item) throw Error("fixture");
  await skipOperation(pool, {
    ...id(f),
    operationId: a.id,
    expectedVersion: "1",
    reason: "Authorized bypass",
    skipEffect: "BYPASS_NO_OUTPUT",
  });
  await startOperation(pool, {
    ...id(f),
    operationId: b.id,
    expectedVersion: "1",
  });
  await post(recordGood, r.orderId, b.id, item.id, "10");
  await completeOperation(pool, {
    ...id(f),
    operationId: b.id,
    expectedVersion: await version(b.id, r.orderId),
  });
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0]
      ?.final_good_quantity,
  ).toBe("0");
  await skipOperation(pool, {
    ...id(f),
    operationId: c.id,
    expectedVersion: "1",
    reason: "Not needed",
    skipEffect: "BYPASS_NO_OUTPUT",
  });
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0]
      ?.final_good_quantity,
  ).toBe("10.000000");
  const all = await running();
  for (const o of all.ops)
    await skipOperation(pool, {
      ...id(f),
      operationId: o.id,
      expectedVersion: "1",
      reason: "No execution",
      skipEffect: "BYPASS_NO_OUTPUT",
    });
  expect(
    (await itemBalances(pool, { ...id(f), orderId: all.orderId }))[0],
  ).toMatchObject({
    final_operation_id: null,
    final_good_quantity: "0",
    ready_quantity: "0",
  });
});
test("assigned worker can start/record/complete own operation and see only its derived predecessor input", async () => {
  const w = textileMember(f.organizationId),
    r = await running(),
    first = r.ops[0],
    last = r.ops[1],
    item = r.items[0];
  if (!first || !last || !item) throw Error("fixture");
  await assignOperation(pool, {
    ...id(f),
    operationId: first.id,
    membershipId: w.membershipId,
    expectedVersion: "1",
  });
  const worker = () =>
    id({ organizationId: f.organizationId, userId: w.userId });
  await startOperation(pool, {
    ...worker(),
    operationId: first.id,
    expectedVersion: "2",
  });
  await recordQuantity(pool, {
    ...worker(),
    operationId: first.id,
    itemId: item.id,
    expectedVersion: "3",
    quantity: "10",
    kind: "GOOD",
  });
  await completeOperation(pool, {
    ...worker(),
    operationId: first.id,
    expectedVersion: "4",
  });
  expect(
    (
      await itemOperationBalances(pool, { ...worker(), orderId: r.orderId })
    ).map((x) => x.operation_id),
  ).toEqual([first.id]);
  await expect(
    startOperation(pool, {
      ...worker(),
      operationId: last.id,
      expectedVersion: "1",
    }),
  ).rejects.toThrow("OPERATION_NOT_FOUND");
  await expect(
    itemBalances(pool, { ...worker(), orderId: r.orderId }),
  ).rejects.toThrow("FORBIDDEN");
});
test("quantity failure rolls back fact/version/audit/receipt atomically and invalid numeric input never rounds", async () => {
  const r = await running(),
    op = r.ops[0],
    item = r.items[0];
  if (!op || !item) throw Error("fixture");
  await startOperation(pool, {
    ...id(f),
    operationId: op.id,
    expectedVersion: "1",
  });
  for (const quantity of ["11", "0.000001", "1e2", "NaN", "0", "-1"]) {
    const i = {
      ...id(f),
      operationId: op.id,
      itemId: item.id,
      quantity,
      expectedVersion: "2",
    };
    await expect(recordGood(pool, i)).rejects.toThrow();
    expect(
      runTestSql(
        `SELECT(SELECT count(*) FROM app.production_quantity_events WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}')`,
      ),
    ).toBe("0");
  }
  expect(await version(op.id, r.orderId)).toBe("2");
});
test("intermediate skip passes only previous good into an assigned worker operation without sibling visibility", async () => {
  const w = textileMember(f.organizationId),
    r = await running({
      operations: [
        {
          sequenceNo: 1,
          name: "First",
          required: true,
          responsibleMembershipId: f.membershipId,
        },
        { sequenceNo: 4, name: "Bypass", required: true },
        {
          sequenceNo: 9,
          name: "Last",
          required: true,
          responsibleMembershipId: w.membershipId,
        },
      ],
    }),
    first = r.ops[0],
    middle = r.ops[1],
    last = r.ops[2],
    item = r.items[0];
  if (!first || !middle || !last || !item) throw Error("fixture");
  await startOperation(pool, {
    ...id(f),
    operationId: first.id,
    expectedVersion: "1",
  });
  await post(recordGood, r.orderId, first.id, item.id, "8");
  await post(recordLoss, r.orderId, first.id, item.id, "2");
  await completeOperation(pool, {
    ...id(f),
    operationId: first.id,
    expectedVersion: await version(first.id, r.orderId),
  });
  await skipOperation(pool, {
    ...id(f),
    operationId: middle.id,
    expectedVersion: "1",
    reason: "Authorized",
    skipEffect: "BYPASS_NO_OUTPUT",
  });
  const worker = () =>
    id({ organizationId: f.organizationId, userId: w.userId });
  expect(
    (await assignedOperations(pool, { ...worker(), orderId: r.orderId })).map(
      (x) => x.id,
    ),
  ).toEqual([last.id]);
  expect(
    (await operationBalance(pool, { ...worker(), operationId: last.id }))[0],
  ).toMatchObject({ input_quantity: "8.000000", previous_closed: true });
  await startOperation(pool, {
    ...worker(),
    operationId: last.id,
    expectedVersion: "1",
  });
  await recordGood(pool, {
    ...worker(),
    operationId: last.id,
    itemId: item.id,
    expectedVersion: "2",
    quantity: "8",
  });
  await completeOperation(pool, {
    ...worker(),
    operationId: last.id,
    expectedVersion: "3",
  });
  expect(
    (await itemBalances(pool, { ...id(f), orderId: r.orderId }))[0]
      ?.final_good_quantity,
  ).toBe("8.000000");
});
test("audit failure after a quantity write rolls back event and optimistic operation version", async () => {
  const r = await running(),
    op = r.ops[0],
    item = r.items[0];
  if (!op || !item) throw Error("fixture");
  await startOperation(pool, {
    ...id(f),
    operationId: op.id,
    expectedVersion: "1",
  });
  const i = {
    ...id(f),
    operationId: op.id,
    itemId: item.id,
    expectedVersion: "2",
    quantity: "1",
  };
  runTestSql(
    `CREATE FUNCTION app_private.test_m7_quantity_failure() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.client_operation_id='${i.clientOperationId}'::uuid THEN RAISE EXCEPTION 'TEST_QUANTITY_AUDIT_FAILURE';END IF;RETURN NEW;END $f$;CREATE TRIGGER test_m7_quantity_failure BEFORE INSERT ON app.audit_events FOR EACH ROW EXECUTE FUNCTION app_private.test_m7_quantity_failure();`,
  );
  try {
    await expect(recordGood(pool, i)).rejects.toThrow(
      "TEST_QUANTITY_AUDIT_FAILURE",
    );
  } finally {
    runTestSql(
      "DROP TRIGGER test_m7_quantity_failure ON app.audit_events;DROP FUNCTION app_private.test_m7_quantity_failure();",
    );
  }
  expect(await version(op.id, r.orderId)).toBe("2");
  expect(
    runTestSql(
      `SELECT(SELECT count(*) FROM app.production_quantity_events WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')`,
    ),
  ).toBe("0");
});
test("missing/suspended responsible, worker management attempts and paused transitions fail; lifecycle replay preserves versions", async () => {
  const r = await running({
      operations: [{ sequenceNo: 1, name: "Unassigned", required: true }],
    }),
    op = r.ops[0];
  if (!op) throw Error("fixture");
  await expect(
    startOperation(pool, {
      ...id(f),
      operationId: op.id,
      expectedVersion: "1",
    }),
  ).rejects.toThrow("RESPONSIBLE_NOT_ACTIVE");
  const w = textileMember(f.organizationId);
  await assignOperation(pool, {
    ...id(f),
    operationId: op.id,
    membershipId: w.membershipId,
    expectedVersion: "1",
  });
  const worker = () =>
    id({ organizationId: f.organizationId, userId: w.userId });
  await expect(
    skipOperation(pool, {
      ...worker(),
      operationId: op.id,
      expectedVersion: "2",
      reason: "No authority",
      skipEffect: "BYPASS_NO_OUTPUT",
    }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    holdProductionOrder(pool, {
      ...worker(),
      orderId: r.orderId,
      expectedVersion: "3",
      reason: "No authority",
    }),
  ).rejects.toThrow("FORBIDDEN");
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${w.membershipId}'`,
  );
  await expect(
    startOperation(pool, {
      ...id(f),
      operationId: op.id,
      expectedVersion: "2",
    }),
  ).rejects.toThrow("RESPONSIBLE_NOT_ACTIVE");
  await assignOperation(pool, {
    ...id(f),
    operationId: op.id,
    membershipId: f.membershipId,
    expectedVersion: "2",
  });
  await holdProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "3",
    reason: "Paused",
  });
  await expect(
    startOperation(pool, {
      ...id(f),
      operationId: op.id,
      expectedVersion: "3",
    }),
  ).rejects.toThrow("INVALID_OPERATION_TRANSITION");
  await startProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "4",
  });
  const start = { ...id(f), operationId: op.id, expectedVersion: "3" };
  await startOperation(pool, start);
  expect((await startOperation(pool, start)).replayed).toBe(true);
  await expect(
    startOperation(pool, { ...start, expectedVersion: "4" }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
  await holdProductionOrder(pool, {
    ...id(f),
    orderId: r.orderId,
    expectedVersion: "5",
    reason: "Paused again",
  });
  await expect(
    completeOperation(pool, {
      ...id(f),
      operationId: op.id,
      expectedVersion: "4",
    }),
  ).rejects.toThrow("INVALID_OPERATION_TRANSITION");
});
