import "server-only";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import {
  withTransactionContext,
  setTransactionContext,
} from "../db/transaction-context";
import { fieldId } from "./field-commands";
import type { FieldQuery } from "./field-queries";

export const managementAttentionKinds = [
  "recurrence",
  "acceptance",
  "field",
  "partial",
] as const;
export const workerAttentionKinds = ["checklist", "rework"] as const;
export type AttentionKind =
  | (typeof managementAttentionKinds)[number]
  | (typeof workerAttentionKinds)[number];
export type AttentionRow = {
  id: string;
  aggregate_id: string;
  focus_id: string | null;
  customer_name: string;
  title: string;
  reference: string;
  reason: string;
  sort_at: string;
  display_date: string | null;
};
export type AttentionGroup = {
  kind: AttentionKind;
  items: AttentionRow[];
  hasMore: boolean;
  nextCursor: string | null;
};
export type AttentionOverview = {
  worker: boolean;
  hasOperationalData: boolean;
  groups: AttentionGroup[];
};

export function attentionCursor(row: AttentionRow): string {
  return Buffer.from(JSON.stringify({ at: row.sort_at, id: row.id })).toString(
    "base64url",
  );
}
function parseCursor(value?: string): { at: string; id: string } | null {
  if (!value) return null;
  try {
    if (value.length > 500 || !/^[A-Za-z0-9_-]+$/u.test(value)) throw Error();
    const parsed: unknown = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    );
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      !("at" in parsed) ||
      !("id" in parsed) ||
      Object.keys(parsed).length !== 2 ||
      typeof parsed.at !== "string" ||
      typeof parsed.id !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u.test(parsed.at) ||
      !Number.isFinite(Date.parse(parsed.at)) ||
      parsed.at.startsWith("0000-") ||
      new Date(parsed.at).toISOString().slice(0, 19) !== parsed.at.slice(0, 19)
    )
      throw Error();
    fieldId(parsed.id);
    return { at: parsed.at, id: parsed.id };
  } catch {
    throw new DomainCommandError("INVALID_ATTENTION_CURSOR");
  }
}

async function authority(c: PoolClient) {
  const row = (
    await c.query<{ role: string }>(
      "SELECT app_private.active_role() role FROM app.organizations WHERE id=app_private.context_org() AND app_private.organization_is_operational() AND app_private.active_role() IS NOT NULL",
    )
  ).rows[0];
  if (!row || !["OWNER", "MANAGER", "WORKER"].includes(row.role))
    throw new DomainCommandError("FORBIDDEN");
  await c.query("SET LOCAL statement_timeout='8s'");
  return row.role === "WORKER";
}

