import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { withTransactionContext } from "../db/transaction-context";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";

export type OutboxClaim = Readonly<{
  organizationId: string;
  id: string;
  token: string;
  generation: string;
}>;
export type OutboxStatus =
  "READY" | "CLAIMED" | "DONE" | "TERMINAL" | "RECONCILIATION";
export type OutboxOutcome = Readonly<{
  kind: "DONE" | "TRANSIENT" | "PERMANENT" | "UNCERTAIN";
  errorCode?: string;
}>;
export type OutboxMessage = Readonly<{
  id: string;
  organization_id: string;
  message_type: string;
  payload_version: number;
  payload: unknown;
  idempotency_key: string;
  attempts: number;
  retry_limit: number;
  correlation_id: string;
  status: OutboxStatus;
}>;
type TenantUser = Readonly<{ organizationId: string; verifiedUserId: string }>;
type Effect = Readonly<{
  organizationId: string;
  messageType: string;
  payloadVersion: number;
  payload: Readonly<Record<string, unknown>>;
  idempotencyKey: string;
  correlationId: string;
  clientOperationId: string;
}>;

// Called on the authorized root command's handle; its audit/receipt cover the enqueue.
export async function enqueueEffect(
  client: PoolClient,
  input: Effect,
): Promise<string> {
  if (!Number.isSafeInteger(input.payloadVersion) || input.payloadVersion < 1)
    throw new DomainCommandError("INVALID_PAYLOAD_VERSION");
  const result = await client.query<{ id: string }>(
    `INSERT INTO app.outbox_messages(id,organization_id,provenance_source,correlation_id,client_operation_id,scope,message_type,payload_version,payload,idempotency_key)
     VALUES($1,$2,'USER_ENTRY',$3,$4,'TENANT',$5,$6,$7::jsonb,$8)
     ON CONFLICT(organization_id,message_type,idempotency_key) DO NOTHING RETURNING id`,
    [
      randomUUID(),
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      input.messageType,
      input.payloadVersion,
      JSON.stringify(input.payload),
      input.idempotencyKey,
    ],
  );
  if (result.rows[0]) return result.rows[0].id;
  const existing = await client.query<{
    id: string;
    payload_version: number;
    payload: Record<string, unknown>;
  }>(
    "SELECT id,payload_version,payload FROM app.outbox_messages WHERE organization_id=$1 AND message_type=$2 AND idempotency_key=$3",
    [input.organizationId, input.messageType, input.idempotencyKey],
  );
  const row = existing.rows[0];
  if (
    !row ||
    row.payload_version !== input.payloadVersion ||
    !hashCommandRequest(row.payload).equals(hashCommandRequest(input.payload))
  )
    throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
  return row.id;
}

export async function claimOutbox(
  pool: Pool,
  limit = 20,
  deadlineAt?: number,
): Promise<OutboxClaim[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20)
    throw new DomainCommandError("INVALID_BATCH_LIMIT");
  const client = await pool.connect();
  let destroyed = false;
  let connectionFailed = false;
  const onConnectionError = () => {
    connectionFailed = true;
  };
  client.on("error", onConnectionError);
  try {
    await client.query("BEGIN");
    const remaining = Math.min(
      5000,
      Math.floor((deadlineAt ?? Date.now() + 5000) - Date.now()),
    );
    if (remaining <= 0) throw new DomainCommandError("OUTBOX_BUDGET_EXHAUSTED");
    await client.query(
      "SELECT set_config('transaction_timeout',$1,true),set_config('statement_timeout',$1,true)",
      [String(remaining)],
    );
    const rows = await client.query<{
      organization_id: string;
      id: string;
      claim_token: string;
      claim_generation: string;
    }>("SELECT * FROM app_private.claim_outbox($1)", [limit]);
    await client.query("COMMIT");
    return rows.rows.map((r) => ({
      organizationId: r.organization_id,
      id: r.id,
      token: r.claim_token,
      generation: r.claim_generation,
    }));
  } catch (error) {
    if (
      connectionFailed ||
      (error instanceof Error &&
        "severity" in error &&
        error.severity === "FATAL")
    ) {
      destroyed = true;
      client.release(true);
      throw error;
    }
    try {
      await client.query("ROLLBACK");
    } catch {
      destroyed = true;
      client.release(true);
    }
    throw error;
  } finally {
    if (!destroyed) client.release(connectionFailed);
    client.removeListener("error", onConnectionError);
  }
}

