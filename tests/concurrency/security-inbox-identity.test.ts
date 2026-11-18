import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { externalFinanceFixture } from "../support/external-finance";
import { financeIdentity } from "../support/finance";
import { financeQuery } from "../../src/server/finance/receivable-queries";
import { paymentBalance } from "../../src/server/finance/payment-queries";
import {
  applyWebhookFacts,
  claimInbox,
  finalizeInbox,
  persistVerifiedWebhook,
  type InboxClaim,
} from "../../src/server/platform/inbox";
import type {
  Confirmation,
  ProviderFact,
  ProviderReversal,
  ProviderRestoration,
} from "../../src/server/finance/payment-provider";

const user = runtimePool("user", 3),
  system = runtimePool("system", 3);
afterAll(() => Promise.all([user.end(), system.end()]));

async function claimSpecific(id: string): Promise<InboxClaim> {
  for (let batch = 0; batch < 30; batch++) {
    const claims = await claimInbox(system);
    const target = claims.find((claim) => claim.id === id);
    for (const claim of claims)
      if (claim.id !== id)
        await finalizeInbox(system, claim, "PERMANENT", "TEST_QUEUE_DRAIN");
    if (target) return target;
    if (!claims.length) break;
  }
  throw Error("AUDIT_INBOX_CLAIM_NOT_FOUND");
}

test("SEC inbox cannot mark a new economic effect processed by replaying another already-applied resource", async () => {
  const f = await externalFinanceFixture(user);
  const confirmation: Confirmation = {
    kind: "CONFIRMATION",
    paymentResourceId: randomUUID(),
    customerId: f.customerId,
    currency: "BRL",
    grossMinor: "10000",
    confirmedAt: "2026-09-01T12:00:00Z",
    method: "PIX",
    payerName: "Synthetic customer",
    evidenceReference: randomUUID(),
  };
  async function persist(fact: ProviderFact) {
    const signed = f.provider.sign(fact);
    const inbox = await persistVerifiedWebhook(
      system,
      f.provider,
      signed.raw,
      signed.signature,
    );
    return { id: inbox.id, claim: await claimSpecific(inbox.id) };
  }
  const confirmed = await persist(confirmation);
  const payment = await applyWebhookFacts(system, confirmed.claim, f.provider);
  const paymentId = payment.resultIds[0];
  if (!paymentId) throw Error("AUDIT_PAYMENT_MISSING");
  const first: ProviderReversal = {
    kind: "REVERSAL",
    paymentResourceId: confirmation.paymentResourceId,
    resourceId: randomUUID(),
    currency: "BRL",
    amountMinor: "1000",
    effectiveAt: "2026-10-01T12:00:00Z",
    reversalKind: "REFUND",
    evidenceReference: randomUUID(),
    reason: "Synthetic confirmed refund",
    withdrawals: [],
  };
  const firstInbox = await persist(first);
  await applyWebhookFacts(system, firstInbox.claim, f.provider);
  const second: ProviderReversal = {
    ...first,
    resourceId: randomUUID(),
    evidenceReference: randomUUID(),
  };
  const secondInbox = await persist(second);
  f.provider.overrideAuthoritative(second, first);

  await expect(
    applyWebhookFacts(system, secondInbox.claim, f.provider),
  ).rejects.toThrow("PROVIDER_RESOURCE_MISMATCH");
  const row = await financeQuery(
    user,
    financeIdentity(f),
    "InboxEvidence",
    async (c) =>
      (
        await c.query<{ status: string }>(
          "SELECT status FROM app.webhook_inbox WHERE id=$1",
          [secondInbox.id],
        )
      ).rows[0],
  );
  expect(row?.status).toBe("CLAIMED");
  const balance = await paymentBalance(user, {
    ...financeIdentity(f),
    paymentId,
  });
  expect([
    balance.gross_minor,
    balance.reversed_minor,
    balance.unallocated_minor,
  ]).toEqual(["10000", "1000", "9000"]);
  await finalizeInbox(
    system,
    secondInbox.claim,
    "PERMANENT",
    "TEST_PROVIDER_RESOURCE_MISMATCH",
  );
}, 30000);

test("SEC restoration keeps its specific reversal origin even when another valid reversal belongs to the same payment", async () => {
  const f = await externalFinanceFixture(user);
  async function persist(fact: ProviderFact) {
    const signed = f.provider.sign(fact);
    const inbox = await persistVerifiedWebhook(
      system,
      f.provider,
      signed.raw,
      signed.signature,
    );
    return { id: inbox.id, claim: await claimSpecific(inbox.id) };
  }
  const confirmation: Confirmation = {
    kind: "CONFIRMATION",
    paymentResourceId: randomUUID(),
    customerId: f.customerId,
    currency: "BRL",
    grossMinor: "10000",
    confirmedAt: "2026-09-01T12:00:00Z",
    method: "PIX",
    payerName: "Synthetic customer",
    evidenceReference: randomUUID(),
  };
  const confirmationInbox = await persist(confirmation);
  const payment = await applyWebhookFacts(
    system,
    confirmationInbox.claim,
    f.provider,
  );
  const paymentId = payment.resultIds[0];
  if (!paymentId) throw Error("AUDIT_PAYMENT_MISSING");
  const reversal: ProviderReversal = {
    kind: "REVERSAL",
    paymentResourceId: confirmation.paymentResourceId,
    resourceId: randomUUID(),
    currency: "BRL",
    amountMinor: "1000",
    effectiveAt: "2026-10-01T12:00:00Z",
    reversalKind: "REFUND",
    evidenceReference: randomUUID(),
    reason: "Synthetic refund",
    withdrawals: [],
  };
  const other: ProviderReversal = {
    ...reversal,
    resourceId: randomUUID(),
    evidenceReference: randomUUID(),
  };
  for (const fact of [reversal, other]) {
    const inbox = await persist(fact);
    await applyWebhookFacts(system, inbox.claim, f.provider);
  }
  const restoration: ProviderRestoration = {
    kind: "RESTORATION",
    paymentResourceId: confirmation.paymentResourceId,
    resourceId: randomUUID(),
    reversalResourceId: reversal.resourceId,
    currency: "BRL",
    amountMinor: "500",
    effectiveAt: "2026-10-02T12:00:00Z",
    evidenceReference: randomUUID(),
    reason: "Synthetic reversal restoration",
  };
  const inbox = await persist(restoration);
  f.provider.overrideAuthoritative(restoration, {
    ...restoration,
    reversalResourceId: other.resourceId,
  });
  await expect(
    applyWebhookFacts(system, inbox.claim, f.provider),
  ).rejects.toThrow("PROVIDER_RESOURCE_MISMATCH");
  const balance = await paymentBalance(user, {
    ...financeIdentity(f),
    paymentId,
  });
  expect([
    balance.gross_minor,
    balance.reversed_minor,
    balance.unallocated_minor,
  ]).toEqual(["10000", "2000", "8000"]);
  const state = await financeQuery(
    user,
    financeIdentity(f),
    "InboxEvidence",
    async (c) =>
      (
        await c.query<{ status: string; restorations: string }>(
          "SELECT i.status,(SELECT count(*) FROM app.payment_restorations WHERE payment_id=$2)::text restorations FROM app.webhook_inbox i WHERE i.id=$1",
          [inbox.id, paymentId],
        )
      ).rows[0],
  );
  expect(state).toEqual({ status: "CLAIMED", restorations: "0" });
  await finalizeInbox(
    system,
    inbox.claim,
    "PERMANENT",
    "TEST_PROVIDER_RESOURCE_MISMATCH",
  );
}, 30000);
