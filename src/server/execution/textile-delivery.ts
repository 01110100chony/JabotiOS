import "server-only";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { checkVersion, fieldText, fieldId } from "./field-commands";
import {
  textileCommand,
  lockOrder,
  lockOperation,
  operationColumns,
  type TextileIdentity,
  type OperationRow,
  type OrderStatus,
  type TextileCommand,
} from "./textile-commands";
import {
  readOperationBalances,
  assertOperationBalances,
  readItemBalances,
  quantityUnits,
} from "./textile-balances";
import { insertQuantityEvent, type QuantityKind } from "./textile-quantity";
async function operations(c: PoolClient, orderId: string) {
  return (
    await c.query<OperationRow>(
      `SELECT ${operationColumns} FROM app.production_operations WHERE order_id=$1 ORDER BY sequence_no,id`,
      [orderId],
    )
  ).rows;
}
async function touch(
  c: PoolClient,
  orderId: string,
  versions: Record<string, string>,
) {
  const ops = await operations(c, orderId);
  for (const operationId of Object.keys(versions).sort()) {
    fieldId(operationId);
    const op = ops.find((x) => x.id === operationId);
    if (!op) throw new DomainCommandError("OPERATION_NOT_FOUND");
    const expected = versions[operationId];
    if (!expected) throw new DomainCommandError("EXPECTED_VERSION_REQUIRED");
    checkVersion(op.version, expected);
    await c.query(
      "UPDATE app.production_operations SET version=version+1 WHERE id=$1",
      [operationId],
    );
  }
}
export async function validateOrderQuantities(
  c: PoolClient,
  orderId: string,
  targetStatus?: OrderStatus,
) {
  const ops = await operations(c, orderId);
  if (!ops.length) throw new DomainCommandError("ITEMS_OPERATIONS_REQUIRED");
  for (const op of ops) {
    const b = await readOperationBalances(c, op.id);
    if (op.status === "SKIPPED" || op.status === "PENDING") {
      if (
        b.some((x) =>
          [
            x.good_quantity,
            x.loss_quantity,
            x.pending_quantity,
            x.rework_pass_quantity,
          ].some((v) => quantityUnits(v) !== 0n),
        )
      )
        throw new DomainCommandError("INVALID_QUANTITY_OPERATION");
    } else assertOperationBalances(b, op.status === "COMPLETED");
  }
  const over = await c.query(
    "SELECT e.id FROM app.production_quantity_events e JOIN app.production_quantity_events x ON x.organization_id=e.organization_id AND x.original_event_id=e.id AND x.kind='COMPENSATION' WHERE e.order_id=$1 GROUP BY e.id,e.quantity HAVING sum(x.quantity)>e.quantity LIMIT 1",
    [orderId],
  );
  if (over.rowCount)
    throw new DomainCommandError("COMPENSATION_EXCEEDS_BALANCE");
  const final = ops.filter((o) => o.status !== "SKIPPED").at(-1),
    first = ops[0];
  const invalid = await c.query(
    "SELECT e.id FROM app.production_quantity_events e LEFT JOIN LATERAL(SELECT coalesce(sum(x.quantity),0) AS q FROM app.production_quantity_events x WHERE x.organization_id=e.organization_id AND x.original_event_id=e.id AND x.kind='COMPENSATION') x ON true WHERE e.order_id=$1 AND e.kind IN ('DELIVERY','FINAL_LOSS','SCOPE_REDUCTION') AND e.quantity>x.q AND((e.kind IN ('DELIVERY','FINAL_LOSS') AND e.operation_id IS DISTINCT FROM $2::uuid) OR(e.kind='SCOPE_REDUCTION' AND e.operation_id IS DISTINCT FROM $3::uuid)) LIMIT 1",
    [orderId, final?.id ?? null, first?.id ?? null],
  );
  if (invalid.rowCount) throw new DomainCommandError("INVALID_FINAL_OPERATION");
  const status =
      targetStatus ??
      (
        await c.query<{ status: OrderStatus }>(
          "SELECT status FROM app.production_orders WHERE id=$1",
          [orderId],
        )
      ).rows[0]?.status,
    balances = await readItemBalances(c, orderId);
  if (!balances.length)
    throw new DomainCommandError("ITEMS_OPERATIONS_REQUIRED");
  for (const b of balances) {
    const agreed = quantityUnits(b.agreed_quantity),
      delivered = quantityUnits(b.delivered_quantity),
      ready = quantityUnits(b.ready_quantity);
    if (
      agreed < 0n ||
      delivered < 0n ||
      ready < 0n ||
      quantityUnits(b.final_good_quantity) < 0n ||
      delivered > agreed
    )
      throw new DomainCommandError("TEXTILE_CONSERVATION");
    if (status === "READY_FOR_DELIVERY" || status === "DELIVERED") {
      if (
        ops.some((o) => !["COMPLETED", "SKIPPED"].includes(o.status)) ||
        ready < agreed - delivered
      )
        throw new DomainCommandError("ORDER_NOT_READY_FOR_DELIVERY");
    }
    if (status === "DELIVERED" && delivered !== agreed)
      throw new DomainCommandError("AGREED_QUANTITY_NOT_DELIVERED");
  }
  return balances;
}
type FinalInput = TextileIdentity & {
  operationId: string;
  itemId: string;
  expectedVersion: string;
  quantity: string;
  reason?: string;
};
export async function recordDelivery(pool: Pool, input: FinalInput) {
  const reason = input.reason ? fieldText(input.reason, 1000) : null;
  return textileCommand(
    pool,
    input,
    "RecordDelivery",
    {
      operationId: input.operationId,
      itemId: input.itemId,
      expectedVersion: input.expectedVersion,
      quantity: input.quantity,
      reason,
    },
    async (c) => {
      const { order, operation } = await lockOperation(c, input.operationId);
      checkVersion(operation.version, input.expectedVersion);
      if (!["IN_PROGRESS", "READY_FOR_DELIVERY"].includes(order.status))
        throw new DomainCommandError("ORDER_CLOSED");
      const id = await insertQuantityEvent(c, input, {
        orderId: order.id,
        operationId: operation.id,
        itemId: input.itemId,
        kind: "DELIVERY",
        quantity: input.quantity,
        ...(reason ? { reason } : {}),
      });
      await validateOrderQuantities(c, order.id);
      await touch(c, order.id, { [operation.id]: input.expectedVersion });
      return {
        entityId: id,
        orderId: order.id,
        kind: "production_quantity_event",
        after: {
          kind: "DELIVERY",
          quantity: input.quantity,
          itemId: input.itemId,
          operationId: operation.id,
        },
        ...(reason ? { reason } : {}),
      };
    },
  );
}
export async function recordFinalLoss(
  pool: Pool,
  input: FinalInput & {
    reason: string;
    scopeReductionQuantity?: string;
    scopeOperationExpectedVersion?: string;
  },
) {
  const reason = fieldText(input.reason, 1000);
  return textileCommand(
    pool,
    input,
    "RecordFinalLoss",
    {
      operationId: input.operationId,
      itemId: input.itemId,
      expectedVersion: input.expectedVersion,
      quantity: input.quantity,
      reason,
      scopeReductionQuantity: input.scopeReductionQuantity ?? null,
      scopeOperationExpectedVersion:
        input.scopeOperationExpectedVersion ?? null,
    },
    async (c) => {
      const { order, operation } = await lockOperation(c, input.operationId);
      checkVersion(operation.version, input.expectedVersion);
      if (
        !["IN_PROGRESS", "READY_FOR_DELIVERY", "DELIVERED"].includes(
          order.status,
        )
      )
        throw new DomainCommandError("ORDER_CLOSED");
      const id = await insertQuantityEvent(c, input, {
          orderId: order.id,
          operationId: operation.id,
          itemId: input.itemId,
          kind: "FINAL_LOSS",
          quantity: input.quantity,
          reason,
        }),
        ids = [id],
        versions: Record<string, string> = {
          [operation.id]: input.expectedVersion,
        };
      if (input.scopeReductionQuantity) {
        const first = (await operations(c, order.id))[0];
        if (!first) throw new DomainCommandError("OPERATION_NOT_FOUND");
        const expected =
          first.id === operation.id
            ? input.expectedVersion
            : input.scopeOperationExpectedVersion;
        if (!expected)
          throw new DomainCommandError("EXPECTED_VERSION_REQUIRED");
        versions[first.id] = expected;
        ids.push(
          await insertQuantityEvent(c, input, {
            orderId: order.id,
            operationId: first.id,
            itemId: input.itemId,
            kind: "SCOPE_REDUCTION",
            quantity: input.scopeReductionQuantity,
            reason,
          }),
        );
      }
      await validateOrderQuantities(c, order.id);
      await touch(c, order.id, versions);
      return {
        entityId: id,
        orderId: order.id,
        kind: "production_quantity_event",
        after: {
          kind: "FINAL_LOSS",
          eventIds: ids,
          quantity: input.quantity,
          scopeReductionQuantity: input.scopeReductionQuantity ?? null,
        },
        reason,
      };
    },
  );
}
export type ReduceScopeInput = TextileIdentity & {
  orderId: string;
  itemId: string;
  expectedVersion: string;
  quantity: string;
  reason: string;
};
async function reduction(
  pool: Pool,
  input: ReduceScopeInput,
  name: TextileCommand,
) {
  const reason = fieldText(input.reason, 1000);
  return textileCommand(
    pool,
    input,
    name,
    {
      orderId: input.orderId,
      itemId: input.itemId,
      expectedVersion: input.expectedVersion,
      quantity: input.quantity,
      reason,
    },
    async (c) => {
      const order = await lockOrder(c, input.orderId);
      if (
        !["READY", "IN_PROGRESS", "ON_HOLD", "READY_FOR_DELIVERY"].includes(
          order.status,
        )
      )
        throw new DomainCommandError("INVALID_ORDER_TRANSITION");
      const first = (await operations(c, order.id))[0];
      if (!first) throw new DomainCommandError("OPERATION_NOT_FOUND");
      checkVersion(first.version, input.expectedVersion);
      const id = await insertQuantityEvent(c, input, {
        orderId: order.id,
        operationId: first.id,
        itemId: input.itemId,
        kind: "SCOPE_REDUCTION",
        quantity: input.quantity,
        reason,
      });
      await validateOrderQuantities(c, order.id);
      await touch(c, order.id, { [first.id]: input.expectedVersion });
      return {
        entityId: id,
        orderId: order.id,
        kind: "production_quantity_event",
        after: {
          kind: "SCOPE_REDUCTION",
          quantity: input.quantity,
          itemId: input.itemId,
        },
        reason,
      };
    },
  );
}
export function reduceScope(pool: Pool, input: ReduceScopeInput) {
  return reduction(pool, input, "ReduceScope");
}
export function reduceProductionScope(pool: Pool, input: ReduceScopeInput) {
  return reduction(pool, input, "ReduceProductionScope");
}
type Replacement = {
  itemId: string;
  operationId: string;
  kind: Exclude<QuantityKind, "COMPENSATION">;
  quantity: string;
};
export type CompensateQuantityInput = TextileIdentity & {
  orderId: string;
  compensations: { originalEventId: string; quantity: string }[];
  replacements?: Replacement[];
  operationVersions: Record<string, string>;
  reason: string;
  deliveryCorrectionEvidence?: string;
};
export async function compensateQuantity(
  pool: Pool,
  input: CompensateQuantityInput,
) {
  const reason = fieldText(input.reason, 1000);
  const deliveryEvidence = input.deliveryCorrectionEvidence
    ? fieldText(input.deliveryCorrectionEvidence, 1000)
    : null;
  if (!input.compensations.length)
    throw new DomainCommandError("COMPENSATION_ORIGIN_REQUIRED");
  const replacements = input.replacements ?? [];
  for (const value of replacements)
    if (
      ![
        "GOOD",
        "LOSS",
        "REWORK_OPEN",
        "REWORK_PASS",
        "REWORK_RESOLVE",
        "FINAL_LOSS",
        "DELIVERY",
        "SCOPE_REDUCTION",
      ].includes(value.kind)
    )
      throw new DomainCommandError("INVALID_QUANTITY_KIND");
  return textileCommand(
    pool,
    input,
    "CompensateQuantity",
    {
      orderId: input.orderId,
      compensations: input.compensations,
      replacements,
      operationVersions: input.operationVersions,
      reason,
      deliveryCorrectionEvidence: deliveryEvidence,
    },
    async (c) => {
      const order = await lockOrder(c, input.orderId),
        ids: string[] = [],
        affected = new Set<string>(),
        correctedDeliveries = new Set<string>();
      for (const correction of input.compensations) {
        fieldId(correction.originalEventId);
        const original = (
          await c.query<{
            id: string;
            item_id: string;
            operation_id: string;
            kind: QuantityKind;
          }>(
            "SELECT id,item_id,operation_id,kind FROM app.production_quantity_events WHERE id=$1 AND order_id=$2",
            [correction.originalEventId, order.id],
          )
        ).rows[0];
        if (!original || original.kind === "COMPENSATION")
          throw new DomainCommandError("INVALID_COMPENSATION_ORIGIN");
        if (original.kind === "DELIVERY" && !deliveryEvidence)
          throw new DomainCommandError(
            "DELIVERY_RECORD_ERROR_EVIDENCE_REQUIRED",
          );
        if (original.kind === "DELIVERY")
          correctedDeliveries.add(
            `${original.operation_id}:${original.item_id}`,
          );
        affected.add(original.operation_id);
        ids.push(
          await insertQuantityEvent(c, input, {
            orderId: order.id,
            operationId: original.operation_id,
            itemId: original.item_id,
            kind: "COMPENSATION",
            quantity: correction.quantity,
            originalEventId: original.id,
            reason:
              original.kind === "DELIVERY"
                ? fieldText(
                    `${reason}\nEvidência do erro de registro: ${deliveryEvidence}`,
                    1000,
                  )
                : reason,
          }),
        );
      }
      for (const value of replacements) {
        fieldId(value.operationId);
        fieldId(value.itemId);
        if (value.kind === "DELIVERY") {
          if (!deliveryEvidence)
            throw new DomainCommandError(
              "DELIVERY_RECORD_ERROR_EVIDENCE_REQUIRED",
            );
          if (!correctedDeliveries.has(`${value.operationId}:${value.itemId}`))
            throw new DomainCommandError("INVALID_COMPENSATION_ORIGIN");
          if (order.status === "CANCELLED")
            throw new DomainCommandError("ORDER_CLOSED");
        }
        affected.add(value.operationId);
        ids.push(
          await insertQuantityEvent(c, input, {
            ...value,
            orderId: order.id,
            reason,
          }),
        );
      }
      const versions: Record<string, string> = {};
      for (const opId of affected) {
        const expected = input.operationVersions[opId];
        if (!expected)
          throw new DomainCommandError("EXPECTED_VERSION_REQUIRED");
        versions[opId] = expected;
      }
      await validateOrderQuantities(c, order.id);
      await touch(c, order.id, versions);
      const entityId = ids[0];
      if (!entityId)
        throw new DomainCommandError("COMPENSATION_ORIGIN_REQUIRED");
      return {
        entityId,
        orderId: order.id,
        kind: "production_quantity_event",
        after: {
          eventIds: ids,
          compensations: input.compensations,
          replacements,
          deliveryCorrectionEvidence: deliveryEvidence,
        },
        reason,
      };
    },
  );
}
type OrderTransition = TextileIdentity & {
  orderId: string;
  expectedVersion: string;
};
export async function markReadyForDelivery(pool: Pool, input: OrderTransition) {
  return textileCommand(
    pool,
    input,
    "MarkReadyForDelivery",
    { orderId: input.orderId, expectedVersion: input.expectedVersion },
    async (c) => {
      const o = await lockOrder(c, input.orderId);
      checkVersion(o.version, input.expectedVersion);
      if (o.status !== "IN_PROGRESS")
        throw new DomainCommandError("INVALID_ORDER_TRANSITION");
      await validateOrderQuantities(c, o.id, "READY_FOR_DELIVERY");
      await c.query(
        "UPDATE app.production_orders SET status='READY_FOR_DELIVERY',ready_for_delivery_at=statement_timestamp(),version=version+1 WHERE id=$1",
        [o.id],
      );
      return {
        entityId: o.id,
        orderId: o.id,
        kind: "production_order",
        after: { status: "READY_FOR_DELIVERY" },
      };
    },
  );
}
export async function deliverOrder(pool: Pool, input: OrderTransition) {
  return textileCommand(
    pool,
    input,
    "DeliverOrder",
    { orderId: input.orderId, expectedVersion: input.expectedVersion },
    async (c) => {
      const o = await lockOrder(c, input.orderId);
      checkVersion(o.version, input.expectedVersion);
      if (o.status !== "READY_FOR_DELIVERY")
        throw new DomainCommandError("INVALID_ORDER_TRANSITION");
      await validateOrderQuantities(c, o.id, "DELIVERED");
      await c.query(
        "UPDATE app.production_orders SET status='DELIVERED',delivered_at=statement_timestamp(),version=version+1 WHERE id=$1",
        [o.id],
      );
      return {
        entityId: o.id,
        orderId: o.id,
        kind: "production_order",
        after: { status: "DELIVERED" },
      };
    },
  );
}
export async function cancelProductionOrder(
  pool: Pool,
  input: OrderTransition & { reason: string },
) {
  const reason = fieldText(input.reason, 1000);
  return textileCommand(
    pool,
    input,
    "CancelProductionOrder",
    { orderId: input.orderId, expectedVersion: input.expectedVersion, reason },
    async (c) => {
      const o = await lockOrder(c, input.orderId);
      checkVersion(o.version, input.expectedVersion);
      if (["DELIVERED", "CANCELLED"].includes(o.status))
        throw new DomainCommandError("ORDER_CLOSED");
      await c.query(
        "UPDATE app.production_orders SET status='CANCELLED',cancelled_at=statement_timestamp(),version=version+1 WHERE id=$1",
        [o.id],
      );
      return {
        entityId: o.id,
        orderId: o.id,
        kind: "production_order",
        before: { status: o.status },
        after: { status: "CANCELLED" },
        reason,
      };
    },
  );
}
