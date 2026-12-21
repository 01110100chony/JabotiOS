import "server-only";

import type { Pool, PoolClient } from "pg";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const COMMAND_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,199}$/u;

type UserTransactionContext = Readonly<{
  mode: "USER";
  organizationId: string;
  userId: string;
  commandName: string;
}>;

type SystemTransactionContext = Readonly<{
  mode: "SYSTEM";
  organizationId: string;
  systemOperation: "PLATFORM_ACCESS" | "PLATFORM_RETENTION";
  commandName: string;
}>;

type OutboxTransactionContext = Readonly<{
  mode: "SYSTEM";
  organizationId: string;
  systemOperation: "OUTBOX_DELIVER";
  commandName: "ReadClaimedOutbox" | "FinalizeOutbox";
  claimId: string;
  claimToken: string;
  claimGeneration: string;
  deadlineAt?: number;
}>;

type PdfTransactionContext = Readonly<{
  mode: "SYSTEM";
  organizationId: string;
  systemOperation: "PDF";
  commandName:
    | "ReadQuotePdf"
    | "ReserveQuotePdf"
    | "FinalizeQuotePdf"
    | "ReadJobPdf"
    | "FinalizeJobPdf";
  claimId: string;
  claimToken: string;
  claimGeneration: string;
  deadlineAt?: number;
}>;

type RecurrenceTransactionContext = Readonly<{
  mode: "SYSTEM";
  organizationId: string;
  systemOperation: "RECURRENCE";
  commandName: "GenerateOccurrences";
  claimId: string;
  claimToken: string;
  claimGeneration: string;
  deadlineAt?: number;
}>;

type PublicTransactionContext = Readonly<{
  mode: "PUBLIC_CAPABILITY";
  organizationId: string;
  capabilityId: string;
  commandName: "ResolvePresentedQuoteCapability" | "AcceptQuote";
}>;

type WebhookIngestContext = Readonly<{
  mode: "SYSTEM";
  organizationId: string;
  systemOperation: "WEBHOOK_INGEST";
  integrationAccountId: string;
  commandName: "PersistVerifiedWebhook";
}>;
type PaymentApplyContext = Readonly<{
  mode: "SYSTEM";
  organizationId: string;
  systemOperation: "PAYMENT_APPLY" | "RECONCILE";
  commandName: "ReadClaimedInbox" | "ApplyWebhookFacts" | "FinalizeInbox";
  claimId: string;
  claimToken: string;
  claimGeneration: string;
  deadlineAt?: number;
}>;

export type TransactionContext =
  | UserTransactionContext
  | SystemTransactionContext
  | OutboxTransactionContext
  | PdfTransactionContext
  | RecurrenceTransactionContext
  | WebhookIngestContext
  | PaymentApplyContext
  | PublicTransactionContext;

export type TransactionWork<Result> = (client: PoolClient) => Promise<Result>;

function recordTransactionTiming(
  pool: Pool,
  context: TransactionContext,
  outcome: "committed" | "failed" | "acquire_failed",
  acquireMs: number,
  operationMs: number,
  waitingAtStart: number,
): void {
  if (process.env.NODE_ENV === "test") return;
  // Never log the connection string, SQL, tenant, user, capability or error text.
  console.info("database.transaction", {
    mode: context.mode,
    commandName: context.commandName,
    outcome,
    acquireMs: Math.round(acquireMs),
    operationMs: Math.round(operationMs),
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
    waitingAtStart,
  });
}

function assertUuid(value: string, field: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new TypeError(`${field} must be a canonical UUID`);
  }
}

function assertContext(context: TransactionContext): void {
  if (context.mode === "SYSTEM" && "claimId" in context) {
    assertUuid(context.claimId, "claimId");
    assertUuid(context.claimToken, "claimToken");
    if (!/^[1-9][0-9]*$/u.test(context.claimGeneration))
      throw new TypeError("Invalid claim generation");
  }
  if (context.mode === "PUBLIC_CAPABILITY")
    assertUuid(context.capabilityId, "capabilityId");
  if (context.mode === "SYSTEM" && "integrationAccountId" in context)
    assertUuid(context.integrationAccountId, "integrationAccountId");
  assertUuid(context.organizationId, "organizationId");
  if (!COMMAND_PATTERN.test(context.commandName)) {
    throw new TypeError("commandName has an invalid format");
  }
  if (context.mode === "USER") {
    assertUuid(context.userId, "userId");
  }
}

