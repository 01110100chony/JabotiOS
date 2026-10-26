import "server-only";

import type { Pool } from "pg";
import { fieldId } from "../execution/field-commands";

import { withTransactionContext } from "../db/transaction-context";
import type {
  ServiceRequestRow,
  ServiceRequestSource,
  ServiceRequestStatus,
} from "./intake-commands";

export type OpenIntakeItem = Readonly<{
  id: string;
  organizationId: string;
  version: string;
  customerId: string | null;
  customerDisplayName: string | null;
  convertedSeriesId: string | null;
  convertedJobId: string | null;
  convertedOrderId: string | null;
  occurrenceId: string | null;
  convertedQuoteId: string | null;
  convertedAt: string | null;
  description: string;
  source: ServiceRequestSource;
  status: ServiceRequestStatus;
  qualifiedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

export type OpenIntakeFilter = Readonly<{
  organizationId: string;
  verifiedUserId: string;
  status?: "OPEN" | "QUALIFIED" | "ALL_OPEN";
  limit?: number;
  offset?: number;
}>;

export async function openIntake(
  pool: Pool,
  filter: OpenIntakeFilter,
): Promise<OpenIntakeItem[]> {
  const limit = Math.max(1, Math.min(filter.limit ?? 50, 100));
  const offset = Math.max(0, filter.offset ?? 0);

  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: filter.organizationId,
      userId: filter.verifiedUserId,
      commandName: "OpenIntake",
    },
    async (client) => {
      let statusCondition = "sr.status IN ('OPEN', 'QUALIFIED')";
      if (filter.status === "OPEN") {
        statusCondition = "sr.status = 'OPEN'";
      } else if (filter.status === "QUALIFIED") {
        statusCondition = "sr.status = 'QUALIFIED'";
      }

      const result = await client.query<
        ServiceRequestRow & {
          customer_display_name: string | null;
          converted_order_id: string | null;
          recurrence_occurrence_id: string | null;
          converted_quote_id: string | null;
        }
      >(
        `SELECT sr.id, sr.organization_id, sr.version, sr.customer_id, sr.description,
                sr.source, sr.status, sr.qualified_at, sr.closed_at, sr.converted_series_id, sr.converted_job_id, sr.converted_order_id, sr.recurrence_occurrence_id, (SELECT q.id FROM app.quotes q WHERE q.organization_id=sr.organization_id AND q.series_id=sr.converted_series_id ORDER BY (q.status='ACCEPTED') DESC,q.revision_no DESC LIMIT 1) AS converted_quote_id, sr.converted_at, sr.created_at, sr.updated_at,
                c.display_name AS customer_display_name
         FROM app.service_requests AS sr
         LEFT JOIN app.customers AS c
           ON c.id = sr.customer_id AND c.organization_id = sr.organization_id
         WHERE sr.organization_id = app_private.context_org()
           AND ${statusCondition}
         ORDER BY sr.created_at DESC, sr.id
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      );

      return result.rows.map((row) => ({
        id: row.id,
        organizationId: row.organization_id,
        version: row.version,
        customerId: row.customer_id,
        customerDisplayName: row.customer_display_name,
        convertedSeriesId: row.converted_series_id,
        convertedJobId: row.converted_job_id,
        convertedOrderId: row.converted_order_id,
        occurrenceId: row.recurrence_occurrence_id,
        convertedQuoteId: row.converted_quote_id,
        convertedAt: row.converted_at?.toISOString() ?? null,
        description: row.description,
        source: row.source,
        status: row.status,
        qualifiedAt: row.qualified_at ? row.qualified_at.toISOString() : null,
        closedAt: row.closed_at ? row.closed_at.toISOString() : null,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      }));
    },
  );
}

export async function serviceRequestById(
  pool: Pool,
  params: {
    organizationId: string;
    verifiedUserId: string;
    requestId: string;
  },
): Promise<OpenIntakeItem | null> {
  fieldId(params.requestId);
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: params.organizationId,
      userId: params.verifiedUserId,
      commandName: "OpenIntake",
    },
    async (client) => {
      const result = await client.query<
        ServiceRequestRow & {
          customer_display_name: string | null;
          converted_order_id: string | null;
          recurrence_occurrence_id: string | null;
          converted_quote_id: string | null;
        }
      >(
        `SELECT sr.id, sr.organization_id, sr.version, sr.customer_id, sr.description,
                sr.source, sr.status, sr.qualified_at, sr.closed_at, sr.converted_series_id, sr.converted_job_id, sr.converted_order_id, sr.recurrence_occurrence_id, (SELECT q.id FROM app.quotes q WHERE q.organization_id=sr.organization_id AND q.series_id=sr.converted_series_id ORDER BY (q.status='ACCEPTED') DESC,q.revision_no DESC LIMIT 1) AS converted_quote_id, sr.converted_at, sr.created_at, sr.updated_at,
                c.display_name AS customer_display_name
         FROM app.service_requests AS sr
         LEFT JOIN app.customers AS c
           ON c.id = sr.customer_id AND c.organization_id = sr.organization_id
         WHERE sr.organization_id = app_private.context_org()
           AND sr.id = $1`,
        [params.requestId],
      );

      const row = result.rows[0];
      if (!row) return null;

      return {
        id: row.id,
        organizationId: row.organization_id,
        version: row.version,
        customerId: row.customer_id,
        customerDisplayName: row.customer_display_name,
        convertedSeriesId: row.converted_series_id,
        convertedJobId: row.converted_job_id,
        convertedOrderId: row.converted_order_id,
        occurrenceId: row.recurrence_occurrence_id,
        convertedQuoteId: row.converted_quote_id,
        convertedAt: row.converted_at?.toISOString() ?? null,
        description: row.description,
        source: row.source,
        status: row.status,
        qualifiedAt: row.qualified_at ? row.qualified_at.toISOString() : null,
        closedAt: row.closed_at ? row.closed_at.toISOString() : null,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      };
    },
  );
}
