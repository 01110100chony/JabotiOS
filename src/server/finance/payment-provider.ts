import "server-only";
import type { PaymentMethod } from "./payments";
import type { Withdrawal } from "./corrections";
import { DomainCommandError } from "../access/organization-commands";

export async function providerRequest<T>(
  work: () => Promise<T>,
  deadlineAt = Date.now() + 10000,
): Promise<T> {
  const remaining = Math.min(10000, deadlineAt - Date.now());
  if (remaining <= 0) throw new DomainCommandError("PROVIDER_TIMEOUT");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new DomainCommandError("PROVIDER_TIMEOUT")),
          remaining,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type ProviderAccount = Readonly<{
  environment: "TEST" | "LIVE";
  providerKey: string;
  externalAccountId: string;
}>;
export type Confirmation = Readonly<{
  kind: "CONFIRMATION";
  paymentResourceId: string;
  customerId: string;
  currency: string;
  grossMinor: string;
  confirmedAt: string;
  method: PaymentMethod;
  payerName: string;
  evidenceReference: string;
  attemptId?: string;
  allocateToAttempt?: boolean;
  expectedPaymentId?: string;
}>;
export type Observation = Readonly<{
  kind: "OBSERVATION";
  paymentResourceId: string;
  observationKind:
    | "SETTLEMENT"
    | "FEE_KNOWN"
    | "DISPUTE_OPEN"
    | "DISPUTE_CLOSED"
    | "CONFIRMATION_EVIDENCE";
  evidenceReference: string;
  effectiveAt: string;
  feeMinor?: string;
  availableAt?: string;
  disputeReference?: string;
  supersedesEvidence?: string;
  expectedPaymentId?: string;
}>;
export type ProviderReversal = Readonly<{
  kind: "REVERSAL";
  paymentResourceId: string;
  resourceId: string;
  currency: string;
  amountMinor: string;
  effectiveAt: string;
  reversalKind: "REFUND" | "CHARGEBACK" | "PRINCIPAL_REVERSAL";
  evidenceReference: string;
  reason: string;
  withdrawals: Withdrawal[];
}>;
export type ProviderRestoration = Readonly<{
  kind: "RESTORATION";
  paymentResourceId: string;
  resourceId: string;
  reversalResourceId: string;
  currency: string;
  amountMinor: string;
  effectiveAt: string;
  evidenceReference: string;
  reason: string;
}>;
export type ProviderFact =
  Confirmation | Observation | ProviderReversal | ProviderRestoration;
export type VerifiedWebhook = ProviderAccount &
  Readonly<{
    eventKey: string;
    eventType: string;
    fact: ProviderFact;
    rawPayload: Record<string, unknown>;
  }>;

// SDKs, signatures and authoritative network reads stay at this adapter boundary.
// M12 supplies only a test adapter; no production endpoint installs one.
export interface PaymentProvider {
  readonly account: ProviderAccount;
  verifyWebhook(raw: Buffer, signature: string): Promise<VerifiedWebhook>;
  readAuthoritativeFact(delivered: ProviderFact): Promise<ProviderFact>;
  verifyReconciliationProof(
    input: Readonly<{
      paymentResourceId: string;
      paymentId: string;
      decision: "LINKED" | "DISTINCT";
      evidenceReference: string;
    }>,
  ): Promise<Confirmation>;
}
