import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { checkVersion, fieldText } from "./field-commands";
import {
  textileCommand,
  lockOperation,
  quantity,
  type TextileIdentity,
  type TextileCommand,
  type ItemRow,
  itemColumns,
} from "./textile-commands";
import {
  readOperationBalances,
  assertOperationBalances,
} from "./textile-balances";
export type ProcessingKind =
  "GOOD" | "LOSS" | "REWORK_OPEN" | "REWORK_PASS" | "REWORK_RESOLVE";
export type QuantityKind =
  | ProcessingKind
  | "FINAL_LOSS"
  | "DELIVERY"
  | "SCOPE_REDUCTION"
  | "COMPENSATION";
export type RecordQuantityInput = TextileIdentity & {
  operationId: string;
  itemId: string;
  expectedVersion: string;
  quantity: string;
  reason?: string;
};
export async function insertQuantityEvent(
  c: PoolClient,
  input: TextileIdentity,
  value: {
    orderId: string;
    operationId: string;
    itemId: string;
    kind: QuantityKind;
    quantity: string;
    originalEventId?: string;
    reason?: string;
  },
): Promise<string> {
  const item = (
    await c.query<ItemRow>(
      `SELECT ${itemColumns} FROM app.production_items WHERE id=$1 AND order_id=$2`,
      [value.itemId, value.orderId],
    )
  ).rows[0];
  if (!item) throw new DomainCommandError("ITEM_NOT_FOUND");
  const amount = quantity(value.quantity, item.unit, item.quantity_scale),
    id = randomUUID();
  await c.query(
    "INSERT INTO app.production_quantity_events(id,organization_id,provenance_source,correlation_id,client_operation_id,order_id,item_id,operation_id,unit,kind,quantity,occurred_at,original_event_id,reason) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,$10,statement_timestamp(),$11,$12)",
    [
      id,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      value.orderId,
      item.id,
      value.operationId,
      item.unit,
      value.kind,
      amount,
      value.originalEventId ?? null,
      value.reason ?? null,
    ],
  );
  return id;
}
async function recordProcessing(
  pool: Pool,
  input: RecordQuantityInput,
  kind: ProcessingKind,
  name: TextileCommand,
) {
  const reason = input.reason ? fieldText(input.reason, 1000) : null;
  return textileCommand(
    pool,
    input,
    name,
    {
      operationId: input.operationId,
      itemId: input.itemId,
      expectedVersion: input.expectedVersion,
      quantity: input.quantity,
      kind,
      reason,
    },
    async (c) => {
      const { order, operation } = await lockOperation(c, input.operationId);
      checkVersion(operation.version, input.expectedVersion);
      if (order.status !== "IN_PROGRESS" || operation.status !== "IN_PROGRESS")
        throw new DomainCommandError("INVALID_QUANTITY_OPERATION");
      const id = await insertQuantityEvent(c, input, {
        orderId: order.id,
        operationId: operation.id,
        itemId: input.itemId,
        kind,
        quantity: input.quantity,
        ...(reason ? { reason } : {}),
      });
      assertOperationBalances(await readOperationBalances(c, operation.id));
      await c.query(
        "UPDATE app.production_operations SET version=version+1 WHERE id=$1",
        [operation.id],
      );
      return {
        entityId: id,
        orderId: order.id,
        kind: "production_quantity_event",
        after: {
          operationId: operation.id,
          itemId: input.itemId,
          kind,
          quantity: input.quantity,
        },
        ...(reason ? { reason } : {}),
      };
    },
    true,
  );
}
export function recordQuantity(
  pool: Pool,
  input: RecordQuantityInput & { kind: ProcessingKind },
) {
  if (
    !["GOOD", "LOSS", "REWORK_OPEN", "REWORK_PASS", "REWORK_RESOLVE"].includes(
      input.kind,
    )
  )
    throw new DomainCommandError("INVALID_QUANTITY_KIND");
  return recordProcessing(pool, input, input.kind, "RecordQuantity");
}
export function recordGood(pool: Pool, input: RecordQuantityInput) {
  return recordProcessing(pool, input, "GOOD", "RecordGood");
}
export function recordLoss(pool: Pool, input: RecordQuantityInput) {
  return recordProcessing(pool, input, "LOSS", "RecordLoss");
}
export function openRework(pool: Pool, input: RecordQuantityInput) {
  return recordProcessing(pool, input, "REWORK_OPEN", "OpenRework");
}
export function recordReworkPass(pool: Pool, input: RecordQuantityInput) {
  return recordProcessing(pool, input, "REWORK_PASS", "RecordReworkPass");
}
export function resolveRework(pool: Pool, input: RecordQuantityInput) {
  return recordProcessing(pool, input, "REWORK_RESOLVE", "ResolveRework");
}
