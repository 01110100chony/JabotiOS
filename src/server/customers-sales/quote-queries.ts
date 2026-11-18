import "server-only";
import type { Pool } from "pg";
import { withTransactionContext } from "../db/transaction-context";
import type { QuoteRow, SeriesRow } from "./quote-commands";
type TenantQuery = Readonly<{ organizationId: string; verifiedUserId: string }>;
export async function quoteOpportunity(
  pool: Pool,
  input: TenantQuery & { seriesId: string },
): Promise<SeriesRow | null> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "QuoteOpportunity",
    },
    async (c) => {
      const r = await c.query<SeriesRow>(
        "SELECT id,organization_id,customer_id,service_request_id,public_number,version FROM app.quote_series WHERE id=$1",
        [input.seriesId],
      );
      return r.rows[0] ?? null;
    },
  );
}
export async function quoteSeriesHistory(
  pool: Pool,
  input: TenantQuery & { seriesId: string },
): Promise<QuoteRow[]> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "QuoteSeriesHistory",
    },
    async (c) => {
      const r = await c.query<QuoteRow>(
        "SELECT id,organization_id,series_id,version,revision_no,supersedes_id,status,currency,total_minor,terms,customer_name_snapshot,customer_document_snapshot,customer_address_snapshot,template_version,valid_until FROM app.quotes WHERE series_id=$1 ORDER BY revision_no",
        [input.seriesId],
      );
      return r.rows;
    },
  );
}
export type QuoteLineRow = Readonly<{
  id: string;
  quote_id: string;
  version: string;
  position: number;
  catalog_item_id: string | null;
  description: string;
  unit: string;
  quantity_scale: number;
  quantity: string;
  unit_price_minor: string;
  discount_minor: string;
  line_total_minor: string;
  currency: "BRL";
}>;
export async function quoteLines(
  pool: Pool,
  input: TenantQuery & { quoteId: string },
): Promise<QuoteLineRow[]> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "QuoteLines",
    },
    async (c) => {
      const r = await c.query<QuoteLineRow>(
        "SELECT id,quote_id,version,position,catalog_item_id,description,unit,quantity_scale,quantity,unit_price_minor,discount_minor,line_total_minor,currency FROM app.quote_items WHERE quote_id=$1 ORDER BY position,id",
        [input.quoteId],
      );
      return r.rows;
    },
  );
}
export type CapabilityMetadata = Readonly<{
  id: string;
  quote_id: string;
  version: string;
  action: "VIEW_QUOTE" | "ACCEPT_QUOTE";
  expires_at: Date;
  revoked_at: Date | null;
  consumed_at: Date | null;
}>;
export async function quoteCapabilityMetadata(
  pool: Pool,
  input: TenantQuery & { quoteId: string },
): Promise<CapabilityMetadata[]> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "QuoteCapabilityMetadata",
    },
    async (c) => {
      const r = await c.query<CapabilityMetadata>(
        "SELECT id,quote_id,version,action,expires_at,revoked_at,consumed_at FROM app.public_capabilities WHERE quote_id=$1 ORDER BY created_at,id",
        [input.quoteId],
      );
      return r.rows;
    },
  );
}
export async function requestConversion(
  pool: Pool,
  input: TenantQuery & { requestId: string },
): Promise<{
  requestId: string;
  seriesId: string | null;
  jobId: string | null;
  orderId: string | null;
  convertedAt: string | null;
} | null> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "RequestConversion",
    },
    async (c) => {
      const r = await c.query<{
        id: string;
        converted_series_id: string | null;
        converted_job_id: string | null;
        converted_order_id: string | null;
        converted_at: Date | null;
      }>(
        "SELECT id,converted_series_id,converted_job_id,converted_order_id,converted_at FROM app.service_requests WHERE id=$1",
        [input.requestId],
      );
      const row = r.rows[0];
      return row
        ? {
            requestId: row.id,
            seriesId: row.converted_series_id,
            jobId: row.converted_job_id,
            orderId: row.converted_order_id,
            convertedAt: row.converted_at?.toISOString() ?? null,
          }
        : null;
    },
  );
}

