import { providerRequest } from "./payment-provider";
import "server-only";
import type { Pool } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import {
  financeCommand,
  financeId,
  financeText,
  type FinanceIdentity,
} from "./receivables";
import { lockFinance } from "./corrections";
import {
  bindIdentityOnClient,
  confirmOnClient,
  normalizeProviderFact,
  openCaseOnClient,
  observeOnClient,
  verifyAccount,
} from "./external-payments";
import type { PaymentProvider } from "./payment-provider";
export type ReconciliationResolution = FinanceIdentity & {
  caseId: string;
  expectedVersion: string;
  evidenceReference: string;
  resolutionNote: string;
  paymentId: string;
};
async function resolve(
  pool: Pool,
  input: ReconciliationResolution,
  provider: PaymentProvider,
  decision: "LINKED" | "DISTINCT",
  name: string,
) {
  const caseId = financeId(input.caseId),
    paymentId = financeId(input.paymentId),
    evidenceReference = financeText(input.evidenceReference, 512),
    note = financeText(input.resolutionNote);
  if (!/^[1-9][0-9]*$/u.test(input.expectedVersion))
    throw new DomainCommandError("INVALID_VERSION");
  // Read authority is checked before asking an adapter to validate proof.
  const { financeQuery } = await import("./receivable-queries");
  const target = await financeQuery(
    pool,
    input,
    "ReadReconciliationProofTarget",
    async (c) =>
      (
        await c.query<{
          integration_account_id: string;
          external_resource_id: string;
        }>(
          "SELECT integration_account_id,external_resource_id FROM app.reconciliation_cases WHERE id=$1",
          [caseId],
        )
      ).rows[0],
  );
  if (!target) throw new DomainCommandError("FINANCIAL_TARGET_NOT_FOUND");
  const proof = normalizeProviderFact(
    await providerRequest(() =>
      provider.verifyReconciliationProof({
        paymentResourceId: target.external_resource_id,
        paymentId,
        decision,
        evidenceReference,
      }),
    ),
  );
  if (
    proof.kind !== "CONFIRMATION" ||
    proof.paymentResourceId !== target.external_resource_id
  )
    throw new DomainCommandError("INVALID_RECONCILIATION_PROOF");
  return financeCommand(
    pool,
    input,
    name,
    {
      caseId,
      paymentId,
      version: input.expectedVersion,
      decision,
      evidenceReference,
      note,
      proof,
    },
    async (c) => {
      await lockFinance(c, "ACCOUNT", [target.integration_account_id]);
      await verifyAccount(c, target.integration_account_id, provider.account);
      const row = (
        await c.query<{
          version: string;
          status: string;
          candidate_payment_id: string | null;
          integration_account_id: string;
          external_resource_id: string;
        }>(
          "SELECT version::text,status,candidate_payment_id,integration_account_id,external_resource_id FROM app.reconciliation_cases WHERE id=$1",
          [caseId],
        )
      ).rows[0];
      if (!row || row.version !== input.expectedVersion)
        throw new DomainCommandError("STALE_VERSION");
      if (row.status !== "PENDING")
        throw new DomainCommandError("RECONCILIATION_ALREADY_RESOLVED");
      if (
        row.integration_account_id !== target.integration_account_id ||
        row.external_resource_id !== proof.paymentResourceId
      )
        throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
      await lockFinance(c, "PAYMENT", [paymentId]);
      let resolvedId: string;
      let events;
      if (decision === "LINKED") {
        const p = (
          await c.query<{
            gross_minor: string;
            currency: string;
            customer_id: string;
            source: string;
          }>(
            "SELECT gross_minor::text,currency,customer_id,source FROM app.payments WHERE id=$1",
            [paymentId],
          )
        ).rows[0];
        if (
          !p ||
          p.source !== "MANUAL" ||
          p.gross_minor !== proof.grossMinor ||
          p.currency !== proof.currency ||
          p.customer_id !== proof.customerId
        )
          throw new DomainCommandError("RECONCILIATION_PROOF_MISMATCH");
        await bindIdentityOnClient(
          c,
          input,
          target.integration_account_id,
          "PAYMENT",
          proof.paymentResourceId,
          paymentId,
        );
        const observation = await observeOnClient(
          c,
          input,
          target.integration_account_id,
          paymentId,
          {
            kind: "OBSERVATION",
            paymentResourceId: proof.paymentResourceId,
            observationKind: "CONFIRMATION_EVIDENCE",
            effectiveAt: proof.confirmedAt,
            evidenceReference,
          },
        );
        events = [observation];
        resolvedId = paymentId;
      } else {
        if (row.candidate_payment_id !== paymentId)
          throw new DomainCommandError("RECONCILIATION_PROOF_MISMATCH");
        const effect = await confirmOnClient(
          c,
          input,
          target.integration_account_id,
          proof,
          true,
        );
        resolvedId = effect.entityId;
        events = effect.auditEvents ?? [effect];
      }
      const changed = await c.query(
        "UPDATE app.reconciliation_cases SET status=$3,resolved_payment_id=$4,resolved_at=statement_timestamp(),resolution_note=$5,version=version+1 WHERE id=$1 AND version=$2 AND status='PENDING' RETURNING id",
        [caseId, input.expectedVersion, decision, resolvedId, note],
      );
      if (changed.rowCount !== 1) throw new DomainCommandError("STALE_VERSION");
      const event = {
        entityId: caseId,
        kind: "RECONCILIATION_CASE",
        event:
          decision === "LINKED"
            ? "PAYMENT_IDENTITY_LINKED"
            : "RECONCILIATION_RESOLVED",
        reason: note,
        after: {
          paymentId: resolvedId,
          candidatePaymentId: paymentId,
          decision,
          evidenceReference,
          resourceId: proof.paymentResourceId,
        },
      };
      return {
        ...event,
        additionalIds: [resolvedId],
        auditEvents: [...events, event],
      };
    },
  );
}
export const linkVerifiedPayment = (
  p: Pool,
  i: ReconciliationResolution,
  provider: PaymentProvider,
) => resolve(p, i, provider, "LINKED", "LinkVerifiedPayment");
export const confirmDistinctPayment = (
  p: Pool,
  i: ReconciliationResolution,
  provider: PaymentProvider,
) => resolve(p, i, provider, "DISTINCT", "ConfirmDistinctPayment");
export const reconcilePayment = (
  p: Pool,
  i: ReconciliationResolution & { decision: "LINKED" | "DISTINCT" },
  provider: PaymentProvider,
) => resolve(p, i, provider, i.decision, "ReconcilePayment");
export async function rejectInvalidEvidence(
  pool: Pool,
  input: FinanceIdentity & {
    caseId: string;
    expectedVersion: string;
    evidenceReference: string;
    resolutionNote: string;
  },
) {
  const caseId = financeId(input.caseId),
    note = financeText(input.resolutionNote),
    evidenceReference = financeText(input.evidenceReference, 512);
  return financeCommand(
    pool,
    input,
    "RejectInvalidEvidence",
    { caseId, version: input.expectedVersion, note, evidenceReference },
    async (c) => {
      const row = (
        await c.query<{ integration_account_id: string }>(
          "SELECT integration_account_id FROM app.reconciliation_cases WHERE id=$1",
          [caseId],
        )
      ).rows[0];
      if (!row) throw new DomainCommandError("FINANCIAL_TARGET_NOT_FOUND");
      await lockFinance(c, "ACCOUNT", [row.integration_account_id]);
      const result = await c.query(
        "UPDATE app.reconciliation_cases SET status='REJECTED',resolved_at=statement_timestamp(),resolution_note=$3,version=version+1 WHERE id=$1 AND version=$2 AND status='PENDING' RETURNING id",
        [caseId, input.expectedVersion, note],
      );
      if (result.rowCount !== 1) throw new DomainCommandError("STALE_VERSION");
      return {
        entityId: caseId,
        kind: "RECONCILIATION_CASE",
        event: "INVALID_EVIDENCE_REJECTED",
        reason: note,
        after: { evidenceReference, status: "REJECTED" },
      };
    },
  );
}
export async function openReconciliationCase(
  pool: Pool,
  input: FinanceIdentity & {
    integrationAccountId: string;
    resourceId: string;
    candidatePaymentId?: string;
    reason: string;
    evidenceSummary: string;
  },
) {
  const accountId = financeId(input.integrationAccountId),
    resourceId = financeText(input.resourceId, 512),
    candidateId = input.candidatePaymentId
      ? financeId(input.candidatePaymentId)
      : null,
    reason = financeText(input.reason, 100),
    evidence = financeText(input.evidenceSummary);
  return financeCommand(
    pool,
    input,
    "OpenReconciliationCase",
    { accountId, resourceId, candidateId, reason, evidence },
    async (c) => {
      await lockFinance(c, "ACCOUNT", [accountId]);
      if (candidateId) await lockFinance(c, "PAYMENT", [candidateId]);
      return openCaseOnClient(
        c,
        input,
        accountId,
        resourceId,
        candidateId,
        reason,
        evidence,
      );
    },
  );
}
export async function bindExternalIdentity(
  pool: Pool,
  input: FinanceIdentity & {
    integrationAccountId: string;
    paymentResourceId: string;
    paymentId: string;
    evidenceReference: string;
  },
  provider: PaymentProvider,
) {
  const accountId = financeId(input.integrationAccountId),
    paymentId = financeId(input.paymentId),
    resourceId = financeText(input.paymentResourceId, 512),
    evidence = financeText(input.evidenceReference, 512);
  const proof = normalizeProviderFact(
    await providerRequest(() =>
      provider.verifyReconciliationProof({
        paymentResourceId: resourceId,
        paymentId,
        decision: "LINKED",
        evidenceReference: evidence,
      }),
    ),
  );
  if (proof.kind !== "CONFIRMATION" || proof.paymentResourceId !== resourceId)
    throw new DomainCommandError("INVALID_RECONCILIATION_PROOF");
  return financeCommand(
    pool,
    input,
    "BindExternalIdentity",
    { accountId, paymentId, resourceId, evidence, proof },
    async (c) => {
      await lockFinance(c, "ACCOUNT", [accountId]);
      await verifyAccount(c, accountId, provider.account);
      await lockFinance(c, "PAYMENT", [paymentId]);
      const p = (
        await c.query<{
          gross_minor: string;
          currency: string;
          customer_id: string;
        }>(
          "SELECT gross_minor::text,currency,customer_id FROM app.payments WHERE id=$1",
          [paymentId],
        )
      ).rows[0];
      if (
        !p ||
        p.gross_minor !== proof.grossMinor ||
        p.currency !== proof.currency ||
        p.customer_id !== proof.customerId
      )
        throw new DomainCommandError("RECONCILIATION_PROOF_MISMATCH");
      const id = await bindIdentityOnClient(
        c,
        input,
        accountId,
        "PAYMENT",
        resourceId,
        paymentId,
      );
      return {
        entityId: id,
        kind: "EXTERNAL_REFERENCE",
        event: "EXTERNAL_IDENTITY_BOUND",
        after: { paymentId, resourceId, evidenceReference: evidence },
      };
    },
  );
}
