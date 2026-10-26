import "server-only";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { textileQuery, type TextileQuery } from "./textile-queries";
export type OperationBalance = {
  item_id: string;
  unit: string;
  input_quantity: string;
  good_quantity: string;
  loss_quantity: string;
  pending_quantity: string;
  rework_pass_quantity: string;
  previous_closed: boolean;
};
export type ItemBalance = {
  organization_id: string;
  order_id: string;
  item_id: string;
  position: number;
  unit: string;
  quantity_scale: number;
  planned_quantity: string;
  agreed_quantity: string;
  final_operation_id: string | null;
  operation_good_quantity: string;
  final_loss_quantity: string;
  final_good_quantity: string;
  delivered_quantity: string;
  ready_quantity: string;
  processing_loss_quantity: string;
};
/** Exact six-decimal internal arithmetic. Numeric database transport never uses Number. */
export function quantityUnits(value: string): bigint {
  if (!/^-?[0-9]+(?:\.[0-9]{1,6})?$/u.test(value))
    throw new DomainCommandError("INVALID_QUANTITY_BALANCE");
  const negative = value.startsWith("-"),
    [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
  return (
    (negative ? -1n : 1n) *
    (BigInt(whole ?? "0") * 1000000n + BigInt(fraction.padEnd(6, "0")))
  );
}
/** Exact decimal transport for derived advisory quantities; no rounding. */
export function quantityText(units: bigint): string {
  const negative = units < 0n,
    absolute = negative ? -units : units;
  return (
    (negative ? "-" : "") +
    (absolute / 1000000n).toString() +
    "." +
    (absolute % 1000000n).toString().padStart(6, "0")
  );
}
export async function readOperationBalances(
  c: PoolClient,
  operationId: string,
): Promise<OperationBalance[]> {
  return (
    await c.query<OperationBalance>(
      "SELECT item_id,unit,input_quantity::text,good_quantity::text,loss_quantity::text,pending_quantity::text,rework_pass_quantity::text,previous_closed FROM app_private.textile_operation_balances($1)",
      [operationId],
    )
  ).rows;
}
export function assertOperationBalances(
  rows: OperationBalance[],
  completed = false,
): void {
  if (!rows.length) throw new DomainCommandError("OPERATION_NOT_FOUND");
  for (const b of rows) {
    const input = quantityUnits(b.input_quantity),
      good = quantityUnits(b.good_quantity),
      loss = quantityUnits(b.loss_quantity),
      pending = quantityUnits(b.pending_quantity);
    if (
      input < 0n ||
      good < 0n ||
      loss < 0n ||
      pending < 0n ||
      good + loss + pending > input ||
      quantityUnits(b.rework_pass_quantity) < 0n
    )
      throw new DomainCommandError("TEXTILE_CONSERVATION");
    if (completed && (pending !== 0n || good + loss !== input))
      throw new DomainCommandError("OPERATION_NOT_BALANCED");
  }
}
export async function readItemBalances(
  c: PoolClient,
  orderId: string,
): Promise<ItemBalance[]> {
  return (
    await c.query<ItemBalance>(
      "SELECT * FROM app_read.production_item_balances WHERE order_id=$1 ORDER BY position,item_id",
      [orderId],
    )
  ).rows;
}
export async function operationBalance(
  pool: Pool,
  input: TextileQuery & { operationId: string },
) {
  return textileQuery(pool, input, "OperationBalance", (c) =>
    readOperationBalances(c, input.operationId),
  );
}
export async function itemOperationBalances(
  pool: Pool,
  input: TextileQuery & { orderId: string },
) {
  return textileQuery(
    pool,
    input,
    "ItemOperationBalances",
    async (c) =>
      (
        await c.query<OperationBalance & { operation_id: string }>(
          "SELECT p.id AS operation_id,b.item_id,b.unit,b.input_quantity::text,b.good_quantity::text,b.loss_quantity::text,b.pending_quantity::text,b.rework_pass_quantity::text,b.previous_closed FROM app.production_operations p CROSS JOIN LATERAL app_private.textile_operation_balances(p.id) b WHERE p.order_id=$1 ORDER BY p.sequence_no,b.item_id",
          [input.orderId],
        )
      ).rows,
  );
}
export async function itemBalances(
  pool: Pool,
  input: TextileQuery & { orderId: string },
) {
  return textileQuery(pool, input, "ItemBalances", async (c) => {
    const r = await c.query<{ allowed: boolean }>(
      "SELECT app_private.field_management() AS allowed",
    );
    if (!r.rows[0]?.allowed) throw new DomainCommandError("FORBIDDEN");
    return readItemBalances(c, input.orderId);
  });
}
export const readyByItem = itemBalances;
