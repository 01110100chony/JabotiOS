import { providerRequest } from "../finance/payment-provider";
import "server-only";
import type { Pool } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { MoneyError } from "../finance/money";
import type { PaymentProvider } from "../finance/payment-provider";
import {
  claimInbox,
  readClaimedInbox,
  applyWebhookFacts,
  finalizeInbox,
} from "./inbox";

// One bounded invocation in the application deployment. No scheduler or endpoint
// is enabled by M12; callers must supply an installed, authenticated adapter.
export async function processInboxBatch(
  pool: Pool,
  providerForAccount: (
    integrationAccountId: string,
  ) => Promise<PaymentProvider>,
) {
  const deadline = Date.now() + 45000;
  const claims = await claimInbox(pool, 20);
  const results = [];
  for (const claim of claims) {
    if (Date.now() >= deadline) break;
    try {
      if (Date.now() >= deadline - 10000) {
        results.push(
          await finalizeInbox(
            pool,
            claim,
            "TRANSIENT",
            "INVOCATION_BUDGET_EXHAUSTED",
          ),
        );
        continue;
      }
      const row = await readClaimedInbox(pool, claim);
      const provider = await providerRequest(
        () => providerForAccount(row.integration_account_id),
        deadline,
      );
      results.push(await applyWebhookFacts(pool, claim, provider, deadline));
    } catch (error) {
      if (Date.now() >= deadline) break;
      const code =
        error instanceof DomainCommandError || error instanceof MoneyError
          ? error.code
          : "PROCESSING_FAILED";
      if (code === "STALE_INBOX_CLAIM") continue;
      const transient = [
        "PROVIDER_TIMEOUT",
        "RETRY_FINANCIAL_TRANSACTION",
        "PROCESSING_FAILED",
      ].includes(code);
      const invalid =
        error instanceof MoneyError ||
        code.startsWith("INVALID_") ||
        [
          "PROVIDER_RESOURCE_MISMATCH",
          "FEE_REQUIRED",
          "SETTLEMENT_TIME_REQUIRED",
          "ATTEMPT_REQUIRED",
        ].includes(code);
      try {
        results.push(
          await finalizeInbox(
            pool,
            claim,
            transient ? "TRANSIENT" : invalid ? "PERMANENT" : "UNCERTAIN",
            code,
          ),
        );
      } catch (finalizeError) {
        if (!(
          finalizeError instanceof DomainCommandError &&
          finalizeError.code === "STALE_INBOX_CLAIM"
        ))
          throw finalizeError;
      }
    }
  }
  return results;
}
