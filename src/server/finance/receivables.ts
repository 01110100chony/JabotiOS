import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";
import { parseMoneyMinor } from "./money";

export type FinanceProvenance = {
  organizationId: string;
  clientOperationId: string;
  correlationId: string;
};
export type FinanceIdentity = {
  organizationId: string;
  verifiedUserId: string;
  clientOperationId: string;
  correlationId: string;
};
export type ReceivableSource =
  | { kind: "MANUAL"; key: string }
  | { kind: "QUOTE" | "JOB" | "PRODUCTION_ORDER"; id: string };
export type IssueReceivableInput = FinanceIdentity & {
  customerId: string;
  source: ReceivableSource;
  principalMinor: string;
  currency: "BRL";
  dueDate: string;
  description: string;
  installmentNo: number;
  installmentAgreementReason?: string;
};
export type FinanceResult = { entityId: string; replayed: boolean };
export function financeId(value: string): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      value,
    )
  )
    throw new DomainCommandError("INVALID_ID_FORMAT");
  return value.toLowerCase();
}
export function financeText(value: string, max = 10000): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new DomainCommandError("INVALID_FIELD_TEXT");
  return value.trim();
}
export function civilDate(value: string): string {
  if (
    !/^\d{4}-\d{2}-\d{2}$/u.test(value) ||
    !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
  )
    throw new DomainCommandError("INVALID_DATE");
  return value;
}
export function positiveMoney(value: string, currency: string): string {
  if (typeof value !== "string")
    throw new DomainCommandError("INVALID_MONEY_REPRESENTATION");
  const amount = parseMoneyMinor(value, currency);
  if (amount <= 0n) throw new DomainCommandError("INVALID_AMOUNT");
  return amount.toString();
}
export async function requireFinance(c: PoolClient): Promise<void> {
  if (
    !(
      await c.query<{ allowed: boolean }>(
        "SELECT app_private.finance_management() AS allowed",
      )
    ).rows[0]?.allowed
  )
    throw new DomainCommandError("FORBIDDEN");
}
export type FinanceAudit = {
  entityId: string;
  event: string;
  before?: Record<string, unknown>;
  after: Record<string, unknown>;
  reason?: string;
  kind?: string;
};
type FinanceEffect = FinanceAudit & {
  additionalIds?: string[];
  auditEvents?: FinanceAudit[];
};
class FinancialRegistrationRetry extends Error {}
const financialFactCommands = [
  "IssueReceivable",
  "RecordManualPayment",
  "AllocatePayment",
  "AdjustReceivable",
  "DebitAdjustment",
  "CreditAdjustment",
  "CancelReceivable",
  "WriteOffReceivable",
  "ReverseAdjustment",
  "CorrectAllocation",
  "ReleaseAllocation",
  "VoidDuplicatePayment",
  "CorrectDuplicatePayment",
  "CorrectPaymentRecord",
  "ReversePayment",
  "RecordEffectiveReversal",
  "RestorePayment",
  "ApplyWebhookFacts",
  "ConfirmExternalPayment",
  "ConfirmDistinctPayment",
  "LinkVerifiedPayment",
  "ReconcilePayment",
  "ObserveSettlement",
  "ObserveFee",
  "ObserveDispute",
  "AttachConfirmationEvidence",
];
export async function financeCommand(
  pool: Pool,
  input: FinanceIdentity,
  name: string,
  payload: Record<string, unknown>,
  work: (c: PoolClient) => Promise<FinanceEffect>,
): Promise<FinanceResult & { resultIds: string[] }> {
  financeId(input.clientOperationId);
  financeId(input.correlationId);
  const hash = hashCommandRequest({ command: name, ...payload });
  const attempt = () =>
    withTransactionContext(
      pool,
      {
        mode: "USER",
        organizationId: input.organizationId,
        userId: input.verifiedUserId,
        commandName: name,
      },
      async (c) => {
        await requireFinance(c);
        await c.query("SELECT app_private.lock_organization()");
        const prior = (
          await c.query<{ request_hash: Buffer; result_ids: string[] }>(
            "SELECT request_hash,result_ids FROM app_private.lookup_command_result($1)",
            [input.clientOperationId],
          )
        ).rows[0];
        if (prior) {
          if (!prior.request_hash.equals(hash))
            throw new DomainCommandError(
              name === "IssueReceivable"
                ? "IDEMPOTENCY_HASH_MISMATCH"
                : "IDEMPOTENCY_CONFLICT",
            );
          const entityId = prior.result_ids[0];
          if (!entityId)
            throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
          return { entityId, replayed: true, resultIds: prior.result_ids };
        }
        // Every financial fact has an immutable audit in its transaction. Keep
        // registration time ordered by L-FIN even if BEGIN preceded a later
        // transaction that acquired the root first. Check before any effect.
        const registration = await c.query<{ current: boolean }>(
          "SELECT NOT EXISTS(SELECT 1 FROM app.audit_events WHERE organization_id=$1 AND command_name=ANY($2::text[]) AND created_at>transaction_timestamp()) AS current",
          [input.organizationId, financialFactCommands],
        );
        if (registration.rows[0]?.current !== true)
          throw new FinancialRegistrationRetry();
        const result = await work(c);
        const policy = (
          await c.query<{ id: string }>(
            "SELECT app_private.field_retention_policy('AUDIT') AS id",
          )
        ).rows[0]?.id;
        if (!policy) throw new DomainCommandError("AUDIT_POLICY_NOT_FOUND");
        for (const event of result.auditEvents ?? [result])
          await c.query(
            "SELECT app_private.append_audit($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10)",
            [
              randomUUID(),
              event.kind ?? "RECEIVABLE",
              event.entityId,
              event.event,
              event.before ? JSON.stringify(event.before) : null,
              JSON.stringify(event.after),
              event.reason ?? null,
              policy,
              input.correlationId,
              input.clientOperationId,
            ],
          );
        await c.query(
          "SELECT app_private.record_command_result($1,$2,$3,$4,$5::uuid[],$6)",
          [
            randomUUID(),
            input.clientOperationId,
            hash,
            result.kind ?? "RECEIVABLE",
            [result.entityId, ...(result.additionalIds ?? [])],
            input.correlationId,
          ],
        );
        return {
          entityId: result.entityId,
          replayed: false,
          resultIds: [result.entityId, ...(result.additionalIds ?? [])],
        };
      },
    );
  const execute = async () => {
    for (let tries = 0; tries < 3; tries++) {
      try {
        return await attempt();
      } catch (error) {
        if (!(error instanceof FinancialRegistrationRetry)) throw error;
      }
    }
    throw new DomainCommandError("RETRY_FINANCIAL_TRANSACTION");
  };
  return execute().catch((error: unknown) => {
    console.warn(
      JSON.stringify({
        event: "FINANCE_COMMAND_REJECTED",
        command: name,
        correlationId: input.correlationId,
        code:
          error instanceof DomainCommandError
            ? error.code
            : "TRANSACTION_FAILED",
      }),
    );
    throw error;
  });
}
type CanonicalOrigin = {
  kind: ReceivableSource["kind"];
  key: string;
  quoteId: string | null;
  jobId: string | null;
  orderId: string | null;
};
async function canonicalOrigin(
  c: PoolClient,
  source: ReceivableSource,
  customerId: string,
): Promise<CanonicalOrigin> {
  const base = { quoteId: null, jobId: null, orderId: null };
  if (source.kind === "MANUAL")
    return { ...base, kind: "MANUAL", key: financeId(source.key) };
  const id = financeId(source.id);
  let sourceCustomer: string | undefined;
  let quoteId: string | undefined;
  if (source.kind === "QUOTE") {
    const q = (
      await c.query<{ customer_id: string; quote_id: string }>(
        "SELECT s.customer_id,a.quote_id FROM app.quote_acceptances a JOIN app.quotes q ON q.organization_id=a.organization_id AND q.id=a.quote_id JOIN app.quote_series s ON s.organization_id=q.organization_id AND s.id=q.series_id WHERE a.quote_id=$1 AND q.status='ACCEPTED'",
        [id],
      )
    ).rows[0];
    sourceCustomer = q?.customer_id;
    quoteId = q?.quote_id;
  } else if (source.kind === "JOB") {
    const j = (
      await c.query<{ customer_id: string; quote_id: string | null }>(
        "SELECT j.customer_id,a.quote_id FROM app.jobs j LEFT JOIN app.quote_acceptances a ON a.organization_id=j.organization_id AND a.converted_job_id=j.id WHERE j.id=$1",
        [id],
      )
    ).rows[0];
    sourceCustomer = j?.customer_id;
    quoteId = j?.quote_id ?? undefined;
  } else if (source.kind === "PRODUCTION_ORDER") {
    const o = (
      await c.query<{ customer_id: string; quote_id: string | null }>(
        "SELECT o.customer_id,a.quote_id FROM app.production_orders o LEFT JOIN app.quote_acceptances a ON a.organization_id=o.organization_id AND a.converted_order_id=o.id WHERE o.id=$1",
        [id],
      )
    ).rows[0];
    sourceCustomer = o?.customer_id;
    quoteId = o?.quote_id ?? undefined;
  } else throw new DomainCommandError("INVALID_SOURCE");
  if (!sourceCustomer || sourceCustomer !== customerId)
    throw new DomainCommandError("INVALID_COMMERCIAL_ORIGIN");
  if (quoteId) return { ...base, kind: "QUOTE", key: quoteId, quoteId };
  return source.kind === "JOB"
    ? { ...base, kind: "JOB", key: id, jobId: id }
    : { ...base, kind: "PRODUCTION_ORDER", key: id, orderId: id };
}
export async function issueReceivable(
  pool: Pool,
  input: IssueReceivableInput,
): Promise<FinanceResult> {
  const customerId = financeId(input.customerId),
    principalMinor = positiveMoney(input.principalMinor, input.currency),
    dueDate = civilDate(input.dueDate),
    description = financeText(input.description);
  if (
    !Number.isInteger(input.installmentNo) ||
    input.installmentNo < 1 ||
    input.installmentNo > 2147483647
  )
    throw new DomainCommandError("INVALID_INSTALLMENT");
  const agreement = input.installmentAgreementReason
    ? financeText(input.installmentAgreementReason)
    : null;
  if (input.installmentNo > 1 && !agreement)
    throw new DomainCommandError("INSTALLMENT_AGREEMENT_REQUIRED");
  const source: ReceivableSource =
    input.source.kind === "MANUAL"
      ? { kind: "MANUAL", key: financeId(input.source.key) }
      : { kind: input.source.kind, id: financeId(input.source.id) };
  const payload = {
    customerId,
    principalMinor,
    currency: input.currency,
    dueDate,
    description,
    installmentNo: input.installmentNo,
    agreement,
    source,
  };
  return financeCommand(pool, input, "IssueReceivable", payload, async (c) => {
    const origin = await canonicalOrigin(c, source, customerId);
    const existing = (
      await c.query<{
        id: string;
        customer_id: string;
        principal_minor: string;
        due_date: string;
        description: string;
        currency: string;
      }>(
        "SELECT id,customer_id,principal_minor::text,due_date::text,description,currency FROM app.receivables WHERE origin_kind=$1 AND origin_key=$2 AND installment_no=$3",
        [origin.kind, origin.key, input.installmentNo],
      )
    ).rows[0];
    if (existing) {
      await c.query(
        "SELECT app_private.lock_financial_rows('RECEIVABLE',$1::uuid[])",
        [[existing.id]],
      );
      if (
        existing.customer_id !== customerId ||
        existing.principal_minor !== principalMinor ||
        existing.due_date !== dueDate ||
        existing.description !== description ||
        existing.currency !== input.currency
      )
        throw new DomainCommandError("COMMERCIAL_ORIGIN_CONFLICT");
      return {
        entityId: existing.id,
        event: "RECEIVABLE_ISSUE_REPLAYED",
        after: {
          canonicalOrigin: origin,
          requestedSource: source,
          principalMinor,
        },
      };
    }
    const customer = (
      await c.query<{ display_name: string; document_number: string | null }>(
        "SELECT display_name,document_number FROM app.customers WHERE id=$1 AND status='ACTIVE'",
        [customerId],
      )
    ).rows[0];
    if (!customer) throw new DomainCommandError("CUSTOMER_NOT_FOUND");
    const id = randomUUID();
    await c.query(
      "INSERT INTO app.receivables(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number,currency,principal_minor,issued_at,due_date,description,customer_name_snapshot,customer_document_snapshot,origin_kind,origin_key,installment_no,source_quote_id,source_job_id,source_order_id) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,transaction_timestamp(),$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)",
      [
        id,
        input.organizationId,
        input.correlationId,
        input.clientOperationId,
        customerId,
        `CR-${id}`,
        input.currency,
        principalMinor,
        dueDate,
        description,
        customer.display_name,
        customer.document_number,
        origin.kind,
        origin.key,
        input.installmentNo,
        origin.quoteId,
        origin.jobId,
        origin.orderId,
      ],
    );
    return {
      entityId: id,
      event: "RECEIVABLE_ISSUED",
      after: {
        canonicalOrigin: origin,
        requestedSource: source,
        customerId,
        principalMinor,
        currency: input.currency,
        dueDate,
        installmentNo: input.installmentNo,
        installmentAgreementReason: agreement,
        outstandingMinor: principalMinor,
      },
      ...(agreement ? { reason: agreement } : {}),
    };
  });
}
