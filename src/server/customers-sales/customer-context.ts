import "server-only";
import type { Pool } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { withTransactionContext } from "../db/transaction-context";
import { fieldId } from "../execution/field-commands";
import type { TenantQueryContext } from "./crm-queries";

export const customerHistoryFilters = [
  "all",
  "field",
  "textile",
  "requests",
  "quotes",
  "finance",
  "recurrence",
  "active-field",
  "active-textile",
  "completed",
  "returns",
  "sent",
  "accepted",
  "drafts",
  "outstanding",
  "due",
] as const;
export type CustomerHistoryFilter = (typeof customerHistoryFilters)[number];
export type CustomerRecord = {
  kind: "job" | "order" | "request" | "quote" | "receivable" | "recurrence";
  id: string;
  title: string;
  reference: string | null;
  status: string;
  at: string;
  date_label: string;
  civil_date: string | null;
  timezone: string | null;
  previous_job_id: string | null;
  previous_reference: string | null;
  amount_minor: string | null;
  origin_kind: string | null;
  origin_id: string | null;
  active: boolean;
  completed: boolean;
  relevant: string | null;
  overdue: boolean;
};
type Cursor = { at: string; kind: string; id: string };
function cursor(value: string | undefined): Cursor | null {
  if (!value) return null;
  try {
    if (value.length > 400 || !/^[A-Za-z0-9_-]+$/u.test(value)) throw Error();
    const parsed: unknown = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    );
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Object.keys(parsed).sort().join(",") !== "at,id,kind" ||
      !("at" in parsed) ||
      !("id" in parsed) ||
      !("kind" in parsed) ||
      typeof parsed.at !== "string" ||
      typeof parsed.id !== "string" ||
      typeof parsed.kind !== "string"
    )
      throw Error();
    fieldId(parsed.id);
    if (
      ![
        "job",
        "order",
        "request",
        "quote",
        "receivable",
        "recurrence",
      ].includes(parsed.kind) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u.test(parsed.at) ||
      parsed.at.startsWith("0000") ||
      new Date(parsed.at).toISOString().slice(0, 23) !== parsed.at.slice(0, 23)
    )
      throw Error();
    return { at: parsed.at, kind: parsed.kind, id: parsed.id };
  } catch {
    throw new DomainCommandError("INVALID_CUSTOMER_HISTORY_CURSOR");
  }
}

