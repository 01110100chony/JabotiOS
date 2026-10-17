import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { outboxFixture } from "./outbox";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  createQuoteSeries,
  addQuoteItem,
  sendQuote,
  generateQuoteCapabilityToken,
  issueQuoteCapability,
} from "../../src/server/customers-sales/quote-commands";
import { claimOutbox, finalizeOutbox } from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
export async function publicFixture(user: Pool, system: Pool) {
  const f = await outboxFixture(user),
    identity = () => ({
      ...f,
      verifiedUserId: f.userId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
  const customer = await createCustomer(user, {
    ...identity(),
    displayName: "Cliente público",
    kind: "PERSON",
  });
  const q = await createQuoteSeries(user, {
    ...identity(),
    customerId: customer.entityId,
    templateVersion: "quote-v1",
    terms: "Condições seladas",
  });
  await addQuoteItem(user, {
    ...identity(),
    quoteId: q.quoteId,
    expectedVersion: "1",
    position: 1,
    description: "Serviço público",
    unit: "UN",
    quantityScale: 0,
    quantity: "1",
    unitPriceMinor: "12345",
    discountMinor: "0",
  });
  await sendQuote(user, {
    ...identity(),
    quoteId: q.quoteId,
    expectedVersion: "2",
    validUntil: new Date(Date.now() + 86400000).toISOString(),
  });
  let done = false;
  for (let n = 0; n < 10 && !done; n++) {
    const claims = await claimOutbox(system, 20);
    for (const claim of claims) {
      const { withTransactionContext } =
        await import("../../src/server/db/transaction-context");
      const message = await withTransactionContext(
        system,
        {
          mode: "SYSTEM",
          organizationId: claim.organizationId,
          systemOperation: "OUTBOX_DELIVER",
          commandName: "ReadClaimedOutbox",
          claimId: claim.id,
          claimToken: claim.token,
          claimGeneration: claim.generation,
        },
        async (c) =>
          (
            await c.query<{
              message_type: string;
              payload: { quoteId?: string };
            }>(
              "SELECT message_type,payload FROM app.outbox_messages WHERE id=$1",
              [claim.id],
            )
          ).rows[0],
      );
      if (message?.message_type === "QUOTE_PDF") {
        await processQuotePdf(system, claim, Date.now() + 30000, {
          async put() {},
        });
        if (message.payload.quoteId === q.quoteId) done = true;
      } else await finalizeOutbox(system, claim, { kind: "DONE" });
    }
  }
  if (!done) throw Error("FIXTURE_PDF_CLAIM_MISSING");
  async function capability(
    action: "VIEW_QUOTE" | "ACCEPT_QUOTE" = "ACCEPT_QUOTE",
  ) {
    const token = generateQuoteCapabilityToken(),
      r = await issueQuoteCapability(user, {
        ...identity(),
        quoteId: q.quoteId,
        action,
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
        token,
      });
    return { token, id: r.entityId };
  }
  return { ...f, ...q, identity, capability };
}
