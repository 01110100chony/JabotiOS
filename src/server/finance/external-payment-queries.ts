import "server-only";
import type { Pool } from "pg";
import { financeQuery, type FinanceQuery } from "./receivable-queries";
import { financeId } from "./receivables";
import { providerTime } from "./external-payments";
export function connectedAccountMetadata(pool: Pool, i: FinanceQuery) {
  return financeQuery(
    pool,
    i,
    "ConnectedAccountMetadata",
    async (c) =>
      (
        await c.query<{
          id: string;
          environment: string;
          provider_key: string;
          external_account_id: string;
          status: string;
          connected_at: string;
        }>(
          "SELECT id,environment,provider_key,external_account_id,status,connected_at::text FROM app.integration_accounts ORDER BY connected_at DESC,id LIMIT 50",
        )
      ).rows,
  );
}
export function attemptHistory(
  pool: Pool,
  i: FinanceQuery & { receivableId: string; offset?: number },
) {
  return financeQuery(
    pool,
    i,
    "AttemptHistory",
    async (c) =>
      (
        await c.query<{
          id: string;
          integration_account_id: string;
          requested_minor: string;
          currency: string;
          method: string;
          status: string;
          expires_at: string | null;
          external_resource_id: string | null;
        }>(
          "SELECT id,integration_account_id,requested_minor::text,currency,method,status,expires_at::text,external_resource_id FROM app.payment_attempts WHERE receivable_id=$1 ORDER BY created_at DESC,id LIMIT 50 OFFSET $2",
          [financeId(i.receivableId), Math.max(0, i.offset ?? 0)],
        )
      ).rows,
  );
}
export function pendingAttempts(pool: Pool, i: FinanceQuery) {
  return financeQuery(
    pool,
    i,
    "PendingAttempts",
    async (c) =>
      (
        await c.query(
          "SELECT id,receivable_id,requested_minor::text,currency,method,status,expires_at::text FROM app.payment_attempts WHERE status IN ('CREATED','PENDING') ORDER BY created_at,id LIMIT 50",
        )
      ).rows,
  );
}
export function reconciliationHistory(
  pool: Pool,
  i: FinanceQuery & { pendingOnly?: boolean; offset?: number },
) {
  return financeQuery(
    pool,
    i,
    i.pendingOnly ? "PendingReconciliation" : "ReconciliationHistory",
    async (c) =>
      (
        await c.query<{
          id: string;
          version: string;
          integration_account_id: string;
          external_resource_id: string;
          candidate_payment_id: string | null;
          resolved_payment_id: string | null;
          status: string;
          reason_code: string;
          evidence_summary: string;
          resolved_at: string | null;
          resolution_note: string | null;
        }>(
          "SELECT id,version::text,integration_account_id,external_resource_id,candidate_payment_id,resolved_payment_id,status,reason_code,evidence_summary,resolved_at::text,resolution_note FROM app.reconciliation_cases WHERE ($1::boolean=false OR status='PENDING') ORDER BY created_at DESC,id LIMIT 50 OFFSET $2",
          [i.pendingOnly ?? false, Math.max(0, i.offset ?? 0)],
        )
      ).rows,
  );
}
export const pendingReconciliation = (p: Pool, i: FinanceQuery) =>
  reconciliationHistory(p, { ...i, pendingOnly: true });
export function inboxEvidence(
  pool: Pool,
  i: FinanceQuery & { inboxId: string },
) {
  return financeQuery(
    pool,
    i,
    "InboxEvidence",
    async (c) =>
      (
        await c.query<{
          id: string;
          version: string;
          integration_account_id: string;
          external_event_key: string;
          event_type: string;
          status: string;
          attempts: number;
          retry_limit: number;
          claim_generation: string;
          received_at: string;
          processed_at: string | null;
          last_error_code: string | null;
          payload_sha256: string;
          raw_purged_at: string | null;
        }>(
          "SELECT id,version::text,integration_account_id,external_event_key,event_type,status,attempts,retry_limit,claim_generation::text,received_at::text,processed_at::text,last_error_code,encode(payload_sha256,'hex') payload_sha256,raw_purged_at::text FROM app.webhook_inbox WHERE id=$1",
          [financeId(i.inboxId)],
        )
      ).rows[0] ?? null,
  );
}
export function inboxLag(pool: Pool, i: FinanceQuery) {
  return financeQuery(
    pool,
    i,
    "InboxLag",
    async (c) =>
      (
        await c.query<{
          pending_count: string;
          oldest_received_at: string | null;
        }>(
          "SELECT count(*)::text pending_count,min(received_at)::text oldest_received_at FROM app.webhook_inbox WHERE status IN ('READY','CLAIMED')",
        )
      ).rows[0],
  );
}
export function failedInbox(pool: Pool, i: FinanceQuery & { offset?: number }) {
  return financeQuery(
    pool,
    i,
    "FailedInbox",
    async (c) =>
      (
        await c.query(
          "SELECT id,version::text,event_type,status,attempts,last_error_code,received_at::text FROM app.webhook_inbox WHERE status IN ('TERMINAL','RECONCILIATION') ORDER BY received_at DESC,id LIMIT 50 OFFSET $1",
          [Math.max(0, i.offset ?? 0)],
        )
      ).rows,
  );
}
export function resolveCanonicalPayment(
  pool: Pool,
  i: FinanceQuery & { integrationAccountId: string; resourceId: string },
) {
  return financeQuery(
    pool,
    i,
    "ResolveCanonicalPayment",
    async (c) =>
      (
        await c.query<{ payment_id: string; canonical_payment_id: string }>(
          "SELECT e.payment_id,coalesce(x.canonical_payment_id,e.payment_id) canonical_payment_id FROM app.external_references e LEFT JOIN app.financial_corrections x ON x.organization_id=e.organization_id AND x.payment_id=e.payment_id AND x.kind='VOID_DUPLICATE' WHERE e.integration_account_id=$1 AND e.resource_kind='PAYMENT' AND e.external_resource_id=$2",
          [financeId(i.integrationAccountId), i.resourceId],
        )
      ).rows[0] ?? null,
  );
}
export function resolveExternalEffect(
  pool: Pool,
  i: FinanceQuery & {
    integrationAccountId: string;
    resourceKind: "PAYMENT" | "ATTEMPT" | "REVERSAL" | "RESTORATION";
    resourceId: string;
  },
) {
  return financeQuery(
    pool,
    i,
    "ResolveExternalEffect",
    async (c) =>
      (
        await c.query(
          "SELECT resource_kind,payment_id,attempt_id,reversal_id,restoration_id FROM app.external_references WHERE integration_account_id=$1 AND resource_kind=$2 AND external_resource_id=$3",
          [financeId(i.integrationAccountId), i.resourceKind, i.resourceId],
        )
      ).rows[0] ?? null,
  );
}
export function paymentObservations(
  pool: Pool,
  i: FinanceQuery & { paymentId: string; kind?: string },
) {
  return financeQuery(
    pool,
    i,
    "PaymentObservations",
    async (c) =>
      (
        await c.query<{
          id: string;
          kind: string;
          fee_minor: string | null;
          available_at: string | null;
          dispute_reference: string | null;
          evidence_reference: string;
          effective_at: string;
        }>(
          "SELECT id,kind,fee_minor::text,available_at::text,dispute_reference,evidence_reference,effective_at::text FROM app_read.current_payment_observations WHERE payment_id=$1 AND($2::text IS NULL OR kind=$2) ORDER BY effective_at DESC,id LIMIT 50",
          [financeId(i.paymentId), i.kind ?? null],
        )
      ).rows,
  );
}
export const knownFee = (p: Pool, i: FinanceQuery & { paymentId: string }) =>
  paymentObservations(p, { ...i, kind: "FEE_KNOWN" });