export async function setTransactionContext(
  client: PoolClient,
  context: TransactionContext,
): Promise<void> {
  assertContext(context);
  if (
    context.mode === "SYSTEM" &&
    "deadlineAt" in context &&
    context.deadlineAt !== undefined
  ) {
    const remaining = Math.min(
      5000,
      Math.floor(context.deadlineAt - Date.now()),
    );
    if (remaining <= 0) throw new Error("OUTBOX_BUDGET_EXHAUSTED");
    await client.query(
      "SELECT set_config('transaction_timeout',$1,true),set_config('statement_timeout',$1,true)",
      [String(remaining)],
    );
  }
  const userId = context.mode === "USER" ? context.userId : "";
  const systemOperation =
    context.mode === "SYSTEM" ? context.systemOperation : "";

  await client.query(
    `SELECT
       set_config('app.mode', $1, true),
       set_config('app.organization_id', $2, true),
       set_config('app.user_id', $3, true),
       set_config('app.capability_id', $9, true),
       set_config('app.system_operation', $4, true),
       set_config('app.claim_id', $6, true),
       set_config('app.claim_token', $7, true),
       set_config('app.claim_generation', $8, true),
       set_config('app.command_name', $5, true),
       set_config('app.integration_account_id', $10, true)`,
    [
      context.mode,
      context.organizationId,
      userId,
      systemOperation,
      context.commandName,
      "claimId" in context ? context.claimId : "",
      "claimToken" in context ? context.claimToken : "",
      "claimGeneration" in context ? context.claimGeneration : "",
      context.mode === "PUBLIC_CAPABILITY" ? context.capabilityId : "",
      "integrationAccountId" in context ? context.integrationAccountId : "",
    ],
  );

  const validation = await client.query<{ valid: boolean }>(
    "SELECT app_private.context_is_valid() AS valid",
  );
  if (validation.rows[0]?.valid !== true) {
    throw new Error("Database rejected the transaction authority context");
  }
}

export async function withTransactionContext<Result>(
  pool: Pool,
  context: TransactionContext,
  work: TransactionWork<Result>,
  transactionMode?: "REPEATABLE_READ_READ_ONLY",
): Promise<Result> {
  assertContext(context);
  const startedAt = performance.now();
  const waitingAtStart = pool.waitingCount;
  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch (error) {
    recordTransactionTiming(
      pool,
      context,
      "acquire_failed",
      performance.now() - startedAt,
      0,
      waitingAtStart,
    );
    throw error;
  }
  const acquiredAt = performance.now();
  let outcome: "committed" | "failed" = "failed";
  let clientDestroyed = false;
  let connectionFailed = false;
  const onConnectionError = () => {
    connectionFailed = true;
  };
  client.on("error", onConnectionError);

  try {
    await client.query(
      transactionMode === "REPEATABLE_READ_READ_ONLY"
        ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
        : "BEGIN",
    );
    await setTransactionContext(client, context);
    const result = await work(client);
    await client.query("COMMIT");
    outcome = "committed";
    return result;
  } catch (error) {
    if (
      connectionFailed ||
      (error instanceof Error &&
        "severity" in error &&
        error.severity === "FATAL")
    ) {
      clientDestroyed = true;
      client.release(true);
      throw error;
    }
    try {
      await client.query("ROLLBACK");
    } catch {
      clientDestroyed = true;
      client.release(true);
      throw error;
    }
    throw error;
  } finally {
    if (!clientDestroyed) client.release(connectionFailed);
    client.removeListener("error", onConnectionError);
    recordTransactionTiming(
      pool,
      context,
      outcome,
      acquiredAt - startedAt,
      performance.now() - acquiredAt,
      waitingAtStart,
    );
  }
}
