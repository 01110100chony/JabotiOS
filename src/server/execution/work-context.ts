import "server-only";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { withTransactionContext } from "../db/transaction-context";
import { fieldId } from "./field-commands";
import type { FieldQuery } from "./field-queries";
export type WorkRelation = {
  kind: "customer" | "request" | "quote" | "job" | "order" | "recurrence";
  id: string;
  label: string;
  status: string | null;
  note: string | null;
};
export type WorkOrigin = {
  kind: "QUOTE" | "JOB" | "PRODUCTION_ORDER";
  id: string;
};
export type WorkContext = {
  relations: WorkRelation[];
  receivables: {
    id: string;
    label: string;
    outstanding_minor: string;
    status: string;
  }[];
  moreReceivables: boolean;
  origin: WorkOrigin | null;
};
type RootRow = {
  customer_id: string;
  request_id: string | null;
  occurrence_id: string | null;
  quote_id: string | null;
  selected_quote_id: string | null;
  job_id: string | null;
  order_id: string | null;
  previous_job_id: string | null;
};
async function contextRead<T>(
  pool: Pool,
  input: FieldQuery,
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
    async (c) => {
      if (
        !(
          await c.query<{ allowed: boolean }>(
            "SELECT app_private.field_management() AND app_private.organization_is_operational() allowed",
          )
        ).rows[0]?.allowed
      )
        throw new DomainCommandError("FORBIDDEN");
      await c.query("SET LOCAL statement_timeout='8s'");
      return work(c);
    },
    "REPEATABLE_READ_READ_ONLY",
  );
}
async function related(
  c: PoolClient,
  row: RootRow,
  origin: WorkOrigin | null,
): Promise<WorkContext> {
  const relations: WorkRelation[] = [];
  const customer = (
    await c.query<{ id: string; display_name: string; status: string }>(
      "SELECT id,display_name,status FROM app.customers WHERE id=$1",
      [row.customer_id],
    )
  ).rows[0];
  if (!customer) throw new DomainCommandError("WORK_CONTEXT_NOT_FOUND");
  relations.push({
    kind: "customer",
    id: customer.id,
    label: customer.display_name,
    status: customer.status,
    note: null,
  });
  if (row.request_id) {
    const request = (
      await c.query<{ id: string; description: string; status: string }>(
        "SELECT id,left(description,160) description,status FROM app.service_requests WHERE id=$1",
        [row.request_id],
      )
    ).rows[0];
    if (request)
      relations.push({
        kind: "request",
        id: request.id,
        label: request.description,
        status: request.status,
        note: null,
      });
  }
  const quoteIds = [
    ...new Set(
      [row.selected_quote_id, row.quote_id].filter(
        (id): id is string => id !== null,
      ),
    ),
  ];
  if (quoteIds.length) {
    const quotes = (
      await c.query<{ id: string; label: string; status: string }>(
        "SELECT q.id,s.public_number||' · revisão '||q.revision_no label,CASE WHEN q.status='SENT' AND q.valid_until<=statement_timestamp() THEN 'EXPIRED' ELSE q.status END status FROM app.quotes q JOIN app.quote_series s ON s.organization_id=q.organization_id AND s.id=q.series_id WHERE q.id=ANY($1::uuid[]) ORDER BY q.revision_no,q.id",
        [quoteIds],
      )
    ).rows;
    for (const q of quotes)
      relations.push({
        kind: "quote",
        id: q.id,
        label: q.label,
        status: q.status,
        note:
          q.id === row.quote_id && q.id !== row.selected_quote_id
            ? "Revisão aceita deste compromisso"
            : null,
      });
  }
  const jobIds = [
    ...new Set(
      [row.job_id, row.previous_job_id].filter(
        (id): id is string => id !== null,
      ),
    ),
  ];
  if (jobIds.length) {
    const jobs = (
      await c.query<{
        id: string;
        label: string;
        status: string;
        completed_at: string | null;
      }>(
        "SELECT id,public_number||' · '||title label,status,completed_at::text FROM app.jobs WHERE id=ANY($1::uuid[]) ORDER BY created_at,id",
        [jobIds],
      )
    ).rows;
    for (const j of jobs)
      relations.push({
        kind: "job",
        id: j.id,
        label: j.label,
        status: j.status,
        note:
          j.id === row.previous_job_id
            ? "Serviço anterior a este retorno técnico"
            : j.completed_at
              ? "Entrega operacional registrada; consulte o fechamento do serviço."
              : null,
      });
  }
  if (row.order_id) {
    const order = (
      await c.query<{ id: string; label: string; status: string }>(
        "SELECT id,public_number||' · '||title label,status FROM app.production_orders WHERE id=$1",
        [row.order_id],
      )
    ).rows[0];
    if (order)
      relations.push({
        kind: "order",
        id: order.id,
        label: order.label,
        status: order.status,
        note:
          order.status === "DELIVERED" ? "Entrega integral registrada." : null,
      });
  }
  if (row.occurrence_id) {
    const occurrence = (
      await c.query<{
        id: string;
        description_snapshot: string;
        status: string;
      }>(
        "SELECT id,left(description_snapshot,160) description_snapshot,status FROM app.recurrence_occurrences WHERE id=$1",
        [row.occurrence_id],
      )
    ).rows[0];
    if (occurrence)
      relations.push({
        kind: "recurrence",
        id: occurrence.id,
        label: occurrence.description_snapshot,
        status: occurrence.status,
        note: "Planejamento que originou este trabalho",
      });
  }
  const receivables = origin
    ? (
        await c.query<{
          id: string;
          label: string;
          outstanding_minor: string;
          status: string;
        }>(
          "SELECT r.id,r.public_number label,b.outstanding_minor::text,b.status FROM app.receivables r JOIN app_read.receivable_balances b ON b.organization_id=r.organization_id AND b.receivable_id=r.id WHERE r.origin_kind=$1 AND r.origin_key=$2 ORDER BY r.due_date,r.id LIMIT 4",
          [origin.kind, origin.id],
        )
      ).rows
    : [];
  return {
    relations,
    receivables: receivables.slice(0, 3),
    moreReceivables: receivables.length > 3,
    origin,
  };
}
export function jobWorkContext(
  pool: Pool,
  input: FieldQuery & { jobId: string },
) {
  fieldId(input.jobId);
  return contextRead(pool, input, "JobWorkContext", async (c) => {
    const row = (
      await c.query<RootRow>(
        "SELECT j.customer_id,coalesce(j.source_request_id,s.service_request_id) request_id,coalesce(j.recurrence_occurrence_id,s.recurrence_occurrence_id) occurrence_id,a.quote_id,NULL::uuid selected_quote_id,j.id job_id,NULL::uuid order_id,j.previous_job_id FROM app.jobs j LEFT JOIN app.quote_acceptances a ON a.organization_id=j.organization_id AND a.converted_job_id=j.id LEFT JOIN app.quote_series s ON s.organization_id=a.organization_id AND s.id=a.series_id WHERE j.id=$1",
        [input.jobId],
      )
    ).rows[0];
    return row
      ? related(c, row, {
          kind: row.quote_id ? "QUOTE" : "JOB",
          id: row.quote_id ?? input.jobId,
        })
      : null;
  });
}
export function orderWorkContext(
  pool: Pool,
  input: FieldQuery & { orderId: string },
) {
  fieldId(input.orderId);
  return contextRead(pool, input, "OrderWorkContext", async (c) => {
    const row = (
      await c.query<RootRow>(
        "SELECT o.customer_id,coalesce(o.source_request_id,s.service_request_id) request_id,coalesce(o.recurrence_occurrence_id,s.recurrence_occurrence_id) occurrence_id,a.quote_id,NULL::uuid selected_quote_id,NULL::uuid job_id,o.id order_id,NULL::uuid previous_job_id FROM app.production_orders o LEFT JOIN app.quote_acceptances a ON a.organization_id=o.organization_id AND a.converted_order_id=o.id LEFT JOIN app.quote_series s ON s.organization_id=a.organization_id AND s.id=a.series_id WHERE o.id=$1",
        [input.orderId],
      )
    ).rows[0];
    return row
      ? related(c, row, {
          kind: row.quote_id ? "QUOTE" : "PRODUCTION_ORDER",
          id: row.quote_id ?? input.orderId,
        })
      : null;
  });
}
export function quoteWorkContext(
  pool: Pool,
  input: FieldQuery & { quoteId: string },
) {
  fieldId(input.quoteId);
  return contextRead(pool, input, "QuoteWorkContext", async (c) => {
    const row = (
      await c.query<RootRow>(
        "SELECT s.customer_id,s.service_request_id request_id,s.recurrence_occurrence_id occurrence_id,a.quote_id,q.id selected_quote_id,a.converted_job_id job_id,a.converted_order_id order_id,NULL::uuid previous_job_id FROM app.quotes q JOIN app.quote_series s ON s.organization_id=q.organization_id AND s.id=q.series_id LEFT JOIN app.quote_acceptances a ON a.organization_id=s.organization_id AND a.series_id=s.id WHERE q.id=$1",
        [input.quoteId],
      )
    ).rows[0];
    return row
      ? related(
          c,
          row,
          row.quote_id ? { kind: "QUOTE", id: row.quote_id } : null,
        )
      : null;
  });
}
export function receivableWorkContext(
  pool: Pool,
  input: FieldQuery & { receivableId: string },
) {
  fieldId(input.receivableId);
  return contextRead(pool, input, "ReceivableWorkContext", async (c) => {
    const row = (
      await c.query<RootRow & { origin_kind: string; origin_key: string }>(
        "SELECT r.customer_id,coalesce(j.source_request_id,o.source_request_id,s.service_request_id) request_id,r.recurrence_occurrence_id occurrence_id,r.source_quote_id quote_id,NULL::uuid selected_quote_id,coalesce(r.source_job_id,a.converted_job_id) job_id,coalesce(r.source_order_id,a.converted_order_id) order_id,j.previous_job_id,r.origin_kind,r.origin_key FROM app.receivables r LEFT JOIN app.quote_acceptances a ON a.organization_id=r.organization_id AND a.quote_id=r.source_quote_id LEFT JOIN app.quote_series s ON s.organization_id=a.organization_id AND s.id=a.series_id LEFT JOIN app.jobs j ON j.organization_id=r.organization_id AND j.id=coalesce(r.source_job_id,a.converted_job_id) LEFT JOIN app.production_orders o ON o.organization_id=r.organization_id AND o.id=coalesce(r.source_order_id,a.converted_order_id) WHERE r.id=$1",
        [input.receivableId],
      )
    ).rows[0];
    if (!row) return null;
    const kind = row.origin_kind;
    const origin: WorkOrigin | null =
      kind === "QUOTE" || kind === "JOB" || kind === "PRODUCTION_ORDER"
        ? { kind, id: row.origin_key }
        : null;
    return related(c, row, origin);
  });
}
