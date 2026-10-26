import "server-only";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { withTransactionContext } from "../db/transaction-context";
import { fieldId, fieldRole } from "./field-commands";
import type { TextileQuery } from "./textile-queries";
import type { OperationRow, OrderStatus } from "./textile-commands";
import {
  readItemBalances,
  readOperationBalances,
  quantityUnits,
  quantityText,
  type ItemBalance,
  type OperationBalance,
} from "./textile-balances";

export async function textileExperienceRead<T>(
  pool: Pool,
  input: TextileQuery,
  name: string,
  work: (c: PoolClient, management: boolean) => Promise<T>,
) {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: name,
    },
    async (c) => {
      const role = await fieldRole(c);
      if (
        !(
          await c.query<{ allowed: boolean }>(
            "SELECT app_private.organization_is_operational() allowed",
          )
        ).rows[0]?.allowed
      )
        throw new DomainCommandError("FORBIDDEN");
      await c.query("SET LOCAL statement_timeout='8s'");
      return work(c, role !== "WORKER");
    },
    "REPEATABLE_READ_READ_ONLY",
  );
}
export type TextileReadiness = {
  status: OrderStatus;
  version: string;
  started_at: string | null;
  delivered_at: string | null;
  open_operations: string;
  first_open_operation: string | null;
  items: (ItemBalance & { description: string })[];
  readyToPrepareDelivery: boolean;
  readyToCloseDelivery: boolean;
};
/** Complete management snapshot, never a count of partially visible worker rows. */
export function textileOrderReadiness(
  pool: Pool,
  input: TextileQuery & { orderId: string },
) {
  fieldId(input.orderId);
  return textileExperienceRead(
    pool,
    input,
    "TextileCompletionPrerequisites",
    async (c, management): Promise<TextileReadiness | null> => {
      if (!management) throw new DomainCommandError("FORBIDDEN");
      const order = (
        await c.query<{
          status: OrderStatus;
          version: string;
          started_at: string | null;
          delivered_at: string | null;
        }>(
          "SELECT status,version,started_at::text,delivered_at::text FROM app.production_orders WHERE id=$1",
          [input.orderId],
        )
      ).rows[0];
      if (!order) return null;
      const state = (
        await c.query<{
          open_operations: string;
          first_open_operation: string | null;
        }>(
          "SELECT count(*) FILTER(WHERE status NOT IN ('COMPLETED','SKIPPED'))::text open_operations,(array_agg(id ORDER BY sequence_no,id) FILTER(WHERE status NOT IN ('COMPLETED','SKIPPED')))[1] first_open_operation FROM app.production_operations WHERE order_id=$1",
          [input.orderId],
        )
      ).rows[0];
      if (!state) throw new DomainCommandError("ORDER_NOT_FOUND");
      const balances = await readItemBalances(c, input.orderId);
      const descriptions = (
        await c.query<{ id: string; description: string }>(
          "SELECT id,description FROM app.production_items WHERE order_id=$1",
          [input.orderId],
        )
      ).rows;
      const items = balances.map((balance) => {
        const description = descriptions.find(
          (i) => i.id === balance.item_id,
        )?.description;
        if (description === undefined)
          throw new DomainCommandError("ITEM_NOT_FOUND");
        return { ...balance, description };
      });
      if (!items.length)
        throw new DomainCommandError("ITEMS_OPERATIONS_REQUIRED");
      const closed = state.open_operations === "0",
        enough = items.every(
          (i) =>
            quantityUnits(i.ready_quantity) >=
            quantityUnits(i.agreed_quantity) -
              quantityUnits(i.delivered_quantity),
        ),
        delivered = items.every(
          (i) =>
            quantityUnits(i.delivered_quantity) ===
            quantityUnits(i.agreed_quantity),
        );
      return {
        ...order,
        ...state,
        items,
        readyToPrepareDelivery:
          order.status === "IN_PROGRESS" && closed && enough,
        readyToCloseDelivery:
          order.status === "READY_FOR_DELIVERY" && closed && delivered,
      };
    },
  );
}
export type TextileOperationPrerequisite = OperationRow & {
  skip_reason: string | null;
  started_at: string | null;
  completed_at: string | null;
  responsible_active: boolean;
  blocked_by_operation: string | null;
  balances: (OperationBalance & {
    unclassified_quantity: string;
    description: string;
  })[];
};
/** At most one visible operation page. The existing scoped balance helper authorizes its input. */
export function textileOperationPrerequisites(
  pool: Pool,
  input: TextileQuery & { orderId: string; operationIds: string[] },
) {
  fieldId(input.orderId);
  input.operationIds.forEach(fieldId);
  if (input.operationIds.length > 50)
    throw new DomainCommandError("INVALID_OPERATION_PAGE");
  return textileExperienceRead(
    pool,
    input,
    "ItemOperationBalances",
    async (c): Promise<TextileOperationPrerequisite[]> => {
      if (!input.operationIds.length) return [];
      const operations = (
        await c.query<Omit<TextileOperationPrerequisite, "balances">>(
          "SELECT p.id,p.order_id,p.version,p.sequence_no,p.name,p.required,p.status,p.responsible_membership_id,p.external_executor_label,p.skip_reason,p.started_at::text,p.completed_at::text,EXISTS(SELECT 1 FROM app.memberships m WHERE m.id=p.responsible_membership_id AND m.organization_id=p.organization_id AND m.status='ACTIVE') responsible_active,(SELECT prior.id FROM app.production_operations prior WHERE prior.organization_id=p.organization_id AND prior.order_id=p.order_id AND prior.sequence_no<p.sequence_no AND prior.status NOT IN ('COMPLETED','SKIPPED') ORDER BY prior.sequence_no,prior.id LIMIT 1) blocked_by_operation FROM app.production_operations p WHERE p.order_id=$1 AND p.id=ANY($2::uuid[]) ORDER BY p.sequence_no,p.id",
          [input.orderId, input.operationIds],
        )
      ).rows;
      const balances = (
        await c.query<
          OperationBalance & { operation_id: string; description: string }
        >(
          "SELECT p.id operation_id,b.item_id,i.description,b.unit,b.input_quantity::text,b.good_quantity::text,b.loss_quantity::text,b.pending_quantity::text,b.rework_pass_quantity::text,b.previous_closed FROM app.production_operations p CROSS JOIN LATERAL app_private.textile_operation_balances(p.id) b JOIN app.production_items i ON i.organization_id=p.organization_id AND i.order_id=p.order_id AND i.id=b.item_id WHERE p.order_id=$1 AND p.id=ANY($2::uuid[]) ORDER BY p.sequence_no,b.item_id",
          [input.orderId, input.operationIds],
        )
      ).rows;
      return operations.map((op) => ({
        ...op,
        balances: balances
          .filter((b) => b.operation_id === op.id)
          .map((b) => ({
            ...b,
            unclassified_quantity: quantityText(
              quantityUnits(b.input_quantity) -
                quantityUnits(b.good_quantity) -
                quantityUnits(b.loss_quantity) -
                quantityUnits(b.pending_quantity),
            ),
          })),
      }));
    },
  );
}

