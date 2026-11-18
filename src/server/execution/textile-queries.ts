import "server-only";
import type { Pool, PoolClient } from "pg";
import { withTransactionContext } from "../db/transaction-context";
import { DomainCommandError } from "../access/organization-commands";
import { fieldRole, fieldId } from "./field-commands";
import {
  orderColumns,
  itemColumns,
  operationColumns,
  type OrderRow,
  type ItemRow,
  type OperationRow,
} from "./textile-commands";
export type TextileQuery = { organizationId: string; verifiedUserId: string };
export function textileQuery<T>(
  pool: Pool,
  input: TextileQuery,
  name: string,
  work: (c: PoolClient) => Promise<T>,
) {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: name,
    },
    work,
  );
}
export async function productionBoard(
  pool: Pool,
  input: TextileQuery & { limit?: number; offset?: number },
) {
  return textileQuery(pool, input, "ProductionBoard", async (c) => {
    if (!["OWNER", "MANAGER"].includes(await fieldRole(c)))
      throw new DomainCommandError("FORBIDDEN");
    return (
      await c.query<OrderRow>(
        `SELECT ${orderColumns} FROM app.production_orders ORDER BY due_date,id LIMIT $1 OFFSET $2`,
        [
          Math.max(1, Math.min(input.limit ?? 50, 100)),
          Math.max(0, input.offset ?? 0),
        ],
      )
    ).rows;
  });
}
export async function orderProgress(
  pool: Pool,
  input: TextileQuery & { orderId: string },
) {
  fieldId(input.orderId);
  return textileQuery(
    pool,
    input,
    "OrderProgress",
    async (c) =>
      (
        await c.query<OrderRow>(
          `SELECT ${orderColumns} FROM app.production_orders WHERE id=$1`,
          [input.orderId],
        )
      ).rows[0] ?? null,
  );
}
export async function productionItems(
  pool: Pool,
  input: TextileQuery & { orderId: string },
) {
  return textileQuery(
    pool,
    input,
    "OrderProgress",
    async (c) =>
      (
        await c.query<ItemRow>(
          `SELECT ${itemColumns} FROM app.production_items WHERE order_id=$1 ORDER BY position,id`,
          [input.orderId],
        )
      ).rows,
  );
}
export async function assignedOperations(
  pool: Pool,
  input: TextileQuery & { orderId?: string; limit?: number; offset?: number },
) {
  return textileQuery(
    pool,
    input,
    "AssignedOperations",
    async (c) =>
      (
        await c.query<OperationRow>(
          `SELECT ${operationColumns} FROM app.production_operations WHERE($1::uuid IS NULL OR order_id=$1) ORDER BY order_id,sequence_no,id LIMIT $2 OFFSET $3`,
          [
            input.orderId ?? null,
            Math.max(1, Math.min(input.limit ?? 100, 200)),
            Math.max(0, input.offset ?? 0),
          ],
        )
      ).rows,
  );
}
export async function operationDetail(
  pool: Pool,
  input: TextileQuery & { operationId: string },
) {
  return textileQuery(
    pool,
    input,
    "OperationBalance",
    async (c) =>
      (
        await c.query<OperationRow>(
          `SELECT ${operationColumns} FROM app.production_operations WHERE id=$1`,
          [input.operationId],
        )
      ).rows[0] ?? null,
  );
}
export async function textileCustomerContext(
  pool: Pool,
  input: TextileQuery & { orderId: string },
) {
  return textileQuery(
    pool,
    input,
    "AssignedCustomerContext",
    async (c) =>
      (
        await c.query<{ display_name: string }>(
          "SELECT c.display_name FROM app.customers c JOIN app.production_orders o ON o.organization_id=c.organization_id AND o.customer_id=c.id WHERE o.id=$1",
          [input.orderId],
        )
      ).rows[0] ?? null,
  );
}
export async function operationQueue(
  pool: Pool,
  input: TextileQuery & { orderId?: string },
) {
  return assignedOperations(pool, input);
}
export async function externalExecutionFollowup(
  pool: Pool,
  input: TextileQuery & { orderId: string },
) {
  return (await assignedOperations(pool, input)).filter(
    (o) => o.external_executor_label !== null,
  );
}
export async function textileAttachments(
  pool: Pool,
  input: TextileQuery & { orderId: string },
) {
  return textileQuery(
    pool,
    input,
    "OrderProgress",
    async (c) =>
      (
        await c.query<{
          id: string;
          version: string;
          status: string;
          purpose: string;
          operation_id: string | null;
          declared_mime: string;
        }>(
          "SELECT o.id,o.version,o.status,a.purpose,a.operation_id,o.declared_mime FROM app.stored_objects o JOIN(SELECT order_id,NULL::uuid AS operation_id,stored_object_id,organization_id,purpose FROM app.production_order_attachments UNION ALL SELECT p.order_id,p.id,a.stored_object_id,a.organization_id,a.purpose FROM app.production_operation_attachments a JOIN app.production_operations p ON p.organization_id=a.organization_id AND p.id=a.operation_id) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE a.order_id=$1 ORDER BY o.created_at,o.id",
          [input.orderId],
        )
      ).rows,
  );
}
export type QuantityHistoryRow = {
  id: string;
  item_id: string;
  operation_id: string;
  operation_version: string;
  operation_name: string;
  unit: string;
  kind: string;
  quantity: string;
  effective_quantity: string;
  original_event_id: string | null;
  reason: string | null;
  occurred_at: Date;
};
export async function quantityHistory(
  pool: Pool,
  input: TextileQuery & {
    orderId: string;
    deliveriesOnly?: boolean;
    limit?: number;
    offset?: number;
  },
) {
  return textileQuery(
    pool,
    input,
    input.deliveriesOnly ? "DeliveryHistory" : "ItemOperationBalances",
    async (c) =>
      (
        await c.query<QuantityHistoryRow>(
          "SELECT e.id,e.item_id,e.operation_id,p.version::text AS operation_version,p.name AS operation_name,e.unit,e.kind,e.quantity::text,(e.quantity-coalesce(x.q,0))::text AS effective_quantity,e.original_event_id,e.reason,e.occurred_at FROM app.production_quantity_events e JOIN app.production_operations p ON p.organization_id=e.organization_id AND p.id=e.operation_id LEFT JOIN LATERAL(SELECT sum(c.quantity) AS q FROM app.production_quantity_events c WHERE c.organization_id=e.organization_id AND c.original_event_id=e.id AND c.kind='COMPENSATION') x ON true WHERE e.order_id=$1 AND(NOT $2::boolean OR e.kind='DELIVERY') ORDER BY e.created_at DESC,e.id DESC LIMIT $3 OFFSET $4",
          [
            input.orderId,
            input.deliveriesOnly ?? false,
            Math.max(1, Math.min(input.limit ?? 50, 100)),
            Math.max(0, input.offset ?? 0),
          ],
        )
      ).rows,
  );
}
export function deliveryHistory(
  pool: Pool,
  input: TextileQuery & { orderId: string },
) {
  return quantityHistory(pool, { ...input, deliveriesOnly: true });
}
export async function quantityEventsByIds(
  pool: Pool,
  input: TextileQuery & { orderId: string; eventIds: string[] },
) {
  fieldId(input.orderId);
  if (!input.eventIds.length || input.eventIds.length > 100)
    throw new DomainCommandError("INVALID_COMPENSATION_ORIGIN");
  input.eventIds.forEach(fieldId);
  return textileQuery(pool, input, "ItemOperationBalances", async (c) => {
    const rows = (
      await c.query<{
        id: string;
        item_id: string;
        operation_id: string;
        kind: string;
      }>(
        "SELECT id,item_id,operation_id,kind FROM app.production_quantity_events WHERE order_id=$1 AND id=ANY($2::uuid[])",
        [input.orderId, input.eventIds],
      )
    ).rows;
    if (
      rows.length !== input.eventIds.length ||
      rows.some((e) => e.kind === "COMPENSATION")
    )
      throw new DomainCommandError("INVALID_COMPENSATION_ORIGIN");
    return rows;
  });
}

export async function operationForOrder(
  pool: Pool,
  input: TextileQuery & { orderId: string; operationId: string },
) {
  fieldId(input.orderId);
  fieldId(input.operationId);
  return textileQuery(
    pool,
    input,
    "AssignedOperations",
    async (c) =>
      (
        await c.query<OperationRow>(
          `SELECT ${operationColumns} FROM app.production_operations WHERE order_id=$1 AND id=$2`,
          [input.orderId, input.operationId],
        )
      ).rows[0] ?? null,
  );
}