// Fixed queries for these six operational situations, not a workflow or metric engine.
function source(kind: AttentionKind): string {
  switch (kind) {
    case "recurrence":
      return `SELECT r.id,r.id aggregate_id,NULL::text focus_id,c.display_name customer_name,
      CASE WHEN length(r.description_snapshot)>200 THEN left(r.description_snapshot,200)||'…' ELSE r.description_snapshot END title,'Recorrência'::text reference,
      CASE WHEN coalesce(r.snoozed_until,r.nominal_due_date)<(transaction_timestamp() AT TIME ZONE r.timezone)::date
        THEN 'A data de tratamento passou. Escolha como encaminhar esta ocorrência.' ELSE 'A data de tratamento chegou. Escolha o próximo encaminhamento.' END reason,
      coalesce(r.snoozed_until,r.nominal_due_date)::timestamp AT TIME ZONE 'UTC' sort_at,
      to_char(coalesce(r.snoozed_until,r.nominal_due_date),'DD/MM/YYYY') || ' · ' || r.timezone display_date
      FROM app.recurrence_occurrences r JOIN app.customers c ON c.organization_id=r.organization_id AND c.id=r.customer_id
      WHERE r.status IN ('DUE','SNOOZED') AND coalesce(r.snoozed_until,r.nominal_due_date)<=(transaction_timestamp() AT TIME ZONE r.timezone)::date`;
    case "acceptance":
      return `SELECT a.id,a.quote_id aggregate_id,NULL::text focus_id,c.display_name customer_name,
      'Revisão '||q.revision_no title,s.public_number reference,'O orçamento foi aceito e ainda não tem serviço ou produção vinculados.'::text reason,
      a.accepted_at sort_at,NULL::text display_date
      FROM app.quote_acceptances a JOIN app.quotes q ON q.organization_id=a.organization_id AND q.id=a.quote_id
      JOIN app.quote_series s ON s.organization_id=a.organization_id AND s.id=a.series_id
      JOIN app.customers c ON c.organization_id=s.organization_id AND c.id=s.customer_id
      WHERE a.converted_job_id IS NULL AND a.converted_order_id IS NULL`;
    case "field":
      return `WITH visits AS (
      SELECT job_id,count(*) FILTER(WHERE status NOT IN ('COMPLETED','CANCELLED','NO_SHOW')) open,
        count(*) FILTER(WHERE status='COMPLETED') performed,max(closed_at) last_closed
      FROM app.visits GROUP BY job_id
    ), checklist AS (SELECT job_id,count(*) pending FROM app.checklist_items WHERE required AND NOT done GROUP BY job_id),
    evidence AS (SELECT a.job_id,count(*) ready FROM app.stored_objects o JOIN (
      SELECT organization_id,stored_object_id,job_id,purpose FROM app.job_attachments UNION ALL
      SELECT a.organization_id,a.stored_object_id,v.job_id,a.purpose FROM app.visit_attachments a
      JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id
    ) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id
      WHERE a.purpose='EVIDENCE' AND o.status='READY' AND o.intended_use='OPERATIONAL_EVIDENCE' AND o.visibility='ASSIGNED_OPERATIONAL' GROUP BY a.job_id)
    SELECT j.id,j.id aggregate_id,NULL::text focus_id,c.display_name customer_name,j.title,j.public_number reference,
      CASE WHEN coalesce(k.pending,0)>0 OR coalesce(e.ready,0)<j.evidence_required_count THEN
        concat_ws(' · ',CASE WHEN k.pending>0 THEN k.pending||' item(ns) obrigatório(s) do checklist pendente(s)' END,
          CASE WHEN coalesce(e.ready,0)<j.evidence_required_count THEN 'Faltam evidências prontas para o fechamento' END)
      ELSE 'Visitas encerradas e pré-requisitos conferidos. Revise a entrega antes de concluir.' END reason,
      coalesce(v.last_closed,j.started_at) sort_at,NULL::text display_date
    FROM app.jobs j JOIN app.customers c ON c.organization_id=j.organization_id AND c.id=j.customer_id
      LEFT JOIN visits v ON v.job_id=j.id LEFT JOIN checklist k ON k.job_id=j.id LEFT JOIN evidence e ON e.job_id=j.id
    WHERE j.status='IN_PROGRESS' AND coalesce(v.open,0)=0 AND (coalesce(v.performed,0)>0 OR j.no_visit_exception_reason IS NOT NULL)`;
    case "partial":
      return `WITH corrected AS (
      SELECT original_event_id,sum(quantity) quantity FROM app.production_quantity_events WHERE kind='COMPENSATION' GROUP BY original_event_id
    ), deliveries AS (
      SELECT e.order_id,max(e.occurred_at) last_delivery FROM app.production_quantity_events e
      LEFT JOIN corrected c ON c.original_event_id=e.id WHERE e.kind='DELIVERY' AND e.quantity>coalesce(c.quantity,0) GROUP BY e.order_id
    ) SELECT o.id,o.id aggregate_id,NULL::text focus_id,c.display_name customer_name,o.title,o.public_number reference,
      'Há entrega registrada e quantidade combinada ainda devida. Confira os itens, a produção e o disponível para entregar.'::text reason,
      d.last_delivery sort_at,NULL::text display_date
    FROM app.production_orders o JOIN app.customers c ON c.organization_id=o.organization_id AND c.id=o.customer_id
      JOIN deliveries d ON d.order_id=o.id JOIN app_read.production_item_balances b ON b.organization_id=o.organization_id AND b.order_id=o.id
    WHERE o.status NOT IN ('DELIVERED','CANCELLED') GROUP BY o.id,c.display_name,d.last_delivery
    HAVING bool_or(b.delivered_quantity>0) AND bool_or(b.delivered_quantity<b.agreed_quantity)`;
    case "checklist":
      return `SELECT j.id,j.id aggregate_id,'checklist-'||min(i.id::text) focus_id,c.display_name customer_name,j.title,j.public_number reference,
      count(*)||' item(ns) obrigatório(s) pendente(s) no seu escopo. Continue pelo checklist autorizado.' reason,
      min(coalesce(v.started_at,j.started_at)) sort_at,NULL::text display_date
    FROM app.checklist_items i JOIN app.jobs j ON j.organization_id=i.organization_id AND j.id=i.job_id
      JOIN app.customers c ON c.organization_id=j.organization_id AND c.id=j.customer_id
      LEFT JOIN app.visits v ON v.organization_id=i.organization_id AND v.id=i.visit_id
    WHERE j.status='IN_PROGRESS' AND i.required AND NOT i.done AND (i.visit_id IS NULL OR v.status='IN_PROGRESS')
    GROUP BY j.id,c.display_name`;
    case "rework":
      return `SELECT p.id,p.order_id aggregate_id,p.id::text focus_id,c.display_name customer_name,
      p.name title,o.public_number reference,'Há retrabalho pendente na sua etapa. Confira cada item e sua unidade.'::text reason,
      p.started_at sort_at,NULL::text display_date
    FROM app.production_operations p JOIN app.production_orders o ON o.organization_id=p.organization_id AND o.id=p.order_id
      JOIN app.customers c ON c.organization_id=o.organization_id AND c.id=o.customer_id
    WHERE p.status='IN_PROGRESS' AND o.status IN ('IN_PROGRESS','ON_HOLD')
      AND EXISTS(SELECT 1 FROM app_private.textile_operation_balances(p.id) b WHERE b.pending_quantity>0)`;
  }
}

