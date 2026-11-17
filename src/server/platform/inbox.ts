import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import {
  withTransactionContext,
  setTransactionContext,
} from "../db/transaction-context";
import {
  financeCommand,
  financeId,
  financeText,
  type FinanceIdentity,
  type FinanceAudit,
} from "../finance/receivables";
import {
  normalizeProviderFact,
  applyProviderFact,
  verifyAccount,
} from "../finance/external-payments";
import type {
  PaymentProvider,
  ProviderFact,
} from "../finance/payment-provider";
import { providerRequest } from "../finance/payment-provider";
import { lockFinance } from "../finance/corrections";
import { retryDelayMs } from "./outbox";
export type InboxClaim = Readonly<{
  organizationId: string;
  id: string;
  token: string;
  generation: string;
}>;
type InboxRow = {
  id: string;
  integration_account_id: string;
  minimal_evidence: ProviderFact;
  correlation_id: string;
  attempts: number;
  retry_limit: number;
  status: string;
  version: string;
};
export function inboxContext(
  claim: InboxClaim,
  commandName: "ReadClaimedInbox" | "ApplyWebhookFacts" | "FinalizeInbox",
  deadlineAt?: number,
) {
  return {
    mode: "SYSTEM",
    organizationId: claim.organizationId,
    systemOperation: "PAYMENT_APPLY",
    commandName,
    claimId: claim.id,
    claimToken: claim.token,
    claimGeneration: claim.generation,
    ...(deadlineAt === undefined ? {} : { deadlineAt }),
  } as const;
}
async function audit(
  c: PoolClient,
  i: { correlationId: string; clientOperationId: string },
  event: FinanceAudit,
) {
  const policy = (
    await c.query<{ id: string }>(
      "SELECT id FROM app.retention_policies WHERE data_class='AUDIT' ORDER BY policy_version DESC LIMIT 1",
    )
  ).rows[0]?.id;
  if (!policy) throw new DomainCommandError("AUDIT_POLICY_NOT_FOUND");
  await c.query(
    "SELECT app_private.append_audit($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10)",
    [
      randomUUID(),
      event.kind ?? "WEBHOOK_INBOX",
      event.entityId,
      event.event,
      event.before ? JSON.stringify(event.before) : null,
      JSON.stringify(event.after),
      event.reason ?? null,
      policy,
      i.correlationId,
      i.clientOperationId,
    ],
  );
}
export async function persistVerifiedWebhook(
  pool: Pool,
  provider: PaymentProvider,
  raw: Buffer,
  signature: string,
) {
  if (raw.byteLength > 1024 * 1024)
    throw new DomainCommandError("WEBHOOK_TOO_LARGE");
  const bytes = Buffer.from(raw);
  const verified = await providerRequest(() =>
    provider.verifyWebhook(bytes, signature),
  );
  if (
    verified.environment !== provider.account.environment ||
    verified.providerKey !== provider.account.providerKey ||
    verified.externalAccountId !== provider.account.externalAccountId
  )
    throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
  financeText(verified.eventKey, 512);
  financeText(verified.eventType, 100);
  const fact = normalizeProviderFact(verified.fact);
  const hash = createHash("sha256").update(bytes).digest();
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    // Authenticated tuple only: lookup returns no secret and never accepts a tenant.
    await c.query(
      "SELECT set_config('app.command_name','ResolveAuthenticatedWebhookAccount',true)",
    );
    const account = (
      await c.query<{ id: string; organization_id: string }>(
        "SELECT * FROM app_private.resolve_authenticated_webhook_account($1,$2,$3)",
        [
          verified.environment,
          verified.providerKey,
          verified.externalAccountId,
        ],
      )
    ).rows[0];
    if (!account) throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
    await setTransactionContext(c, {
      mode: "SYSTEM",
      organizationId: account.organization_id,
      systemOperation: "WEBHOOK_INGEST",
      integrationAccountId: account.id,
      commandName: "PersistVerifiedWebhook",
    });
    const id = randomUUID(),
      correlationId = randomUUID(),
      operationId = randomUUID();
    const inserted = (
      await c.query<{ id: string }>(
        "INSERT INTO app.webhook_inbox(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,external_event_key,event_type,raw_payload,payload_sha256,minimal_evidence,raw_purge_after) VALUES($1,$2,'PROVIDER',$3,$4,$5,$6,$7,$8::jsonb,$9,$10::jsonb,transaction_timestamp()+interval '30 days') ON CONFLICT(organization_id,integration_account_id,external_event_key) DO NOTHING RETURNING id",
        [
          id,
          account.organization_id,
          correlationId,
          operationId,
          account.id,
          verified.eventKey,
          verified.eventType,
          JSON.stringify(verified.rawPayload),
          hash,
          JSON.stringify(fact),
        ],
      )
    ).rows[0];
    let resultId = inserted?.id;
    if (!resultId) {
      const prior = (
        await c.query<{ id: string; payload_sha256: Buffer }>(
          "SELECT id,payload_sha256 FROM app.webhook_inbox WHERE integration_account_id=$1 AND external_event_key=$2",
          [account.id, verified.eventKey],
        )
      ).rows[0];
      if (!prior || !prior.payload_sha256.equals(hash))
        throw new DomainCommandError("WEBHOOK_EVENT_CONFLICT");
      resultId = prior.id;
    } else {
      await audit(
        c,
        { correlationId, clientOperationId: operationId },
        {
          entityId: resultId,
          kind: "WEBHOOK_INBOX",
          event: "VERIFIED_WEBHOOK_PERSISTED",
          after: {
            integrationAccountId: account.id,
            eventType: verified.eventType,
            payloadSha256: hash.toString("hex"),
          },
        },
      );
      await c.query(
        "SELECT app_private.record_command_result($1,$2,$3,'WEBHOOK_INBOX',$4::uuid[],$5)",
        [randomUUID(), operationId, hash, [resultId], correlationId],
      );
    }
    await c.query("COMMIT");
    return {
      id: resultId,
      organizationId: account.organization_id,
      integrationAccountId: account.id,
      duplicate: !inserted,
    };
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally {
    c.release();
  }
}
export async function claimInbox(
  pool: Pool,
  limit = 20,
): Promise<InboxClaim[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20)
    throw new DomainCommandError("INVALID_BATCH_LIMIT");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL statement_timeout='5s'");
    const result = await c.query<{
      organization_id: string;
      id: string;
      claim_token: string;
      claim_generation: string;
    }>("SELECT * FROM app_private.claim_inbox($1)", [limit]);
    await c.query("COMMIT");
    return result.rows.map((r) => ({
      organizationId: r.organization_id,
      id: r.id,
      token: r.claim_token,
      generation: r.claim_generation,
    }));
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally {
    c.release();
  }
}
export async function readClaimedInbox(pool: Pool, claim: InboxClaim) {
  return withTransactionContext(
    pool,
    inboxContext(claim, "ReadClaimedInbox"),
    async (c) => {
      const row = (
        await c.query<InboxRow>(
          "SELECT id,integration_account_id,minimal_evidence,correlation_id,attempts,retry_limit,status,version::text FROM app.webhook_inbox WHERE id=$1",
          [claim.id],
        )
      ).rows[0];
      if (!row) throw new DomainCommandError("STALE_INBOX_CLAIM");
      return row;
    },
  );
}
export type InboxResult = {
  id: string;
  outcome: "PROCESSED" | "RECONCILIATION" | "READY" | "TERMINAL";
  resultIds: string[];
  replayed: boolean;
};
class RegistrationRetry extends Error {}
export async function applyWebhookFacts(
  pool: Pool,
  claim: InboxClaim,
  provider: PaymentProvider,
  deadlineAt?: number,
): Promise<InboxResult> {
  const completed = () =>
    withTransactionContext(
      pool,
      inboxContext(claim, "ApplyWebhookFacts", deadlineAt),
      async (c) => {
        const prior = (
          await c.query<{
            result_ids: string[];
            outcome: InboxResult["outcome"];
          }>(
            "SELECT * FROM app_private.completed_inbox_result($1,$2::uuid,$3::bigint)",
            [claim.id, claim.token, claim.generation],
          )
        ).rows[0];
        return prior
          ? {
              id: claim.id,
              outcome: prior.outcome,
              resultIds: prior.result_ids.slice(1),
              replayed: true,
            }
          : null;
      },
    );
  let row: InboxRow;
  try {
    row = await readClaimedInbox(pool, claim);
  } catch (error) {
    const prior = await completed();
    if (prior) return prior;
    throw error;
  }
  // Authoritative network reads finish before acquiring the organization root.
  const f = normalizeProviderFact(
    await providerRequest(
      () => provider.readAuthoritativeFact(row.minimal_evidence),
      deadlineAt,
    ),
  );

  const delivered = row.minimal_evidence;
  if (
    f.paymentResourceId !== delivered.paymentResourceId ||
    f.kind !== delivered.kind ||
    (f.kind === "REVERSAL" &&
      (delivered.kind !== "REVERSAL" ||
        f.resourceId !== delivered.resourceId)) ||
    (f.kind === "RESTORATION" &&
      (delivered.kind !== "RESTORATION" ||
        f.resourceId !== delivered.resourceId ||
        f.reversalResourceId !== delivered.reversalResourceId))
  )
    throw new DomainCommandError("PROVIDER_RESOURCE_MISMATCH");
  const execute = () =>
    withTransactionContext(
      pool,
      inboxContext(claim, "ApplyWebhookFacts", deadlineAt),
      async (c) => {
        await c.query("SELECT app_private.lock_organization()");
        if (
          !(
            await c.query<{ current: boolean }>(
              "SELECT app_private.inbox_registration_current() current",
            )
          ).rows[0]?.current
        )
          throw new RegistrationRetry();
        await lockFinance(c, "ACCOUNT", [row.integration_account_id]);
        await verifyAccount(c, row.integration_account_id, provider.account);
        const identity = {
          organizationId: claim.organizationId,
          correlationId: row.correlation_id,
          clientOperationId: claim.token,
        };
        const effect = await applyProviderFact(
          c,
          identity,
          row.integration_account_id,
          f,
        );
        for (const event of effect.auditEvents ?? [effect])
          await audit(c, identity, event);
        await audit(c, identity, {
          entityId: claim.id,
          kind: "WEBHOOK_INBOX",
          event: "WEBHOOK_FACTS_APPLIED",
          after: {
            outcome: effect.outcome ?? "PROCESSED",
            generation: claim.generation,
          },
        });
        const resultIds = [effect.entityId, ...(effect.additionalIds ?? [])];
        await c.query(
          "SELECT app_private.record_command_result($1,$2,$3,'WEBHOOK_INBOX',$4::uuid[],$5)",
          [
            randomUUID(),
            claim.token,
            hashCommandRequest({
              claimId: claim.id,
              generation: claim.generation,
              fact: f,
            }),
            [claim.id, ...resultIds],
            row.correlation_id,
          ],
        );
        // Acquire the inbox lock last; a changed/expired claim rolls back all effects.
        const outcome = effect.outcome ?? "PROCESSED";
        const changed = await c.query(
          "UPDATE app.webhook_inbox SET status=$4,processed_at=CASE WHEN $4='PROCESSED' THEN statement_timestamp() ELSE NULL END,claim_token=NULL,lease_until=NULL,version=version+1 WHERE id=$1 AND status='CLAIMED' AND claim_token=$2 AND claim_generation=$3 AND lease_until>clock_timestamp() RETURNING id",
          [claim.id, claim.token, claim.generation, outcome],
        );
        if (changed.rowCount !== 1)
          throw new DomainCommandError("STALE_INBOX_CLAIM");
        return { id: claim.id, outcome, resultIds, replayed: false };
      },
    );
  for (let n = 0; n < 3; n++) {
    try {
      return await execute();
    } catch (error) {
      if (!(error instanceof RegistrationRetry)) {
        const prior = await completed();
        if (prior) return prior;
        console.warn(
          JSON.stringify({
            event: "INBOX_APPLY_REJECTED",
            correlationId: row.correlation_id,
            code:
              error instanceof DomainCommandError
                ? error.code
                : "TRANSACTION_FAILED",
          }),
        );
        throw error;
      }
    }
  }
  throw new DomainCommandError("RETRY_FINANCIAL_TRANSACTION");
}
export async function finalizeInbox(
  pool: Pool,
  claim: InboxClaim,
  outcome: "TRANSIENT" | "PERMANENT" | "UNCERTAIN",
  errorCode: string,
): Promise<InboxResult> {
  if (!/^[A-Z][A-Z0-9_]{0,99}$/u.test(errorCode))
    throw new DomainCommandError("INVALID_ERROR_CODE");
  return withTransactionContext(
    pool,
    inboxContext(claim, "FinalizeInbox"),
    async (c) => {
      const row = (
        await c.query<InboxRow>(
          "SELECT id,attempts,retry_limit,correlation_id FROM app.webhook_inbox WHERE id=$1",
          [claim.id],
        )
      ).rows[0];
      if (!row) throw new DomainCommandError("STALE_INBOX_CLAIM");
      const status =
        outcome === "UNCERTAIN"
          ? "RECONCILIATION"
          : outcome === "PERMANENT" || row.attempts >= row.retry_limit
            ? "TERMINAL"
            : "READY";
      const delay = status === "READY" ? retryDelayMs(row.attempts) : 0;
      await audit(
        c,
        { correlationId: row.correlation_id, clientOperationId: claim.token },
        {
          entityId: claim.id,
          kind: "WEBHOOK_INBOX",
          event: "INBOX_PROCESSING_FAILED",
          after: { outcome: status, errorCode, attempts: row.attempts },
        },
      );
      await c.query(
        "SELECT app_private.record_command_result($1,$2,$3,'WEBHOOK_INBOX',$4::uuid[],$5)",
        [
          randomUUID(),
          claim.token,
          hashCommandRequest({
            id: claim.id,
            generation: claim.generation,
            outcome,
            errorCode,
          }),
          [claim.id],
          row.correlation_id,
        ],
      );
      const changed = await c.query(
        "UPDATE app.webhook_inbox SET status=$4,available_at=clock_timestamp()+$5::double precision*interval '1 millisecond',claim_token=NULL,lease_until=NULL,last_error_code=$6,version=version+1 WHERE id=$1 AND status='CLAIMED' AND claim_token=$2 AND claim_generation=$3 AND lease_until>clock_timestamp() RETURNING id",
        [claim.id, claim.token, claim.generation, status, delay, errorCode],
      );
      if (changed.rowCount !== 1)
        throw new DomainCommandError("STALE_INBOX_CLAIM");
      return { id: claim.id, outcome: status, resultIds: [], replayed: false };
    },
  );
}
export async function replayInbox(
  pool: Pool,
  input: FinanceIdentity & {
    inboxId: string;
    expectedVersion: string;
    reason: string;
  },
) {
  const id = financeId(input.inboxId),
    reason = financeText(input.reason);
  return financeCommand(
    pool,
    input,
    "ReplayInbox",
    { id, expectedVersion: input.expectedVersion, reason },
    async (c) => {
      const updated = await c.query(
        "UPDATE app.webhook_inbox SET status='READY',available_at=statement_timestamp(),retry_limit=attempts+8,last_error_code=NULL,version=version+1 WHERE id=$1 AND version=$2 AND status IN ('TERMINAL','RECONCILIATION') RETURNING id",
        [id, input.expectedVersion],
      );
      if (updated.rowCount !== 1) throw new DomainCommandError("STALE_VERSION");
      return {
        entityId: id,
        kind: "WEBHOOK_INBOX",
        event: "INBOX_REPLAYED",
        reason,
        after: { status: "READY" },
      };
    },
  );
}
export async function purgeRawPayload(
  pool: Pool,
  input: FinanceIdentity & {
    inboxId: string;
    expectedVersion: string;
    reason: string;
  },
) {
  const id = financeId(input.inboxId),
    reason = financeText(input.reason);
  return financeCommand(
    pool,
    input,
    "PurgeRawPayload",
    { id, expectedVersion: input.expectedVersion, reason },
    async (c) => {
      const updated = await c.query(
        "UPDATE app.webhook_inbox SET raw_payload=NULL,raw_purged_at=statement_timestamp(),version=version+1 WHERE id=$1 AND version=$2 AND raw_payload IS NOT NULL RETURNING id",
        [id, input.expectedVersion],
      );
      if (updated.rowCount !== 1) throw new DomainCommandError("STALE_VERSION");
      return {
        entityId: id,
        kind: "WEBHOOK_INBOX",
        event: "RAW_PAYLOAD_PURGED",
        reason,
        after: { dedupePreserved: true },
      };
    },
  );
}