export type TextileFactFilter =
  | "all"
  | "final"
  | "scope"
  | "delivery"
  | "processing"
  | "rework"
  | "good"
  | "commitment";
const factFilters: readonly TextileFactFilter[] = [
  "all",
  "final",
  "scope",
  "delivery",
  "processing",
  "rework",
  "good",
  "commitment",
];
type FactCursor = { at: string; id: string };
function quantityCursor(value: string | undefined): FactCursor | null {
  if (!value) return null;
  try {
    if (value.length > 400 || !/^[A-Za-z0-9_-]+$/u.test(value)) throw Error();
    const decoded: unknown = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    );
    if (
      !decoded ||
      typeof decoded !== "object" ||
      Object.keys(decoded).sort().join(",") !== "at,id" ||
      !("at" in decoded) ||
      !("id" in decoded) ||
      typeof decoded.at !== "string" ||
      typeof decoded.id !== "string"
    )
      throw Error();
    fieldId(decoded.id);
    if (
      !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/u.test(
        decoded.at,
      ) ||
      decoded.at.startsWith("0000") ||
      new Date(decoded.at).toISOString().slice(0, 23) !==
        decoded.at.slice(0, 23)
    )
      throw Error();
    return { at: decoded.at, id: decoded.id };
  } catch {
    throw new DomainCommandError("INVALID_QUANTITY_CURSOR");
  }
}
export type TextileQuantityFact = {
  id: string;
  item_id: string;
  operation_id: string;
  operation_name: string;
  operation_version: string;
  kind: string;
  unit: string;
  quantity: string;
  compensated_quantity: string;
  effective_quantity: string;
  original_event_id: string | null;
  reason: string | null;
  occurred_at: string;
  sort_at: string;
};
const quantityFactColumns =
  "e.id,e.item_id,e.operation_id,p.name operation_name,p.version::text operation_version,e.kind,e.unit,e.quantity::text,coalesce(x.q,0)::text compensated_quantity,(e.quantity-coalesce(x.q,0))::text effective_quantity,e.original_event_id,e.reason,e.occurred_at::text,to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') sort_at";