export async function acceptedExecution(
  pool: Pool,
  input: TenantQuery & { quoteId: string },
): Promise<{
  acceptanceId: string;
  version: string;
  jobId: string | null;
  orderId: string | null;
  convertedAt: string | null;
} | null> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "AcceptedExecution",
    },
    async (c) => {
      const r = await c.query<{
          id: string;
          version: string;
          converted_job_id: string | null;
          converted_order_id: string | null;
          converted_at: Date | null;
        }>(
          "SELECT id,version,converted_job_id,converted_order_id,converted_at FROM app.quote_acceptances WHERE quote_id=$1",
          [input.quoteId],
        ),
        a = r.rows[0];
      return a
        ? {
            acceptanceId: a.id,
            version: a.version,
            jobId: a.converted_job_id,
            orderId: a.converted_order_id,
            convertedAt: a.converted_at?.toISOString() ?? null,
          }
        : null;
    },
  );
}
export type QuoteDetail = QuoteRow &
  Readonly<{
    public_number: string;
    series_version: string;
    presented_snapshot: unknown | null;
    snapshot_sha256: Buffer | null;
    sent_at: Date | null;
    pdf_id: string | null;
    pdf_status: string | null;
    outbox_id: string | null;
    outbox_status: string | null;
    outbox_version: string | null;
    acceptance_id: string | null;
  }>;
export async function presentedQuote(
  pool: Pool,
  input: TenantQuery & { quoteId: string },
): Promise<QuoteDetail | null> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "PresentedQuote",
    },
    async (c) => {
      const r = await c.query<QuoteDetail>(
        `SELECT q.id,q.organization_id,q.series_id,q.version,q.revision_no,q.supersedes_id,q.status,q.currency,q.total_minor::text,q.terms,q.customer_name_snapshot,q.customer_document_snapshot,q.customer_address_snapshot,q.template_version,q.valid_until,q.presented_snapshot,q.snapshot_sha256,q.sent_at,s.public_number,s.version::text AS series_version,p.id AS pdf_id,p.status AS pdf_status,m.id AS outbox_id,m.status AS outbox_status,m.version::text AS outbox_version,a.id AS acceptance_id
 FROM app.quotes q JOIN app.quote_series s ON s.organization_id=q.organization_id AND s.id=q.series_id
 LEFT JOIN LATERAL(SELECT o.id,o.status FROM app.quote_attachments l JOIN app.stored_objects o ON o.organization_id=l.organization_id AND o.id=l.stored_object_id WHERE l.organization_id=q.organization_id AND l.quote_id=q.id AND l.purpose='PDF' AND o.intended_use='QUOTE_PDF' ORDER BY CASE o.status WHEN 'READY' THEN 0 WHEN 'PENDING' THEN 1 ELSE 2 END,o.created_at DESC,o.id LIMIT 1)p ON true
 LEFT JOIN app.outbox_messages m ON m.organization_id=q.organization_id AND m.message_type='QUOTE_PDF' AND m.idempotency_key='quote-pdf:'||q.id::text||':'||encode(q.snapshot_sha256,'hex')
 LEFT JOIN app.quote_acceptances a ON a.organization_id=q.organization_id AND a.series_id=q.series_id
 WHERE q.id=$1`,
        [input.quoteId],
      );
      return r.rows[0] ?? null;
    },
  );
}
export async function quoteOpportunities(
  pool: Pool,
  input: TenantQuery & { limit?: number; offset?: number },
): Promise<
  ReadonlyArray<{
    series_id: string;
    quote_id: string;
    public_number: string;
    customer_name_snapshot: string;
    revision_no: number;
    status: string;
    total_minor: string;
  }>
> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "QuoteOpportunity",
    },
    async (c) =>
      (
        await c.query<{
          series_id: string;
          quote_id: string;
          public_number: string;
          customer_name_snapshot: string;
          revision_no: number;
          status: string;
          total_minor: string;
        }>(
          `SELECT s.id AS series_id,q.id AS quote_id,s.public_number,q.customer_name_snapshot,q.revision_no,CASE WHEN q.status='SENT' AND q.valid_until<=statement_timestamp() THEN 'EXPIRED' ELSE q.status END AS status,q.total_minor::text FROM app.quote_series s JOIN LATERAL(SELECT id,customer_name_snapshot,revision_no,status,valid_until,total_minor FROM app.quotes WHERE organization_id=s.organization_id AND series_id=s.id ORDER BY revision_no DESC LIMIT 1)q ON true ORDER BY s.created_at DESC,s.id LIMIT $1 OFFSET $2`,
          [
            Math.max(1, Math.min(input.limit ?? 25, 100)),
            Math.max(0, input.offset ?? 0),
          ],
        )
      ).rows,
  );
}
