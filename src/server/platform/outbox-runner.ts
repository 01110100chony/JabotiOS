import "server-only";
import type { Pool } from "pg";
import { withTransactionContext } from "../db/transaction-context";
import {
  claimOutbox,
  readClaimedOutbox,
  finalizeOutbox,
  type OutboxClaim,
  type OutboxOutcome,
} from "./outbox";
import { DeliveryError, openInvitation } from "./invitation-protection";
import { configuredInvitationSender, type InvitationSender } from "./smtp";
export async function runOutboxBatch(
  pool: Pool,
  send: InvitationSender = (message, signal) =>
    configuredInvitationSender()(message, signal),
): Promise<
  Readonly<{
    claimed: number;
    done: number;
    retried: number;
    terminal: number;
    stale: number;
  }>
> {
  const deadlineAt = Date.now() + 40000;
  const sendDeadline = deadlineAt - 10000;
  const batchSignal = AbortSignal.timeout(30000);
  const claims = await claimOutbox(pool, 20, deadlineAt);
  const settled = await Promise.allSettled(
    claims.map(async (claim) => {
      let outcome: OutboxOutcome;
      let exhausted = false;
      try {
        if (batchSignal.aborted)
          throw new DeliveryError("BATCH_BUDGET_EXHAUSTED");
        const message = await readClaimedOutbox(pool, claim, sendDeadline);
        exhausted = message.attempts >= message.retry_limit;
        if (
          message.message_type === "RECURRENCE_GENERATE" &&
          message.payload_version === 1
        ) {
          const { processRecurrenceGeneration } =
            await import("../customers-sales/recurrence-delivery");
          await processRecurrenceGeneration(pool, claim, sendDeadline);
          return "done" as const;
        }
        if (
          message.message_type === "QUOTE_PDF" &&
          message.payload_version === 1
        ) {
          const { processQuotePdf } =
            await import("../files/quote-pdf-delivery");
          await processQuotePdf(pool, claim, sendDeadline);
          return "done" as const;
        }
        if (
          message.message_type === "JOB_PDF" &&
          message.payload_version === 1
        ) {
          const { processJobPdf } = await import("../files/job-pdf-delivery");
          await processJobPdf(pool, claim, sendDeadline);
          return "done" as const;
        }
        if (
          message.message_type !== "INVITATION_EMAIL" ||
          message.payload_version !== 1
        )
          throw new DeliveryError("UNSUPPORTED_OUTBOX_PAYLOAD", true);
        const invitation = openInvitation(
          message.payload,
          claim.organizationId,
        );
        const state = invitation
          ? await deliveryState(pool, claim, invitation, sendDeadline)
          : "SUPPRESS";
        if (state === "STALE") throw new DeliveryError("STALE_OUTBOX_CLAIM");
        if (state === "RETRY")
          throw new DeliveryError("ORGANIZATION_UNAVAILABLE");
        if (invitation && state === "SEND") {
          if (Date.now() >= sendDeadline)
            throw new DeliveryError("BATCH_BUDGET_EXHAUSTED");
          const signal = AbortSignal.any([
            batchSignal,
            AbortSignal.timeout(10000),
          ]);
          await send(
            {
              to: invitation.recipientEmail,
              token: invitation.token,
              expiresAt: invitation.expiresAt,
              idempotencyKey: message.idempotency_key,
            },
            signal,
          );
        }
        outcome = { kind: "DONE" };
      } catch (error) {
        if (error instanceof Error && error.message === "STALE_OUTBOX_CLAIM")
          return "stale" as const;
        outcome = {
          kind:
            error instanceof DeliveryError && error.permanent
              ? "PERMANENT"
              : "TRANSIENT",
          errorCode:
            error instanceof DeliveryError
              ? error.code
              : "OUTBOX_DELIVERY_FAILED",
        };
      }
      try {
        await finalizeOutbox(pool, claim, outcome, deadlineAt);
      } catch (error) {
        if (error instanceof Error && error.message === "STALE_OUTBOX_CLAIM")
          return "stale" as const;
        throw error;
      }
      return outcome.kind === "DONE"
        ? ("done" as const)
        : outcome.kind === "PERMANENT" || exhausted
          ? ("terminal" as const)
          : ("retried" as const);
    }),
  );
  const results = settled.map((result) => {
    if (result.status === "rejected")
      throw new DeliveryError("OUTBOX_FINALIZATION_FAILED");
    return result.value;
  });
  return {
    claimed: claims.length,
    done: results.filter((r) => r === "done").length,
    retried: results.filter((r) => r === "retried").length,
    terminal: results.filter((r) => r === "terminal").length,
    stale: results.filter((r) => r === "stale").length,
  };
}
async function deliveryState(
  pool: Pool,
  claim: OutboxClaim,
  invitation: {
    invitationId: string;
    tokenHash: Buffer;
    recipientEmail: string;
  },
  deadlineAt: number,
): Promise<string> {
  return withTransactionContext(
    pool,
    {
      mode: "SYSTEM",
      systemOperation: "OUTBOX_DELIVER",
      organizationId: claim.organizationId,
      claimId: claim.id,
      claimToken: claim.token,
      claimGeneration: claim.generation,
      commandName: "ReadClaimedOutbox",
      deadlineAt,
    },
    async (client) => {
      const r = await client.query<{ state: string }>(
        "SELECT app_private.invitation_delivery_state($1,$2,$3) AS state",
        [
          invitation.invitationId,
          invitation.tokenHash,
          invitation.recipientEmail,
        ],
      );
      return r.rows[0]?.state ?? "RETRY";
    },
  );
}
