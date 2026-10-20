import { randomUUID } from "node:crypto";
import { runTestSql } from "./postgres";
import type { FinanceFixture } from "./corrections";
/** Independent immutable-history oracle. Only the fixture administrator seeds
 * synthetic past snapshots; every report assertion uses app_user_runtime.
 * All CHECK/unique constraints remain enabled. Replica mode is transaction local
 * so command/immutability triggers do not reject importing synthetic history. */
export function seedAnalytics(f: FinanceFixture, sql: string): void {
  runTestSql(
    `BEGIN; SET LOCAL session_replication_role=replica; ${sql} COMMIT;`,
  );
}
export function literal(v: string): string {
  return `'${v.replaceAll("'", "''")}'`;
}
export function common(
  f: FinanceFixture,
  id: string,
  at = "2026-08-01T00:00:00Z",
) {
  return `${literal(id)},${literal(f.organizationId)},${literal(at)},'IMPORT',gen_random_uuid(),gen_random_uuid()`;
}
export const commonColumns =
  "id,organization_id,created_at,provenance_source,correlation_id,client_operation_id";
export function jobSql(
  f: FinanceFixture,
  {
    id = randomUUID(),
    customer = f.customerId,
    status = "COMPLETED",
    ready = "2026-09-07T13:00:00Z",
    completed = "2026-09-09T13:00:00Z",
    previous,
  }: {
    id?: string;
    customer?: string;
    status?: "DRAFT" | "READY" | "COMPLETED";
    ready?: string;
    completed?: string;
    previous?: string;
  } = {},
) {
  return {
    id,
    sql: `INSERT INTO app.jobs(${commonColumns},customer_id,public_number,title,description,status,ready_at,started_at,completed_at,delivery_acknowledged_at,no_visit_exception_reason,previous_job_id,return_reason) VALUES(${common(f, id)},${literal(customer)},${literal(id)},'Serviço histórico','Entrega reconhecida',${literal(status)},${status === "DRAFT" ? "NULL" : literal(ready)},${status === "COMPLETED" ? literal(ready) : "NULL"},${status === "COMPLETED" ? literal(completed) : "NULL"},${status === "COMPLETED" ? literal(completed) : "NULL"},${status === "COMPLETED" ? "'Entrega sem visita reconhecida'" : "NULL"},${previous ? literal(previous) : "NULL"},${previous ? "'Garantia'" : "NULL"});`,
  };
}
export function visitSql(
  f: FinanceFixture,
  jobId: string,
  {
    id = randomUUID(),
    status = "COMPLETED",
    kind = "FIRST",
    start = "2026-09-09T13:00:00Z",
    end = "2026-09-09T15:00:00Z",
  }: {
    id?: string;
    status?: "SCHEDULED" | "COMPLETED" | "NO_SHOW";
    kind?: "FIRST" | "RETURN";
    start?: string;
    end?: string;
  } = {},
) {
  return {
    id,
    sql: `INSERT INTO app.visits(${commonColumns},job_id,kind,status,scheduled_start,scheduled_end,started_at,completed_at,closed_at,address_snapshot) VALUES(${common(f, id)},${literal(jobId)},${literal(kind)},${literal(status)},${literal(start)},${literal(end)},${status === "COMPLETED" ? literal(start) : "NULL"},${status === "COMPLETED" ? literal(end) : "NULL"},${status === "SCHEDULED" ? "NULL" : literal(end)},'Endereço de teste');`,
  };
}
export function seriesSql(f: FinanceFixture, id = randomUUID()) {
  return {
    id,
    sql: `INSERT INTO app.quote_series(${commonColumns},customer_id,public_number) VALUES(${common(f, id, "2026-09-01T03:00:00Z")},${literal(f.customerId)},${literal(id)});`,
  };
}
export function quoteSql(
  f: FinanceFixture,
  seriesId: string,
  {
    id = randomUUID(),
    revision = 1,
    previous,
    status = "SENT",
    amount = "10000",
    sent = "2026-09-01T10:00:00Z",
    rejected,
  }: {
    id?: string;
    revision?: number;
    previous?: string;
    status?: "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "SUPERSEDED";
    amount?: string;
    sent?: string;
    rejected?: string;
  } = {},
) {
  return {
    id,
    sql: `INSERT INTO app.quotes(${commonColumns},series_id,revision_no,supersedes_id,status,currency,total_minor,terms,customer_name_snapshot,template_version,presented_snapshot,snapshot_sha256,sent_at,valid_until,rejected_at,superseded_at) VALUES(${common(f, id)},${literal(seriesId)},${revision},${previous ? literal(previous) : "NULL"},${literal(status)},'BRL',${literal(amount)},'Condições','Cliente','quote-v1',${status === "DRAFT" ? "NULL" : "'{}'::jsonb"},${status === "DRAFT" ? "NULL" : "decode(repeat('ab',32),'hex')"},${status === "DRAFT" ? "NULL" : literal(sent)},${status === "DRAFT" ? "NULL" : "'2026-12-31T00:00:00Z'"},${rejected ? literal(rejected) : "NULL"},${status === "SUPERSEDED" ? "'2026-09-02T10:00:00Z'" : "NULL"});`,
  };
}
export function acceptanceSql(
  f: FinanceFixture,
  seriesId: string,
  quoteId: string,
  at = "2026-09-01T16:00:00Z",
) {
  const id = randomUUID();
  return `INSERT INTO app.quote_acceptances(${commonColumns},series_id,quote_id,accepted_at,channel,acceptor_name,snapshot_sha256,presented_snapshot) VALUES(${common(f, id, at)},${literal(seriesId)},${literal(quoteId)},${literal(at)},'MANUAL','Cliente',decode(repeat('ab',32),'hex'),'{}');`;
}
export function orderSql(
  f: FinanceFixture,
  {
    id = randomUUID(),
    customer = f.customerId,
    status = "IN_PROGRESS",
    ready = "2026-09-01T10:00:00Z",
    delivered = "2026-09-04T10:00:00Z",
    due = "2026-09-04",
  }: {
    id?: string;
    customer?: string;
    status?: "IN_PROGRESS" | "DELIVERED" | "CANCELLED";
    ready?: string;
    delivered?: string;
    due?: string;
  } = {},
) {
  return {
    id,
    sql: `INSERT INTO app.production_orders(${commonColumns},customer_id,public_number,title,status,due_date,template_version,ready_at,started_at,ready_for_delivery_at,delivered_at,cancelled_at) VALUES(${common(f, id)},${literal(customer)},${literal(id)},'Uniformes',${literal(status)},${literal(due)},'v1',${literal(ready)},${literal(ready)},${status === "DELIVERED" ? literal(delivered) : "NULL"},${status === "DELIVERED" ? literal(delivered) : "NULL"},${status === "CANCELLED" ? literal(delivered) : "NULL"});`,
  };
}
export function itemSql(
  f: FinanceFixture,
  orderId: string,
  planned = "100",
  unit = "UN",
  position = 1,
) {
  const id = randomUUID();
  return {
    id,
    sql: `INSERT INTO app.production_items(${commonColumns},order_id,position,description,unit,quantity_scale,planned_quantity) VALUES(${common(f, id)},${literal(orderId)},${position},'Item ${position}',${literal(unit)},${unit === "UN" ? 0 : 3},${literal(planned)});`,
  };
}
export function operationSql(
  f: FinanceFixture,
  orderId: string,
  sequence = 1,
  status: "IN_PROGRESS" | "COMPLETED" | "PENDING" = "COMPLETED",
  member = f.membershipId,
) {
  const id = randomUUID();
  return {
    id,
    sql: `INSERT INTO app.production_operations(${commonColumns},order_id,sequence_no,name,required,status,responsible_membership_id,started_at,completed_at) VALUES(${common(f, id)},${literal(orderId)},${sequence},'Etapa ${sequence}',true,${literal(status)},${literal(member)},${status === "PENDING" ? "NULL" : sequence === 1 ? "'2026-09-01T10:00:00Z'" : "'2026-09-02T16:00:00Z'"},${status === "COMPLETED" ? (sequence === 1 ? "'2026-09-02T15:00:00Z'" : "'2026-09-03T15:00:00Z'") : "NULL"});`,
  };
}
export function eventSql(
  f: FinanceFixture,
  orderId: string,
  itemId: string,
  opId: string,
  kind: string,
  quantity: string,
  {
    at = "2026-09-02T12:00:00Z",
    original,
    unit = "UN",
  }: { at?: string; original?: string; unit?: string } = {},
) {
  const id = randomUUID();
  return {
    id,
    sql: `INSERT INTO app.production_quantity_events(${commonColumns},order_id,item_id,operation_id,unit,kind,quantity,occurred_at,original_event_id,reason) VALUES(${common(f, id)},${literal(orderId)},${literal(itemId)},${literal(opId)},${literal(unit)},${literal(kind)},${literal(quantity)},${literal(at)},${original ? literal(original) : "NULL"},'Histórico sintético verificado');`,
  };
}
export function ruleSql(f: FinanceFixture) {
  const id = randomUUID();
  return {
    id,
    sql: `INSERT INTO app.recurrence_rules(${commonColumns},customer_id,description,interval_unit,interval_count,anchor_date,timezone,status,revision_no,effective_from) VALUES(${common(f, id)},${literal(f.customerId)},'Manutenção','MONTH',1,'2026-09-01','America/Sao_Paulo','DISABLED',1,'2026-09-01');`,
  };
}
export function occurrenceSql(
  f: FinanceFixture,
  ruleId: string,
  date: string,
  {
    status = "DUE",
    snooze,
    job,
  }: {
    status?: "DUE" | "SNOOZED" | "CONVERTED" | "DISMISSED";
    snooze?: string;
    job?: string;
  } = {},
) {
  const id = randomUUID();
  return {
    id,
    sql: `INSERT INTO app.recurrence_occurrences(${commonColumns},rule_id,rule_revision_no,customer_id,nominal_due_date,timezone,description_snapshot,status,snoozed_until,converted_at,converted_job_id,dismissed_at,dismiss_reason) VALUES(${common(f, id)},${literal(ruleId)},1,${literal(f.customerId)},${literal(date)},'America/Sao_Paulo','Manutenção',${literal(status)},${snooze ? literal(snooze) : "NULL"},${status === "CONVERTED" ? "'2026-09-03T10:00:00Z'" : "NULL"},${job ? literal(job) : "NULL"},${status === "DISMISSED" ? "'2026-09-04T10:00:00Z'" : "NULL"},${status === "DISMISSED" ? "'Dispensa explícita'" : "NULL"});`,
  };
}