export const settlementEvidence = (
  p: Pool,
  i: FinanceQuery & { paymentId: string },
) => paymentObservations(p, { ...i, kind: "SETTLEMENT" });
export const openDisputes = (
  p: Pool,
  i: FinanceQuery & { paymentId: string },
) => paymentObservations(p, { ...i, kind: "DISPUTE_OPEN" });
export function feeCoverage(
  pool: Pool,
  i: FinanceQuery & { from: string; to: string; knowledgeCutoff: string },
) {
  providerTime(i.from);
  providerTime(i.to);
  providerTime(i.knowledgeCutoff);
  return financeQuery(pool, i, "FeeCoverage", async (c) => {
    const row = (
      await c.query<{
        gross_minor: string;
        net_reversals_minor: string;
        net_known_fees_minor: string | null;
        covered_count: string;
        total_count: string;
        covered_gross_minor: string;
      }>(
        `WITH p AS(SELECT p.* FROM app.payments p WHERE p.confirmed_at>=$1 AND p.confirmed_at<$2 AND p.created_at<=$3 AND NOT EXISTS(SELECT 1 FROM app.financial_corrections x WHERE x.organization_id=p.organization_id AND x.payment_id=p.id AND x.kind='VOID_DUPLICATE' AND x.created_at<=$3)), fee AS(SELECT o.organization_id,o.payment_id,o.fee_minor FROM app.payment_observations o WHERE o.kind='FEE_KNOWN' AND o.created_at<=$3 AND o.effective_at<=$3 AND NOT EXISTS(SELECT 1 FROM app.payment_observations n WHERE n.organization_id=o.organization_id AND n.supersedes_id=o.id AND n.created_at<=$3 AND n.effective_at<=$3)), r AS(SELECT organization_id,payment_id,sum(amount_minor) amount FROM app.payment_reversals WHERE effective_at<$2 AND created_at<=$3 GROUP BY organization_id,payment_id),s AS(SELECT organization_id,payment_id,sum(amount_minor) amount FROM app.payment_restorations WHERE effective_at<$2 AND created_at<=$3 GROUP BY organization_id,payment_id) SELECT coalesce(sum(p.gross_minor),0)::text gross_minor,coalesce(sum(p.gross_minor-coalesce(r.amount,0)+coalesce(s.amount,0)),0)::text net_reversals_minor,CASE WHEN count(*)=count(fee.payment_id) THEN coalesce(sum(p.gross_minor-coalesce(r.amount,0)+coalesce(s.amount,0)-fee.fee_minor),0)::text ELSE NULL END net_known_fees_minor,count(fee.payment_id)::text covered_count,count(*)::text total_count,coalesce(sum(p.gross_minor) FILTER(WHERE fee.payment_id IS NOT NULL),0)::text covered_gross_minor FROM p LEFT JOIN fee ON fee.organization_id=p.organization_id AND fee.payment_id=p.id LEFT JOIN r ON r.organization_id=p.organization_id AND r.payment_id=p.id LEFT JOIN s ON s.organization_id=p.organization_id AND s.payment_id=p.id`,
        [i.from, i.to, i.knowledgeCutoff],
      )
    ).rows[0];
    if (!row) throw Error("FINANCIAL_QUERY_FAILED");
    return {
      grossMinor: row.gross_minor,
      netReversalsMinor: row.net_reversals_minor,
      netKnownFeesMinor: row.net_known_fees_minor,
      coveredCount: row.covered_count,
      totalCount: row.total_count,
      coveredGrossMinor: row.covered_gross_minor,
    };
  });
}
