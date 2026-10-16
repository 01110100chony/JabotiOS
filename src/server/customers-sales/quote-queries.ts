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
        converted_at: Date | null;
      }>(
        "SELECT id,converted_series_id,converted_at FROM app.service_requests WHERE id=$1",
        [input.requestId],
      );
      const row = r.rows[0];
      return row
        ? {
            requestId: row.id,
            seriesId: row.converted_series_id,
            convertedAt: row.converted_at?.toISOString() ?? null,
          }
        : null;
    },
  );
}