// One row per source record. Dates identify the fact actually available, rather
// than claiming a full transition log. No allocation or visit joins multiply it.
const records = `WITH records AS (
 SELECT 'job'::text kind,j.id,j.title,j.public_number reference,j.status,
 coalesce(j.completed_at,j.cancelled_at,j.created_at) at,
 CASE WHEN j.status='COMPLETED' THEN 'Conclusão' WHEN j.status='CANCELLED' THEN 'Cancelamento' ELSE 'Criação' END date_label,
 NULL::text civil_date,NULL::text timezone,j.previous_job_id,p.public_number previous_reference,
 NULL::text amount_minor,NULL::text origin_kind,NULL::text origin_id,
 j.status NOT IN ('COMPLETED','CANCELLED') active,j.status='COMPLETED' completed,NULL::text relevant,false overdue
 FROM app.jobs j LEFT JOIN app.jobs p ON p.organization_id=j.organization_id AND p.id=j.previous_job_id WHERE j.customer_id=$1
 UNION ALL
 SELECT 'order',o.id,o.title,o.public_number,o.status,coalesce(o.delivered_at,o.cancelled_at,o.created_at),
 CASE WHEN o.status='DELIVERED' THEN 'Entrega encerrada' WHEN o.status='CANCELLED' THEN 'Cancelamento' ELSE 'Criação' END,
 NULL,NULL,NULL,NULL,NULL,NULL,NULL,o.status NOT IN ('DELIVERED','CANCELLED'),o.status='DELIVERED',NULL,false
 FROM app.production_orders o WHERE o.customer_id=$1
 UNION ALL
 SELECT 'request',r.id,r.description,NULL,r.status,coalesce(r.converted_at,r.created_at),
 CASE WHEN r.converted_at IS NOT NULL THEN 'Conversão' ELSE 'Criação' END,
 NULL,NULL,NULL,NULL,NULL,NULL,NULL,r.status IN ('OPEN','QUALIFIED'),false,NULL,false
 FROM app.service_requests r WHERE r.customer_id=$1
 UNION ALL
 SELECT 'quote',q.id,'Revisão '||q.revision_no,s.public_number,
 CASE WHEN q.status='SENT' AND q.valid_until<=transaction_timestamp() THEN 'EXPIRED' ELSE q.status END,
 coalesce(a.accepted_at,q.sent_at,q.created_at),
 CASE WHEN a.id IS NOT NULL THEN 'Aceite' WHEN q.sent_at IS NOT NULL THEN 'Envio registrado' ELSE 'Criação do rascunho' END,
 NULL,NULL,NULL,NULL,q.total_minor::text,NULL,NULL,false,false,
 CASE WHEN a.id IS NOT NULL AND a.converted_job_id IS NULL AND a.converted_order_id IS NULL THEN 'accepted'
 WHEN q.status='SENT' AND q.valid_until>transaction_timestamp()
 AND NOT EXISTS(SELECT 1 FROM app.quote_acceptances any_a WHERE any_a.organization_id=s.organization_id AND any_a.series_id=s.id)
 AND NOT EXISTS(SELECT 1 FROM app.quotes newer WHERE newer.organization_id=q.organization_id AND newer.series_id=q.series_id AND newer.sent_at IS NOT NULL AND newer.revision_no>q.revision_no) THEN 'sent'
 WHEN q.status='DRAFT'
 AND NOT EXISTS(SELECT 1 FROM app.quote_acceptances any_a WHERE any_a.organization_id=s.organization_id AND any_a.series_id=s.id)
 AND NOT EXISTS(SELECT 1 FROM app.quotes newer WHERE newer.organization_id=q.organization_id AND newer.series_id=q.series_id AND newer.revision_no>q.revision_no) THEN 'drafts' END,false
 FROM app.quote_series s JOIN app.quotes q ON q.organization_id=s.organization_id AND q.series_id=s.id
 LEFT JOIN app.quote_acceptances a ON a.organization_id=q.organization_id AND a.quote_id=q.id WHERE s.customer_id=$1
 UNION ALL
 SELECT 'receivable',r.id,r.description,r.public_number,b.status,r.issued_at,'Emissão',r.due_date::text,o.timezone,NULL,NULL,
 b.outstanding_minor::text,r.origin_kind,coalesce(r.source_quote_id,r.source_job_id,r.source_order_id)::text,false,false,
 CASE WHEN b.outstanding_minor>0 THEN 'outstanding' END,
 b.outstanding_minor>0 AND r.due_date<(transaction_timestamp() AT TIME ZONE o.timezone)::date
 FROM app.receivables r JOIN app_read.receivable_balances b ON b.organization_id=r.organization_id AND b.receivable_id=r.id
 JOIN app.organizations o ON o.id=r.organization_id WHERE r.customer_id=$1
 UNION ALL
 SELECT 'recurrence',r.id,r.description_snapshot,NULL,r.status,
 coalesce(r.converted_at,r.dismissed_at,coalesce(r.snoozed_until,r.nominal_due_date)::timestamp AT TIME ZONE r.timezone),
 CASE WHEN r.converted_at IS NOT NULL THEN 'Conversão' WHEN r.dismissed_at IS NOT NULL THEN 'Dispensa' ELSE 'Data de tratamento' END,
 coalesce(r.snoozed_until,r.nominal_due_date)::text,r.timezone,NULL,NULL,NULL,NULL,NULL,false,false,
 CASE WHEN r.status IN ('DUE','SNOOZED') THEN CASE WHEN coalesce(r.snoozed_until,r.nominal_due_date)>(transaction_timestamp() AT TIME ZONE r.timezone)::date THEN 'future' ELSE 'due' END END,
 r.status IN ('DUE','SNOOZED') AND coalesce(r.snoozed_until,r.nominal_due_date)<(transaction_timestamp() AT TIME ZONE r.timezone)::date
 FROM app.recurrence_occurrences r WHERE r.customer_id=$1
) `;
const columns =
  "kind,id,title,reference,status,to_char(at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') at,date_label,civil_date,timezone,previous_job_id,previous_reference,amount_minor,origin_kind,origin_id,active,completed,relevant,overdue";