function claimContext(
  claim: OutboxClaim,
  commandName: "ReadClaimedOutbox" | "FinalizeOutbox",
  deadlineAt?: number,
) {
  return {
    mode: "SYSTEM",
    organizationId: claim.organizationId,
    systemOperation: "OUTBOX_DELIVER",
    commandName,
    claimId: claim.id,
    claimToken: claim.token,
    claimGeneration: claim.generation,
    ...(deadlineAt === undefined ? {} : { deadlineAt }),
  } as const;
}
export async function readClaimedOutbox(
  pool: Pool,
  claim: OutboxClaim,
  deadlineAt?: number,
): Promise<OutboxMessage> {
  return withTransactionContext(
    pool,
    claimContext(claim, "ReadClaimedOutbox", deadlineAt),
    async (client) => {
      const result = await client.query<OutboxMessage>(
        `SELECT id,organization_id,message_type,payload_version,payload,idempotency_key,attempts,retry_limit,correlation_id,status FROM app.outbox_messages WHERE id=$1`,
        [claim.id],
      );
      const row = result.rows[0];
      if (!row) throw new DomainCommandError("STALE_OUTBOX_CLAIM");
      return row;
    },
  );
}
export function retryDelayMs(attempt: number): number {
  if (!Number.isSafeInteger(attempt) || attempt < 1)
    throw new DomainCommandError("INVALID_RETRY_ATTEMPT");
  const base =
    [15, 30, 60, 120, 240, 480, 900][Math.min(attempt - 1, 6)] ?? 900;
  return base * 1000 + randomInt(base * 200 + 1);
}
async function evidence(
  client: PoolClient,
  input: { id: string; correlationId: string; clientOperationId: string },
  source: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  reason: string | null,
  hash: Buffer,
): Promise<void> {
  const policy = await client.query<{ id: string }>(
    "SELECT id FROM app.retention_policies WHERE data_class='AUDIT' ORDER BY policy_version DESC LIMIT 1",
  );
  if (!policy.rows[0]) throw new DomainCommandError("AUDIT_POLICY_NOT_FOUND");
  await client.query(
    "SELECT app_private.append_audit($1,'outbox_message',$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9)",
    [
      randomUUID(),
      input.id,
      source,
      JSON.stringify(before),
      JSON.stringify(after),
      reason,
      policy.rows[0].id,
      input.correlationId,
      input.clientOperationId,
    ],
  );
  await client.query(
    "SELECT app_private.record_command_result($1,$2,$3,'outbox_message',$4::uuid[],$5)",
    [
      randomUUID(),
      input.clientOperationId,
      hash,
      [input.id],
      input.correlationId,
    ],
  );
}
export async function finalizeOutbox(
  pool: Pool,
  claim: OutboxClaim,
  outcome: OutboxOutcome,
  deadlineAt?: number,
): Promise<void> {
  if (
    outcome.errorCode !== undefined &&
    !/^[A-Z][A-Z0-9_]{0,99}$/u.test(outcome.errorCode)
  )
    throw new DomainCommandError("INVALID_ERROR_CODE");
  const hash = hashCommandRequest({
    id: claim.id,
    generation: claim.generation,
    kind: outcome.kind,
    errorCode: outcome.errorCode ?? null,
  });
  await withTransactionContext(
    pool,
    claimContext(claim, "FinalizeOutbox", deadlineAt),
    async (client) => {
      const receipt = await client.query<{ request_hash: Buffer }>(
        "SELECT request_hash FROM app_private.lookup_command_result($1)",
        [claim.token],
      );
      if (receipt.rows[0]) {
        if (!receipt.rows[0].request_hash.equals(hash))
          throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
        return;
      }
      const result = await client.query<OutboxMessage>(
        "SELECT id,attempts,retry_limit,correlation_id,status FROM app.outbox_messages WHERE id=$1 FOR UPDATE",
        [claim.id],
      );
      const row = result.rows[0];
      const current = await client.query<{ valid: boolean }>(
        "SELECT app_private.outbox_claim_current($1) AS valid",
        [claim.id],
      );
      if (!row || row.status !== "CLAIMED" || current.rows[0]?.valid !== true) {
        const completed = await client.query<{ request_hash: Buffer }>(
          "SELECT request_hash FROM app_private.lookup_command_result($1)",
          [claim.token],
        );
        if (completed.rows[0]?.request_hash.equals(hash)) return;
        if (completed.rows[0])
          throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
        throw new DomainCommandError("STALE_OUTBOX_CLAIM");
      }
      const status: OutboxStatus =
        outcome.kind === "DONE"
          ? "DONE"
          : outcome.kind === "UNCERTAIN"
            ? "RECONCILIATION"
            : outcome.kind === "TRANSIENT" && row.attempts < row.retry_limit
              ? "READY"
              : "TERMINAL";
      const error =
        outcome.kind === "DONE"
          ? null
          : (outcome.errorCode ??
            (status === "TERMINAL"
              ? "RETRY_EXHAUSTED"
              : "EXTERNAL_EFFECT_FAILED"));
      await evidence(
        client,
        {
          id: claim.id,
          correlationId: row.correlation_id,
          clientOperationId: claim.token,
        },
        "outbox.finalize",
        { status: "CLAIMED", generation: claim.generation },
        { status, attempts: row.attempts, errorCode: error },
        null,
        hash,
      );
      const updated = await client.query(
        `UPDATE app.outbox_messages SET status=$2,claim_token=NULL,lease_until=NULL,completed_at=CASE WHEN $2='DONE' THEN transaction_timestamp() ELSE NULL END,last_error_code=$3,available_at=CASE WHEN $2='READY' THEN clock_timestamp()+($4::integer*interval '1 millisecond') ELSE available_at END,version=version+1 WHERE id=$1 AND claim_token=$5 AND claim_generation=$6`,
        [
          claim.id,
          status,
          error,
          status === "READY" ? retryDelayMs(row.attempts) : 0,
          claim.token,
          claim.generation,
        ],
      );
      if (updated.rowCount !== 1)
        throw new DomainCommandError("STALE_OUTBOX_CLAIM");
    },
  );
}
export async function replayOutbox(
  pool: Pool,
  input: TenantUser & {
    id: string;
    expectedVersion: string;
    reason: string;
    clientOperationId: string;
    correlationId: string;
  },
): Promise<void> {
  if (!input.reason.trim() || input.reason.length > 10000)
    throw new DomainCommandError("INVALID_REASON");
  const hash = hashCommandRequest({
    id: input.id,
    expectedVersion: input.expectedVersion,
    reason: input.reason,
  });
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "ReplayOutbox",
    },
    async (client) => {
      await client.query("SELECT app_private.lock_organization()");
      const role = await client.query<{ role: string }>(
        "SELECT app_private.active_role() AS role",
      );
      if (role.rows[0]?.role !== "OWNER")
        throw new DomainCommandError("FORBIDDEN");
      const receipt = await client.query<{ request_hash: Buffer }>(
        "SELECT request_hash FROM app_private.lookup_command_result($1)",
        [input.clientOperationId],
      );
      if (receipt.rows[0]) {
        if (!receipt.rows[0].request_hash.equals(hash))
          throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
        return;
      }
      const result = await client.query<{
        status: OutboxStatus;
        version: string;
        attempts: number;
      }>(
        "SELECT status,version,attempts FROM app.outbox_messages WHERE id=$1 FOR UPDATE",
        [input.id],
      );
      const row = result.rows[0];
      if (!row) throw new DomainCommandError("OUTBOX_NOT_FOUND");
      if (row.version !== input.expectedVersion)
        throw new DomainCommandError("STALE_VERSION");
      if (row.status !== "TERMINAL" && row.status !== "RECONCILIATION")
        throw new DomainCommandError("OUTBOX_NOT_REPLAYABLE");
      await evidence(
        client,
        input,
        "outbox.replay",
        { status: row.status },
        {
          status: "READY",
          attempts: row.attempts,
          retryLimit: row.attempts + 8,
        },
        input.reason,
        hash,
      );
      await client.query(
        "UPDATE app.outbox_messages SET status='READY',available_at=transaction_timestamp(),retry_limit=attempts+8,last_error_code=NULL,version=version+1 WHERE id=$1",
        [input.id],
      );
    },
  );
}
export type OutboxStatusDto = Readonly<{
  id: string;
  message_type: string;
  status: OutboxStatus;
  attempts: number;
  retry_limit: number;
  available_at: Date;
  created_at: Date;
  last_error_code: string | null;
  version: string;
}>;
async function statusQuery(
  pool: Pool,
  input: TenantUser,
  query: "ReadyOutbox" | "OldestReady" | "OutboxFailures",
): Promise<OutboxStatusDto[]> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: query,
    },
    async (client) => {
      const condition =
        query === "OutboxFailures"
          ? "status IN ('TERMINAL','RECONCILIATION')"
          : "status='READY'";
      const result = await client.query<OutboxStatusDto>(
        `SELECT id,message_type,status,attempts,retry_limit,available_at,created_at,last_error_code,version FROM app.outbox_messages WHERE ${condition} ORDER BY available_at,id LIMIT $1`,
        [query === "OldestReady" ? 1 : 100],
      );
      return result.rows;
    },
  );
}
export const readyOutbox = (pool: Pool, input: TenantUser) =>
  statusQuery(pool, input, "ReadyOutbox");
export const oldestReady = (pool: Pool, input: TenantUser) =>
  statusQuery(pool, input, "OldestReady");
export const outboxFailures = (pool: Pool, input: TenantUser) =>
  statusQuery(pool, input, "OutboxFailures");
