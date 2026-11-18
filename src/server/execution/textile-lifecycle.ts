import "server-only";
import type { Pool } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { checkVersion, fieldText } from "./field-commands";
import {
  textileCommand,
  lockOrder,
  lockOperation,
  type TextileIdentity,
} from "./textile-commands";
import {
  readOperationBalances,
  assertOperationBalances,
} from "./textile-balances";
type OrderTransition = TextileIdentity & {
  orderId: string;
  expectedVersion: string;
};
export async function startProductionOrder(pool: Pool, input: OrderTransition) {
  return textileCommand(
    pool,
    input,
    "StartProductionOrder",
    { orderId: input.orderId, expectedVersion: input.expectedVersion },
    async (c) => {
      const o = await lockOrder(c, input.orderId);
      checkVersion(o.version, input.expectedVersion);
      if (!["READY", "ON_HOLD"].includes(o.status))
        throw new DomainCommandError("INVALID_ORDER_TRANSITION");
      await c.query(
        "UPDATE app.production_orders SET status='IN_PROGRESS',started_at=coalesce(started_at,statement_timestamp()),version=version+1 WHERE id=$1",
        [o.id],
      );
      return {
        entityId: o.id,
        orderId: o.id,
        kind: "production_order",
        before: { status: o.status },
        after: { status: "IN_PROGRESS" },
      };
    },
  );
}
export async function holdProductionOrder(
  pool: Pool,
  input: OrderTransition & { reason: string },
) {
  const reason = fieldText(input.reason, 1000);
  return textileCommand(
    pool,
    input,
    "HoldProductionOrder",
    { orderId: input.orderId, expectedVersion: input.expectedVersion, reason },
    async (c) => {
      const o = await lockOrder(c, input.orderId);
      checkVersion(o.version, input.expectedVersion);
      if (o.status !== "IN_PROGRESS")
        throw new DomainCommandError("INVALID_ORDER_TRANSITION");
      await c.query(
        "UPDATE app.production_orders SET status='ON_HOLD',version=version+1 WHERE id=$1",
        [o.id],
      );
      return {
        entityId: o.id,
        orderId: o.id,
        kind: "production_order",
        before: { status: o.status },
        after: { status: "ON_HOLD" },
        reason,
      };
    },
  );
}
export type OperationTransition = TextileIdentity & {
  operationId: string;
  expectedVersion: string;
};
export async function startOperation(pool: Pool, input: OperationTransition) {
  return textileCommand(
    pool,
    input,
    "StartOperation",
    { operationId: input.operationId, expectedVersion: input.expectedVersion },
    async (c) => {
      const { order, operation } = await lockOperation(c, input.operationId);
      checkVersion(operation.version, input.expectedVersion);
      if (order.status !== "IN_PROGRESS" || operation.status !== "PENDING")
        throw new DomainCommandError("INVALID_OPERATION_TRANSITION");
      if (
        !operation.responsible_membership_id ||
        !(
          await c.query(
            "SELECT id FROM app.memberships WHERE id=$1 AND status='ACTIVE'",
            [operation.responsible_membership_id],
          )
        ).rowCount
      )
        throw new DomainCommandError("RESPONSIBLE_NOT_ACTIVE");
      const b = await readOperationBalances(c, operation.id);
      if (!b.length || b.some((x) => !x.previous_closed))
        throw new DomainCommandError("PREVIOUS_OPERATION_OPEN");
      assertOperationBalances(b);
      await c.query(
        "UPDATE app.production_operations SET status='IN_PROGRESS',started_at=statement_timestamp(),version=version+1 WHERE id=$1",
        [operation.id],
      );
      return {
        entityId: operation.id,
        orderId: order.id,
        kind: "production_operation",
        after: { status: "IN_PROGRESS" },
      };
    },
    true,
  );
}
export async function completeOperation(
  pool: Pool,
  input: OperationTransition,
) {
  return textileCommand(
    pool,
    input,
    "CompleteOperation",
    { operationId: input.operationId, expectedVersion: input.expectedVersion },
    async (c) => {
      const { order, operation } = await lockOperation(c, input.operationId);
      checkVersion(operation.version, input.expectedVersion);
      if (order.status !== "IN_PROGRESS" || operation.status !== "IN_PROGRESS")
        throw new DomainCommandError("INVALID_OPERATION_TRANSITION");
      assertOperationBalances(
        await readOperationBalances(c, operation.id),
        true,
      );
      await c.query(
        "UPDATE app.production_operations SET status='COMPLETED',completed_at=statement_timestamp(),version=version+1 WHERE id=$1",
        [operation.id],
      );
      return {
        entityId: operation.id,
        orderId: order.id,
        kind: "production_operation",
        after: { status: "COMPLETED" },
      };
    },
    true,
  );
}
export async function skipOperation(
  pool: Pool,
  input: OperationTransition & {
    reason: string;
    skipEffect: "BYPASS_NO_OUTPUT";
  },
) {
  const reason = fieldText(input.reason, 1000);
  if (input.skipEffect !== "BYPASS_NO_OUTPUT")
    throw new DomainCommandError("INVALID_SKIP_EFFECT");
  return textileCommand(
    pool,
    input,
    "SkipOperation",
    {
      operationId: input.operationId,
      expectedVersion: input.expectedVersion,
      reason,
      skipEffect: input.skipEffect,
    },
    async (c) => {
      const { order, operation } = await lockOperation(c, input.operationId);
      checkVersion(operation.version, input.expectedVersion);
      if (
        !["READY", "IN_PROGRESS"].includes(order.status) ||
        operation.status !== "PENDING"
      )
        throw new DomainCommandError("INVALID_OPERATION_TRANSITION");
      await c.query(
        "UPDATE app.production_operations SET status='SKIPPED',skipped_at=statement_timestamp(),skip_reason=$2,skip_effect='BYPASS_NO_OUTPUT',version=version+1 WHERE id=$1",
        [operation.id, reason],
      );
      return {
        entityId: operation.id,
        orderId: order.id,
        kind: "production_operation",
        after: { status: "SKIPPED", skipEffect: "BYPASS_NO_OUTPUT" },
        reason,
      };
    },
  );
}