const quantityFactJoins =
  "FROM app.production_quantity_events e JOIN app.production_operations p ON p.organization_id=e.organization_id AND p.id=e.operation_id LEFT JOIN LATERAL(SELECT sum(c.quantity) q FROM app.production_quantity_events c WHERE c.organization_id=e.organization_id AND c.original_event_id=e.id AND c.kind='COMPENSATION') x ON true";
export type TextileQuantityComposition = {
  item: {
    id: string;
    description: string;
    unit: string;
    planned_quantity: string;
    order_status: string;
  };
  operation: {
    id: string;
    name: string;
    sequence_no: number;
    status: string;
  } | null;
  finalOperation: {
    id: string;
    name: string;
    sequence_no: number;
    status: string;
  } | null;
  itemBalance: ItemBalance | null;
  operationBalance: OperationBalance | null;
  totals: { kind: string; quantity: string }[];
  inputBasis: {
    scope_reduction_before_start: string;
    started_at: string | null;
    previous_operation_id: string | null;
    previous_operation_name: string | null;
  } | null;
  management: boolean;
  filter: TextileFactFilter;
  facts: TextileQuantityFact[];
  hasMore: boolean;
  nextCursor: string | null;
};
/** The event page and complete aggregates share one snapshot. No total is calculated from its25 displayed rows. */
export function textileQuantityComposition(
  pool: Pool,
  input: TextileQuery & {
    orderId: string;
    itemId: string;
    operationId?: string;
    filter?: string;
    cursor?: string;
  },
) {
  fieldId(input.orderId);
  fieldId(input.itemId);
  if (input.operationId) fieldId(input.operationId);
  const filter = input.filter ?? "all";
  if (!factFilters.some((value) => value === filter))
    throw new DomainCommandError("INVALID_QUANTITY_FILTER");
  const after = quantityCursor(input.cursor);
  return textileExperienceRead(
    pool,
    input,
    "ItemOperationBalances",
    async (c, management): Promise<TextileQuantityComposition | null> => {
      if (!management && !input.operationId)
        throw new DomainCommandError("FORBIDDEN");
      const item = (
        await c.query<TextileQuantityComposition["item"]>(
          "SELECT i.id,i.description,i.unit,i.planned_quantity::text,o.status order_status FROM app.production_items i JOIN app.production_orders o ON o.organization_id=i.organization_id AND o.id=i.order_id WHERE i.order_id=$1 AND i.id=$2",
          [input.orderId, input.itemId],
        )
      ).rows[0];
      if (!item) return null;
      const operation = input.operationId
        ? ((
            await c.query<NonNullable<TextileQuantityComposition["operation"]>>(
              "SELECT id,name,sequence_no,status FROM app.production_operations WHERE order_id=$1 AND id=$2",
              [input.orderId, input.operationId],
            )
          ).rows[0] ?? null)
        : null;
      if (input.operationId && !operation) return null;
      const itemBalance = management
        ? ((
            await c.query<ItemBalance>(
              "SELECT * FROM app_read.production_item_balances WHERE order_id=$1 AND item_id=$2",
              [input.orderId, input.itemId],
            )
          ).rows[0] ?? null)
        : null;
      const finalOperation =
        management && itemBalance?.final_operation_id
          ? ((
              await c.query<
                NonNullable<TextileQuantityComposition["finalOperation"]>
              >(
                "SELECT id,name,sequence_no,status FROM app.production_operations WHERE order_id=$1 AND id=$2",
                [input.orderId, itemBalance.final_operation_id],
              )
            ).rows[0] ?? null)
          : null;
      const operationBalance = operation
        ? ((await readOperationBalances(c, operation.id)).find(
            (b) => b.item_id === item.id,
          ) ?? null)
        : null;
      if ((management && !itemBalance) || (operation && !operationBalance))
        throw new DomainCommandError("QUANTITY_COMPOSITION_UNAVAILABLE");
      const totals = (
        await c.query<{ kind: string; quantity: string }>(
          "SELECT e.kind,sum(e.quantity-coalesce(x.q,0))::text quantity FROM app.production_quantity_events e LEFT JOIN LATERAL(SELECT sum(c.quantity) q FROM app.production_quantity_events c WHERE c.organization_id=e.organization_id AND c.original_event_id=e.id AND c.kind='COMPENSATION') x ON true WHERE e.order_id=$1 AND e.item_id=$2 AND e.kind<>'COMPENSATION' AND ($3::uuid IS NULL OR e.operation_id=$3) AND ($3::uuid IS NOT NULL OR e.kind NOT IN ('GOOD','REWORK_RESOLVE','REWORK_OPEN','REWORK_PASS') OR e.operation_id=$4) GROUP BY e.kind ORDER BY e.kind",
          [
            input.orderId,
            input.itemId,
            operation?.id ?? null,
            itemBalance?.final_operation_id ?? null,
          ],
        )
      ).rows;
      const total = (kind: string) =>
        quantityUnits(totals.find((t) => t.kind === kind)?.quantity ?? "0");
      const good = total("GOOD") + total("REWORK_RESOLVE");
      if (
        operationBalance &&
        (quantityUnits(operationBalance.good_quantity) !== good ||
          quantityUnits(operationBalance.loss_quantity) !== total("LOSS") ||
          quantityUnits(operationBalance.pending_quantity) !==
            total("REWORK_OPEN") - total("REWORK_RESOLVE") ||
          quantityUnits(operationBalance.rework_pass_quantity) !==
            total("REWORK_PASS"))
      )
        throw new DomainCommandError("QUANTITY_COMPOSITION_MISMATCH");
      if (
        itemBalance &&
        !operation &&
        (quantityUnits(itemBalance.operation_good_quantity) !== good ||
          quantityUnits(itemBalance.agreed_quantity) !==
            quantityUnits(item.planned_quantity) - total("SCOPE_REDUCTION") ||
          quantityUnits(itemBalance.final_loss_quantity) !==
            total("FINAL_LOSS") ||
          quantityUnits(itemBalance.delivered_quantity) !== total("DELIVERY") ||
          quantityUnits(itemBalance.final_good_quantity) !==
            good - total("FINAL_LOSS") ||
          quantityUnits(itemBalance.ready_quantity) !==
            good - total("FINAL_LOSS") - total("DELIVERY") ||
          quantityUnits(itemBalance.processing_loss_quantity) !== total("LOSS"))
      )
        throw new DomainCommandError("QUANTITY_COMPOSITION_MISMATCH");
      let inputBasis: TextileQuantityComposition["inputBasis"] = null;
      if (operation && management) {
        const previous = (
          await c.query<{ id: string; name: string }>(
            "SELECT id,name FROM app.production_operations WHERE order_id=$1 AND sequence_no<$2 AND status<>'SKIPPED' ORDER BY sequence_no DESC,id LIMIT 1",
            [input.orderId, operation.sequence_no],
          )
        ).rows[0];
        const basis = (
          await c.query<{
            scope_reduction_before_start: string;
            started_at: string | null;
          }>(
            "SELECT o.started_at::text,coalesce((SELECT sum(e.quantity-coalesce((SELECT sum(x.quantity) FROM app.production_quantity_events x WHERE x.organization_id=e.organization_id AND x.original_event_id=e.id AND x.kind='COMPENSATION' AND (o.started_at IS NULL OR x.occurred_at<o.started_at)),0)) FROM app.production_quantity_events e WHERE e.organization_id=o.organization_id AND e.order_id=o.id AND e.item_id=$2 AND e.kind='SCOPE_REDUCTION' AND (o.started_at IS NULL OR e.occurred_at<o.started_at)),0)::text scope_reduction_before_start FROM app.production_orders o WHERE o.id=$1",
            [input.orderId, input.itemId],
          )
        ).rows[0];
        if (!basis) throw new DomainCommandError("ORDER_NOT_FOUND");
        inputBasis = {
          ...basis,
          previous_operation_id: previous?.id ?? null,
          previous_operation_name: previous?.name ?? null,
        };
      }
      const kinds: Record<TextileFactFilter, string[]> = {
        all: [],
        final: ["GOOD", "REWORK_RESOLVE", "FINAL_LOSS", "DELIVERY"],
        scope: ["SCOPE_REDUCTION"],
        delivery: ["DELIVERY"],
        processing: ["LOSS"],
        rework: ["REWORK_OPEN", "REWORK_RESOLVE", "REWORK_PASS"],
        good: ["GOOD", "REWORK_RESOLVE"],
        commitment: ["SCOPE_REDUCTION", "DELIVERY"],
      };
      const typedFilter = factFilters.find((value) => value === filter);
      if (!typedFilter) throw new DomainCommandError("INVALID_QUANTITY_FILTER");
      const selectedKinds = kinds[typedFilter];
      const factOperation =
        operation?.id ??
        (filter === "final" || filter === "good"
          ? (itemBalance?.final_operation_id ?? null)
          : null);
      const rows = (
        await c.query<TextileQuantityFact>(
          "SELECT " +
            quantityFactColumns +
            " " +
            quantityFactJoins +
            " WHERE e.order_id=$1 AND e.item_id=$2 AND e.kind<>'COMPENSATION' AND ($3::uuid IS NULL OR e.operation_id=$3) AND (cardinality($4::text[])=0 OR e.kind=ANY($4::text[])) AND (NOT $7::boolean OR e.operation_id=$8::uuid) AND ($5::timestamptz IS NULL OR (e.created_at,e.id)<($5,$6::uuid)) ORDER BY e.created_at DESC,e.id DESC LIMIT 26",
          [
            input.orderId,
            input.itemId,
            factOperation,
            selectedKinds,
            after?.at ?? null,
            after?.id ?? null,
            !operation && (filter === "final" || filter === "good"),
            itemBalance?.final_operation_id ?? null,
          ],
        )
      ).rows;
      const facts = rows.slice(0, 25),
        last = facts.at(-1);
      return {
        item,
        operation,
        itemBalance,
        finalOperation,
        operationBalance,
        totals,
        inputBasis,
        management,
        filter: typedFilter,
        facts,
        hasMore: rows.length > 25,
        nextCursor:
          rows.length > 25 && last
            ? Buffer.from(
                JSON.stringify({ at: last.sort_at, id: last.id }),
              ).toString("base64url")
            : null,
      };
    },
  );
}
export type TextileQuantityEvent = {
  selected: TextileQuantityFact;
  original: TextileQuantityFact | null;
  compensations: TextileQuantityFact[];
  hasMore: boolean;
  nextCursor: string | null;
};
/** Exact origin remains addressable even after many newer records and after full compensation. */
export function textileQuantityEvent(
  pool: Pool,
  input: TextileQuery & { orderId: string; eventId: string; cursor?: string },
) {
  fieldId(input.orderId);
  fieldId(input.eventId);
  const after = quantityCursor(input.cursor);
  return textileExperienceRead(
    pool,
    input,
    "ItemOperationBalances",
    async (c): Promise<TextileQuantityEvent | null> => {
      const selected = (
        await c.query<TextileQuantityFact>(
          "SELECT " +
            quantityFactColumns +
            " " +
            quantityFactJoins +
            " WHERE e.order_id=$1 AND e.id=$2",
          [input.orderId, input.eventId],
        )
      ).rows[0];
      if (!selected) return null;
      const original = selected.original_event_id
        ? ((
            await c.query<TextileQuantityFact>(
              "SELECT " +
                quantityFactColumns +
                " " +
                quantityFactJoins +
                " WHERE e.order_id=$1 AND e.id=$2",
              [input.orderId, selected.original_event_id],
            )
          ).rows[0] ?? null)
        : null;
      const originId = original?.id ?? selected.id;
      const rows = (
        await c.query<TextileQuantityFact>(
          "SELECT " +
            quantityFactColumns +
            " " +
            quantityFactJoins +
            " WHERE e.order_id=$1 AND e.original_event_id=$2 AND ($3::timestamptz IS NULL OR (e.created_at,e.id)<($3,$4::uuid)) ORDER BY e.created_at DESC,e.id DESC LIMIT 26",
          [input.orderId, originId, after?.at ?? null, after?.id ?? null],
        )
      ).rows;
      const compensations = rows.slice(0, 25),
        last = compensations.at(-1);
      return {
        selected,
        original,
        compensations,
        hasMore: rows.length > 25,
        nextCursor:
          rows.length > 25 && last
            ? Buffer.from(
                JSON.stringify({ at: last.sort_at, id: last.id }),
              ).toString("base64url")
            : null,
      };
    },
  );
}