const predicate = `($2='all' OR ($2='field' AND kind='job') OR ($2='textile' AND kind='order') OR ($2='requests' AND kind='request') OR ($2='quotes' AND kind='quote') OR ($2='finance' AND kind='receivable') OR ($2='recurrence' AND kind='recurrence') OR ($2='active-field' AND kind='job' AND active) OR ($2='active-textile' AND kind='order' AND active) OR ($2='completed' AND completed) OR ($2='returns' AND previous_job_id IS NOT NULL) OR ($2 IN ('sent','accepted','drafts','outstanding','due') AND relevant=$2))`;
export type CustomerContext = {
  activeField: CustomerRecord[];
  activeTextile: CustomerRecord[];
  recent: CustomerRecord[];
  returns: CustomerRecord[];
  sent: CustomerRecord[];
  accepted: CustomerRecord[];
  drafts: CustomerRecord[];
  outstanding: CustomerRecord[];
  due: CustomerRecord[];
  next: CustomerRecord | null;
  history: CustomerRecord[];
  hasMore: boolean;
  nextCursor: string | null;
  filter: CustomerHistoryFilter;
};
export function customerContext(
  pool: Pool,
  input: TenantQueryContext & {
    customerId: string;
    filter?: string;
    cursor?: string;
  },
) {
  fieldId(input.customerId);
  const filter = customerHistoryFilters.find(
    (f) => f === (input.filter ?? "all"),
  );
  if (!filter) throw new DomainCommandError("INVALID_CUSTOMER_HISTORY_FILTER");
  const after = cursor(input.cursor);
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "CustomerHistory",
    },
    async (c): Promise<CustomerContext | null> => {
      if (
        !(
          await c.query<{ allowed: boolean }>(
            "SELECT app_private.field_management() AND app_private.organization_is_operational() allowed",
          )
        ).rows[0]?.allowed
      )
        throw new DomainCommandError("FORBIDDEN");
      await c.query("SET LOCAL statement_timeout='8s'");
      if (
        !(
          await c.query<{ id: string }>(
            "SELECT id FROM app.customers WHERE id=$1",
            [input.customerId],
          )
        ).rows[0]
      )
        return null;
      const previews = (
        await c.query<CustomerRecord & { group_name: string }>(
          records +
            `SELECT ${columns},group_name FROM (
      SELECT r.*,g.group_name,row_number() OVER(PARTITION BY g.group_name ORDER BY CASE WHEN g.group_name IN ('due','next','outstanding') THEN r.civil_date END ASC,CASE WHEN g.group_name IN ('due','next','outstanding') THEN r.id END ASC,r.at DESC,r.kind DESC,r.id DESC) position
      FROM records r CROSS JOIN LATERAL(VALUES
        ('activeField',r.kind='job' AND r.active),('activeTextile',r.kind='order' AND r.active),
        ('recent',r.completed),('returns',r.previous_job_id IS NOT NULL),
        ('sent',r.relevant='sent'),('accepted',r.relevant='accepted'),('drafts',r.relevant='drafts'),
        ('outstanding',r.relevant='outstanding'),('due',r.relevant='due'),('next',r.relevant='future')
      )g(group_name,eligible) WHERE g.eligible
    ) previews WHERE position<=CASE WHEN group_name='recent' THEN 3 WHEN group_name='next' THEN 1 ELSE 6 END
    ORDER BY group_name,position`,
          [input.customerId],
        )
      ).rows;
      const page = (
        await c.query<CustomerRecord>(
          records +
            `SELECT ${columns} FROM records WHERE ${predicate} AND ($3::timestamptz IS NULL OR (at,kind,id)<($3,$4::text,$5::uuid)) ORDER BY at DESC,kind DESC,id DESC LIMIT 26`,
          [
            input.customerId,
            filter,
            after?.at ?? null,
            after?.kind ?? null,
            after?.id ?? null,
          ],
        )
      ).rows;
      const history = page.slice(0, 25),
        last = history.at(-1);
      const group = (name: string) =>
        previews.filter((r) => r.group_name === name);
      return {
        activeField: group("activeField"),
        activeTextile: group("activeTextile"),
        recent: group("recent"),
        returns: group("returns"),
        sent: group("sent"),
        accepted: group("accepted"),
        drafts: group("drafts"),
        outstanding: group("outstanding"),
        due: group("due"),
        next: group("next")[0] ?? null,
        history,
        hasMore: page.length > 25,
        nextCursor:
          page.length > 25 && last
            ? Buffer.from(
                JSON.stringify({ at: last.at, kind: last.kind, id: last.id }),
              ).toString("base64url")
            : null,
        filter,
      };
    },
    "REPEATABLE_READ_READ_ONLY",
  );
}
