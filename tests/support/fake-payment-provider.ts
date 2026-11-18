import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type {
  Confirmation,
  PaymentProvider,
  ProviderAccount,
  ProviderFact,
  VerifiedWebhook,
} from "../../src/server/finance/payment-provider";

// Test fixtures only. No production adapter or webhook route imports this file.
const testSecret = "m12-test-only-payment-provider-signing-key";
export type ReconciliationProofInput = Parameters<
  PaymentProvider["verifyReconciliationProof"]
>[0];

function effectKey(fact: ProviderFact): string {
  switch (fact.kind) {
    case "CONFIRMATION":
      return JSON.stringify([fact.paymentResourceId, fact.kind]);
    case "OBSERVATION":
      return JSON.stringify([
        fact.paymentResourceId,
        fact.kind,
        fact.observationKind,
        fact.disputeReference ?? "",
      ]);
    case "REVERSAL":
    case "RESTORATION":
      return JSON.stringify([
        fact.paymentResourceId,
        fact.kind,
        fact.resourceId,
      ]);
  }
}

function proofKey(input: ReconciliationProofInput): string {
  return JSON.stringify([
    input.paymentResourceId,
    input.paymentId,
    input.decision,
    input.evidenceReference,
  ]);
}

export class FakePaymentProvider implements PaymentProvider {
  readonly account: ProviderAccount;
  readonly authoritativeReads: ProviderFact[] = [];
  private readonly envelopes = new Map<string, VerifiedWebhook>();
  private readonly authoritativeFacts = new Map<string, ProviderFact>();
  private readonly reconciliationProofs = new Map<string, Confirmation>();

  constructor(account: ProviderAccount) {
    this.account = Object.freeze({ ...account });
  }

  sign(fact: ProviderFact, eventKey: string = randomUUID()) {
    const snapshot = structuredClone(fact);
    const rawPayload: Record<string, unknown> = {
      ...this.account,
      eventKey,
      eventType: snapshot.kind,
      fact: snapshot,
    };
    const raw = Buffer.from(JSON.stringify(rawPayload), "utf8");
    const envelope: VerifiedWebhook = {
      ...this.account,
      eventKey,
      eventType: snapshot.kind,
      fact: snapshot,
      rawPayload,
    };
    this.envelopes.set(
      createHash("sha256").update(raw).digest("hex"),
      envelope,
    );
    return {
      raw,
      signature: createHmac("sha256", testSecret).update(raw).digest("hex"),
    };
  }

  async verifyWebhook(
    raw: Buffer,
    signature: string,
  ): Promise<VerifiedWebhook> {
    const expected = createHmac("sha256", testSecret).update(raw).digest();
    if (
      !/^[0-9a-f]{64}$/u.test(signature) ||
      !timingSafeEqual(expected, Buffer.from(signature, "hex"))
    )
      throw Error("INVALID_WEBHOOK_SIGNATURE");
    // Only exact bytes created by sign have a typed, validated test envelope.
    // Signed arbitrary JSON is never coerced to the provider interface.
    const envelope = this.envelopes.get(
      createHash("sha256").update(raw).digest("hex"),
    );
    if (!envelope) throw Error("UNREGISTERED_WEBHOOK_PAYLOAD");
    return structuredClone(envelope);
  }

  overrideAuthoritative(delivered: ProviderFact, authoritative: ProviderFact) {
    if (delivered.paymentResourceId !== authoritative.paymentResourceId)
      throw Error("AUTHORITATIVE_RESOURCE_MISMATCH");
    this.authoritativeFacts.set(
      effectKey(delivered),
      structuredClone(authoritative),
    );
  }

  async readAuthoritativeFact(delivered: ProviderFact): Promise<ProviderFact> {
    this.authoritativeReads.push(structuredClone(delivered));
    return structuredClone(
      this.authoritativeFacts.get(effectKey(delivered)) ?? delivered,
    );
  }

  authorizeProof(input: ReconciliationProofInput, confirmation: Confirmation) {
    if (input.paymentResourceId !== confirmation.paymentResourceId)
      throw Error("INVALID_RECONCILIATION_PROOF");
    this.reconciliationProofs.set(
      proofKey(input),
      structuredClone(confirmation),
    );
  }

  async verifyReconciliationProof(
    input: ReconciliationProofInput,
  ): Promise<Confirmation> {
    const confirmation = this.reconciliationProofs.get(proofKey(input));
    if (!confirmation) throw Error("INVALID_RECONCILIATION_PROOF");
    return structuredClone(confirmation);
  }
}