/** Explicit review of selected correction origins; no domain write or identity reuse. */
export function textileCorrectionReview(
  pool: Pool,
  input: TextileQuery & { orderId: string; eventIds: string[] },
) {
  fieldId(input.orderId);
  if (
    input.eventIds.length < 1 ||
    input.eventIds.length > 100 ||
    new Set(input.eventIds).size !== input.eventIds.length
  )
    throw new DomainCommandError("INVALID_COMPENSATION_ORIGIN");
  input.eventIds.forEach(fieldId);
  return textileExperienceRead(
    pool,
    input,
    "ItemOperationBalances",
    async (c, management) => {
      if (!management) throw new DomainCommandError("FORBIDDEN");
      const first = (
        await c.query<{ version: string }>(
          "SELECT p.version FROM app.production_operations p WHERE p.order_id=$1 ORDER BY p.sequence_no,p.id LIMIT 1",
          [input.orderId],
        )
      ).rows[0];
      if (!first) return null;
      const rows = (
        await c.query<TextileQuantityFact>(
          "SELECT " +
            quantityFactColumns +
            " " +
            quantityFactJoins +
            " WHERE e.order_id=$1 AND e.id=ANY($2::uuid[]) AND e.kind<>'COMPENSATION' ORDER BY e.id",
          [input.orderId, input.eventIds],
        )
      ).rows;
      return { rows, firstVersion: first.version };
    },
  );
}
