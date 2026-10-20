import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";
import { validateQuantity, parseDecimal } from "../finance/money";
import {
  fieldId,
  fieldText,
  fieldRole,
  checkVersion,
  type FieldIdentity,
} from "./field-commands";

export type TextileIdentity = FieldIdentity;
export type TextileResult = {
  entityId: string;
  orderId: string;
  replayed: boolean;
};
export type OrderStatus =
  | "DRAFT"
  | "READY"
  | "IN_PROGRESS"
  | "ON_HOLD"
  | "READY_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";
export type OrderRow = {
  id: string;
  version: string;
  customer_id: string;
  public_number: string;
  title: string;
  status: OrderStatus;
  due_date: string;
  template_version: string;
  started_at: Date | null;
};
export type OperationRow = {
  id: string;
  order_id: string;
  version: string;
  sequence_no: number;
  name: string;
  required: boolean;
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "SKIPPED";
  responsible_membership_id: string | null;
  external_executor_label: string | null;
};
export type ItemRow = {
  id: string;
  order_id: string;
  version: string;
  position: number;
  description: string;
  unit: string;
  quantity_scale: number;
  planned_quantity: string;
};
export const orderColumns =
  "id,version,customer_id,public_number,title,status,due_date::text,template_version,started_at";
export const operationColumns =
  "id,order_id,version,sequence_no,name,required,status,responsible_membership_id,external_executor_label";
export const itemColumns =
  "id,order_id,version,position,description,unit,quantity_scale,planned_quantity::text";
export type TextileCommand =
  | "CreateProductionOrder"
  | "AddProductionItem"
  | "EditDraftProductionItem"
  | "ReleaseProductionOrder"
  | "AssignOperation"
  | "ConvertRequest"
  | "ConvertAcceptedQuote"
  | "StartProductionOrder"
  | "HoldProductionOrder"
  | "StartOperation"
  | "CompleteOperation"
  | "SkipOperation"
  | "RecordQuantity"
  | "RecordGood"
  | "RecordLoss"
  | "OpenRework"
  | "RecordReworkPass"
  | "ResolveRework"
  | "CompensateQuantity"
  | "RecordFinalLoss"
  | "ReduceProductionScope"
  | "ReduceScope"
  | "RecordDelivery"
  | "MarkReadyForDelivery"
  | "DeliverOrder"
  | "CancelProductionOrder"
  | "ReserveUpload"
  | "ReplaceObject"
  | "AttachReservedObject"
  | "FinalizeUpload"
  | "RejectUpload";
