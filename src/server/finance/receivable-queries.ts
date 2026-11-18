import "server-only";
import type { Pool, PoolClient } from "pg";
import { withTransactionContext } from "../db/transaction-context";
import {
  requireFinance,
  financeId,
  type ReceivableSource,
} from "./receivables";

export type FinanceQuery = { organizationId: string; verifiedUserId: string };
export function financeQuery<T>(
  pool: Pool,
  input: FinanceQuery,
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
      await requireFinance(c);
      return work(c);
    },
  );
}
export type ReceivableBalance = {
  id: string;
  customer_id: string;
  public_number: string;
  currency: string;
  principal_minor: string;
  allocated_minor: string;
  outstanding_minor: string;
  status: string;
  overdue: boolean;
  issued_at: string;
  due_date: string;
  description: string;
  customer_name_snapshot: string;
  origin_kind: string;
  origin_key: string;
  installment_no: number;
};
const columns =
  "r.id,r.customer_id,r.public_number,r.currency,r.principal_minor::text,b.allocated_minor::text,b.outstanding_minor::text,b.status,r.issued_at::text,r.due_date::text,r.description,r.customer_name_snapshot,r.origin_kind,r.origin_key,r.installment_no,(b.outstanding_minor>0 AND r.due_date<(transaction_timestamp() AT TIME ZONE o.timezone)::date) AS overdue";
const joins =
  "FROM app.receivables r JOIN app_read.receivable_balances b ON b.organization_id=r.organization_id AND b.receivable_id=r.id JOIN app.organizations o ON o.id=r.organization_id";
export function receivableBalance(
  pool: Pool,
  input: FinanceQuery & { receivableId: string },
) {
  financeId(input.receivableId);
  return financeQuery(
    pool,
    input,
    "ReceivableBalance",
    async (c) =>
      (
        await c.query<ReceivableBalance>(
          `SELECT ${columns} ${joins} WHERE r.id=$1`,
          [input.receivableId],
        )
      ).rows[0] ?? null,
  );
}
export function receivables(
  pool: Pool,
  input: FinanceQuery & {
    offset?: number;
    limit?: number;
    overdueOnly?: boolean;
    outstandingOnly?: boolean;
    customerId?: string;
    origin?: { kind: "QUOTE" | "JOB" | "PRODUCTION_ORDER"; id: string };
  },
) {
  if (input.customerId) financeId(input.customerId);
  if (input.origin) financeId(input.origin.id);
  return financeQuery(
    pool,
    input,
    input.overdueOnly ? "OverdueReceivables" : "ReceivableBalance",
    async (c) =>
      (
        await c.query<ReceivableBalance>(
          `SELECT ${columns} ${joins} WHERE (NOT $1 OR (b.outstanding_minor>0 AND r.due_date<(transaction_timestamp() AT TIME ZONE o.timezone)::date)) AND (NOT $4 OR b.outstanding_minor>0) AND ($5::uuid IS NULL OR r.customer_id=$5) AND ($6::text IS NULL OR (r.origin_kind=$6 AND r.origin_key=$7)) ORDER BY r.due_date,r.id LIMIT $2 OFFSET $3`,
          [
            input.overdueOnly ?? false,
            Math.max(1, Math.min(input.limit ?? 25, 100)),
            Math.max(0, input.offset ?? 0),
            input.outstandingOnly ?? false,
            input.customerId ?? null,
            input.origin?.kind ?? null,
            input.origin?.id ?? null,
          ],
        )
      ).rows,
  );
}
export const overdueReceivables = (
  pool: Pool,
  input: FinanceQuery & { limit?: number; offset?: number },
) => receivables(pool, { ...input, overdueOnly: true });
export function customerOutstanding(
  pool: Pool,
  input: FinanceQuery & { customerId: string },
) {
  financeId(input.customerId);
  return financeQuery(
    pool,
    input,
    "CustomerOutstanding",
    async (c) =>
      (
        await c.query<{ outstanding_minor: string; overdue_minor: string }>(
          "SELECT coalesce(sum(b.outstanding_minor),0)::text AS outstanding_minor,coalesce(sum(b.outstanding_minor) FILTER(WHERE r.due_date<(transaction_timestamp() AT TIME ZONE o.timezone)::date),0)::text AS overdue_minor FROM app.receivables r JOIN app_read.receivable_balances b ON b.organization_id=r.organization_id AND b.receivable_id=r.id JOIN app.organizations o ON o.id=r.organization_id WHERE r.customer_id=$1",
          [input.customerId],
        )
      ).rows[0],
  );
}
export function issueSourceContext(
  pool: Pool,
  input: FinanceQuery & { source: ReceivableSource },
) {
  const source = input.source;
  return financeQuery(pool, input, "ReceivableBalance", async (c) => {
    if (source.kind === "MANUAL") return null;
    financeId(source.id);
    if (source.kind === "JOB")
      return (
        (
          await c.query<{ customer_id: string; label: string }>(
            "SELECT customer_id,title AS label FROM app.jobs WHERE id=$1",
            [source.id],
          )
        ).rows[0] ?? null
      );
    if (source.kind === "PRODUCTION_ORDER")
      return (
        (
          await c.query<{ customer_id: string; label: string }>(
            "SELECT customer_id,title AS label FROM app.production_orders WHERE id=$1",
            [source.id],
          )
        ).rows[0] ?? null
      );
    return (
      (
        await c.query<{ customer_id: string; label: string }>(
          "SELECT s.customer_id,s.public_number AS label FROM app.quotes q JOIN app.quote_series s ON s.organization_id=q.organization_id AND s.id=q.series_id JOIN app.quote_acceptances a ON a.organization_id=q.organization_id AND a.quote_id=q.id WHERE q.id=$1",
          [source.id],
        )
      ).rows[0] ?? null
    );
  });
}