async function group(
  c: PoolClient,
  kind: AttentionKind,
  limit: number,
  cursor?: string,
): Promise<AttentionGroup> {
  const after = parseCursor(cursor);
  const rows = (
    await c.query<AttentionRow>(
      `WITH situations AS (${source(kind)})
    SELECT id,aggregate_id,focus_id,customer_name,title,reference,reason,
      to_char(sort_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') sort_at,display_date
    FROM situations WHERE ($1::timestamptz IS NULL OR (sort_at,id)>($1::timestamptz,$2::uuid))
    ORDER BY situations.sort_at,id LIMIT $3`,
      [after?.at ?? null, after?.id ?? null, limit + 1],
    )
  ).rows;
  const items = rows.slice(0, limit),
    last = items.at(-1),
    hasMore = rows.length > limit;
  return {
    kind,
    items,
    hasMore,
    nextCursor: hasMore && last ? attentionCursor(last) : null,
  };
}

export function attentionOverview(
  pool: Pool,
  input: FieldQuery,
): Promise<AttentionOverview> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "OperationalAttention",
    },
    async (c) => {
      const worker = await authority(c);
      // Reuse the existing minimum-customer read policy; assignment and field
      // projections stay restricted. No broader CRM policy or grant is added.
      if (worker)
        await setTransactionContext(c, {
          mode: "USER",
          organizationId: input.organizationId,
          userId: input.verifiedUserId,
          commandName: "AssignedCustomerContext",
        });
      const groups: AttentionGroup[] = [];
      for (const kind of worker
        ? workerAttentionKinds
        : managementAttentionKinds)
        groups.push(await group(c, kind, 3));
      const data = (
        await c.query<{ present: boolean }>(
          worker
            ? "SELECT EXISTS(SELECT 1 FROM app.jobs) OR EXISTS(SELECT 1 FROM app.production_operations) present"
            : "SELECT EXISTS(SELECT 1 FROM app.jobs) OR EXISTS(SELECT 1 FROM app.production_orders) OR EXISTS(SELECT 1 FROM app.quote_series) OR EXISTS(SELECT 1 FROM app.service_requests) OR EXISTS(SELECT 1 FROM app.recurrence_occurrences) present",
        )
      ).rows[0];
      return { worker, hasOperationalData: data?.present === true, groups };
    },
    "REPEATABLE_READ_READ_ONLY",
  );
}

export function attentionList(
  pool: Pool,
  input: FieldQuery & { kind: string; cursor?: string },
): Promise<AttentionGroup> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "OperationalAttention",
    },
    async (c) => {
      const worker = await authority(c);
      // Reuse the existing minimum-customer read policy; assignment and field
      // projections stay restricted. No broader CRM policy or grant is added.
      if (worker)
        await setTransactionContext(c, {
          mode: "USER",
          organizationId: input.organizationId,
          userId: input.verifiedUserId,
          commandName: "AssignedCustomerContext",
        });
      const kinds: readonly string[] = worker
        ? workerAttentionKinds
        : managementAttentionKinds;
      const selected = [
        ...managementAttentionKinds,
        ...workerAttentionKinds,
      ].find((kind) => kind === input.kind);
      if (!selected || !kinds.includes(selected))
        throw new DomainCommandError("FORBIDDEN");
      return group(c, selected, 25, input.cursor);
    },
    "REPEATABLE_READ_READ_ONLY",
  );
}