export type TextileEffect = {
  entityId: string;
  orderId: string;
  kind: string;
  after: Record<string, unknown>;
  before?: Record<string, unknown>;
  reason?: string;
  auditId?: string;
  auditKind?: string;
};
export async function textileCommand(
  pool: Pool,
  input: TextileIdentity,
  name: TextileCommand,
  payload: Record<string, unknown>,
  work: (c: PoolClient) => Promise<TextileEffect>,
  worker = false,
): Promise<TextileResult> {
  fieldId(input.clientOperationId);
  fieldId(input.correlationId);
  for (const [key, value] of Object.entries(payload))
    if (key.endsWith("Id") && value !== null && value !== undefined) {
      if (typeof value !== "string")
        throw new DomainCommandError("INVALID_ID_FORMAT");
      fieldId(value);
    }
  const hash = hashCommandRequest({ command: name, ...payload });
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: name,
    },
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      const role = await fieldRole(c);
      if (
        !(
          worker ? ["OWNER", "MANAGER", "WORKER"] : ["OWNER", "MANAGER"]
        ).includes(role)
      )
        throw new DomainCommandError("FORBIDDEN");
      const prior = (
        await c.query<{ request_hash: Buffer; result_ids: string[] }>(
          "SELECT request_hash,result_ids FROM app_private.lookup_command_result($1)",
          [input.clientOperationId],
        )
      ).rows[0];
      if (prior) {
        if (!prior.request_hash.equals(hash))
          throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
        const [entityId, orderId] = prior.result_ids;
        if (!entityId || !orderId)
          throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
        return { entityId, orderId, replayed: true };
      }
      const r = await work(c);
      const policy = (
        await c.query<{ id: string }>(
          "SELECT app_private.field_retention_policy('AUDIT') AS id",
        )
      ).rows[0]?.id;
      if (!policy) throw new DomainCommandError("AUDIT_POLICY_NOT_FOUND");
      await c.query(
        "SELECT app_private.append_audit($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10)",
        [
          randomUUID(),
          r.auditKind ?? r.kind,
          r.auditId ?? r.entityId,
          `textile.${name}`,
          r.before ? JSON.stringify(r.before) : null,
          JSON.stringify(r.after),
          r.reason ?? null,
          policy,
          input.correlationId,
          input.clientOperationId,
        ],
      );
      await c.query(
        "SELECT app_private.record_command_result($1,$2,$3,$4,$5::uuid[],$6)",
        [
          randomUUID(),
          input.clientOperationId,
          hash,
          r.kind,
          [r.entityId, r.orderId],
          input.correlationId,
        ],
      );
      return { entityId: r.entityId, orderId: r.orderId, replayed: false };
    },
  );
}
export async function lockOrder(c: PoolClient, id: string): Promise<OrderRow> {
  const r = (
    await c.query<OrderRow>(
      `SELECT ${orderColumns} FROM app.production_orders WHERE id=$1 FOR UPDATE`,
      [id],
    )
  ).rows[0];
  if (!r) throw new DomainCommandError("ORDER_NOT_FOUND");
  return r;
}
export async function lockOperation(c: PoolClient, id: string) {
  const first = (
    await c.query<{ order_id: string }>(
      "SELECT order_id FROM app.production_operations WHERE id=$1",
      [id],
    )
  ).rows[0];
  if (!first) throw new DomainCommandError("OPERATION_NOT_FOUND");
  const order = await lockOrder(c, first.order_id);
  const operation = (
    await c.query<OperationRow>(
      `SELECT ${operationColumns} FROM app.production_operations WHERE id=$1`,
      [id],
    )
  ).rows[0];
  if (!operation) throw new DomainCommandError("OPERATION_NOT_FOUND");
  return { order, operation };
}
export function openOrder(order: OrderRow) {
  if (["CANCELLED", "DELIVERED"].includes(order.status))
    throw new DomainCommandError("ORDER_CLOSED");
}
export function quantity(value: string, unit: string, scale: number): string {
  validateQuantity(value, unit, scale);
  const p = parseDecimal(value);
  if (p.raw <= 0n || p.raw * 10n ** BigInt(6 - p.scale) >= 10n ** 18n)
    throw new DomainCommandError("INVALID_QUANTITY");
  return value;
}
export function civilDate(value: string): string {
  if (
    !/^\d{4}-\d{2}-\d{2}$/u.test(value) ||
    !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
  )
    throw new DomainCommandError("INVALID_DUE_DATE");
  return value;
}
export type ProductionItemInput = {
  position: number;
  description: string;
  unit: string;
  quantityScale: number;
  plannedQuantity: string;
};
export type ProductionOperationInput = {
  sequenceNo: number;
  name: string;
  required: boolean;
  externalExecutorLabel?: string;
  responsibleMembershipId?: string;
};
export type CreateProductionOrderInput = TextileIdentity & {
  customerId: string;
  title: string;
  dueDate: string;
  templateVersion: string;
  items: ProductionItemInput[];
  operations: ProductionOperationInput[];
};
function itemValue(item: ProductionItemInput) {
  if (!Number.isSafeInteger(item.position) || item.position < 1)
    throw new DomainCommandError("INVALID_ITEM_POSITION");
  return {
    ...item,
    description: fieldText(item.description, 10000),
    unit: fieldText(item.unit, 200),
    plannedQuantity: quantity(
      item.plannedQuantity,
      item.unit,
      item.quantityScale,
    ),
  };
}
async function activeResponsible(c: PoolClient, id: string) {
  fieldId(id);
  if (
    !(
      await c.query(
        "SELECT id FROM app.memberships WHERE id=$1 AND status='ACTIVE'",
        [id],
      )
    ).rowCount
  )
    throw new DomainCommandError("RESPONSIBLE_NOT_ACTIVE");
}
export async function insertProductionItem(
  c: PoolClient,
  input: TextileIdentity,
  orderId: string,
  item: ProductionItemInput,
): Promise<string> {
  const i = itemValue(item),
    id = randomUUID();
  await c.query(
    "INSERT INTO app.production_items(id,organization_id,provenance_source,correlation_id,client_operation_id,order_id,position,description,unit,quantity_scale,planned_quantity) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,$10)",
    [
      id,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      orderId,
      i.position,
      i.description,
      i.unit,
      i.quantityScale,
      i.plannedQuantity,
    ],
  );
  return id;
}
export async function insertProductionOrder(
  c: PoolClient,
  input: CreateProductionOrderInput,
  sourceRequestId: string | null = null,
  id: string = randomUUID(),
  recurrenceOccurrenceId: string | null = null,
): Promise<string> {
  if (input.items.length < 1 || input.operations.length < 1)
    throw new DomainCommandError("ITEMS_OPERATIONS_REQUIRED");
  const org = (
    await c.query<{ textile_enabled: boolean }>(
      "SELECT textile_enabled FROM app.organizations WHERE id=app_private.context_org()",
    )
  ).rows[0];
  if (!org?.textile_enabled) throw new DomainCommandError("TEXTILE_DISABLED");
  if (
    !(
      await c.query(
        "SELECT id FROM app.customers WHERE id=$1 AND status='ACTIVE'",
        [input.customerId],
      )
    ).rowCount
  )
    throw new DomainCommandError("CUSTOMER_NOT_FOUND");
  await c.query(
    recurrenceOccurrenceId === null
      ? "INSERT INTO app.production_orders(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number,title,status,due_date,template_version,source_request_id) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,'DRAFT',$8,$9,$10)"
      : "INSERT INTO app.production_orders(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number,title,status,due_date,template_version,source_request_id,recurrence_occurrence_id) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,'DRAFT',$8,$9,$10,$11)",
    [
      id,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      input.customerId,
      `OP-${id}`,
      fieldText(input.title, 200),
      civilDate(input.dueDate),
      fieldText(input.templateVersion, 128),
      sourceRequestId,
      ...(recurrenceOccurrenceId === null ? [] : [recurrenceOccurrenceId]),
    ],
  );
  for (const item of input.items)
    await insertProductionItem(c, input, id, item);
  for (const op of input.operations) {
    if (
      !Number.isSafeInteger(op.sequenceNo) ||
      op.sequenceNo < 1 ||
      typeof op.required !== "boolean"
    )
      throw new DomainCommandError("INVALID_OPERATION");
    if (op.responsibleMembershipId)
      await activeResponsible(c, op.responsibleMembershipId);
    await c.query(
      "INSERT INTO app.production_operations(id,organization_id,provenance_source,correlation_id,client_operation_id,order_id,sequence_no,name,required,status,responsible_membership_id,external_executor_label) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,'PENDING',$9,$10)",
      [
        randomUUID(),
        input.organizationId,
        input.correlationId,
        input.clientOperationId,
        id,
        op.sequenceNo,
        fieldText(op.name, 200),
        op.required,
        op.responsibleMembershipId ?? null,
        op.externalExecutorLabel
          ? fieldText(op.externalExecutorLabel, 256)
          : null,
      ],
    );
  }
  return id;
}
export async function createProductionOrder(
  pool: Pool,
  input: CreateProductionOrderInput,
): Promise<TextileResult> {
  return textileCommand(
    pool,
    input,
    "CreateProductionOrder",
    {
      customerId: input.customerId,
      title: input.title,
      dueDate: input.dueDate,
      templateVersion: input.templateVersion,
      items: input.items,
      operations: input.operations,
    },
    async (c) => {
      const id = await insertProductionOrder(c, input);
      return {
        entityId: id,
        orderId: id,
        kind: "production_order",
        after: {
          status: "DRAFT",
          items: input.items.length,
          operations: input.operations.length,
        },
      };
    },
  );
}
export async function addProductionItem(
  pool: Pool,
  input: TextileIdentity &
    ProductionItemInput & { orderId: string; expectedVersion: string },
) {
  const item = itemValue(input);
  return textileCommand(
    pool,
    input,
    "AddProductionItem",
    {
      orderId: input.orderId,
      expectedVersion: input.expectedVersion,
      item: {
        position: item.position,
        description: item.description,
        unit: item.unit,
        quantityScale: item.quantityScale,
        plannedQuantity: item.plannedQuantity,
      },
    },
    async (c) => {
      const o = await lockOrder(c, input.orderId);
      checkVersion(o.version, input.expectedVersion);
      if (o.status !== "DRAFT")
        throw new DomainCommandError("SEALED_PRODUCTION_ORDER");
      const id = await insertProductionItem(c, input, o.id, item);
      return {
        entityId: id,
        orderId: o.id,
        kind: "production_item",
        after: { position: item.position },
      };
    },
  );
}
export async function editDraftProductionItem(
  pool: Pool,
  input: TextileIdentity &
    ProductionItemInput & { itemId: string; expectedVersion: string },
) {
  const item = itemValue(input);
  return textileCommand(
    pool,
    input,
    "EditDraftProductionItem",
    {
      itemId: input.itemId,
      expectedVersion: input.expectedVersion,
      position: item.position,
      description: item.description,
      unit: item.unit,
      quantityScale: item.quantityScale,
      plannedQuantity: item.plannedQuantity,
    },
    async (c) => {
      const prior = (
        await c.query<ItemRow>(
          `SELECT ${itemColumns} FROM app.production_items WHERE id=$1`,
          [input.itemId],
        )
      ).rows[0];
      if (!prior) throw new DomainCommandError("ITEM_NOT_FOUND");
      const o = await lockOrder(c, prior.order_id);
      checkVersion(prior.version, input.expectedVersion);
      if (o.status !== "DRAFT")
        throw new DomainCommandError("SEALED_PRODUCTION_ORDER");
      await c.query(
        "UPDATE app.production_items SET position=$2,description=$3,unit=$4,quantity_scale=$5,planned_quantity=$6,version=version+1 WHERE id=$1",
        [
          prior.id,
          item.position,
          item.description,
          item.unit,
          item.quantityScale,
          item.plannedQuantity,
        ],
      );
      return {
        entityId: prior.id,
        orderId: o.id,
        kind: "production_item",
        after: { plannedQuantity: item.plannedQuantity },
      };
    },
  );
}
export async function releaseProductionOrder(
  pool: Pool,
  input: TextileIdentity & { orderId: string; expectedVersion: string },
) {
  return textileCommand(
    pool,
    input,
    "ReleaseProductionOrder",
    { orderId: input.orderId, expectedVersion: input.expectedVersion },
    async (c) => {
      const o = await lockOrder(c, input.orderId);
      checkVersion(o.version, input.expectedVersion);
      if (o.status !== "DRAFT")
        throw new DomainCommandError("INVALID_ORDER_TRANSITION");
      const counts = (
        await c.query<{ items: string; operations: string }>(
          "SELECT(SELECT count(*) FROM app.production_items WHERE order_id=$1) AS items,(SELECT count(*) FROM app.production_operations WHERE order_id=$1) AS operations",
          [o.id],
        )
      ).rows[0];
      if (
        !counts ||
        BigInt(counts.items) < 1n ||
        BigInt(counts.operations) < 1n
      )
        throw new DomainCommandError("ITEMS_OPERATIONS_REQUIRED");
      await c.query(
        "UPDATE app.production_orders SET status='READY',ready_at=transaction_timestamp(),version=version+1 WHERE id=$1",
        [o.id],
      );
      return {
        entityId: o.id,
        orderId: o.id,
        kind: "production_order",
        after: { status: "READY" },
      };
    },
  );
}
export async function assignOperation(
  pool: Pool,
  input: TextileIdentity & {
    operationId: string;
    membershipId: string;
    expectedVersion: string;
  },
) {
  return textileCommand(
    pool,
    input,
    "AssignOperation",
    {
      operationId: input.operationId,
      membershipId: input.membershipId,
      expectedVersion: input.expectedVersion,
    },
    async (c) => {
      const { order, operation } = await lockOperation(c, input.operationId);
      openOrder(order);
      checkVersion(operation.version, input.expectedVersion);
      await activeResponsible(c, input.membershipId);
      await c.query(
        "UPDATE app.production_operations SET responsible_membership_id=$2,version=version+1 WHERE id=$1",
        [operation.id, input.membershipId],
      );
      return {
        entityId: operation.id,
        orderId: order.id,
        kind: "production_operation",
        before: {
          responsibleMembershipId: operation.responsible_membership_id,
        },
        after: { responsibleMembershipId: input.membershipId },
      };
    },
  );
}
