import "server-only";
import { randomUUID, timingSafeEqual } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { setTransactionContext } from "../db/transaction-context";
import { hashQuoteCapabilityToken } from "./quote-commands";
import {
  parseQuoteSnapshot,
  quoteSnapshotHash,
  type QuoteSnapshot,
} from "../files/quote-pdf";
import type {
  StorageLocation,
  StorageProvider,
} from "../files/storage-provider";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
function unavailable(): never {
  throw new DomainCommandError("CAPABILITY_UNAVAILABLE");
}
function uuid(s: string) {
  if (!uuidPattern.test(s))
    throw new DomainCommandError("INVALID_OPERATION_ID");
  return s;
}
type Resolved = {
  organization_id: string;
  capability_id: string;
  quote_id: string;
  action: "VIEW_QUOTE" | "ACCEPT_QUOTE";
};
// Token resolution, full context and every protected statement share this connection/transaction.
async function withCapability<T>(
  pool: Pool,
  token: string,
  commandName: "ResolvePresentedQuoteCapability" | "AcceptQuote",
  work: (c: PoolClient, r: Resolved) => Promise<T>,
): Promise<T> {
  let hash: Buffer;
  try {
    hash = hashQuoteCapabilityToken(token);
  } catch {
    unavailable();
  }
  const c = await pool.connect();
  let failed = false,
    destroyed = false;
  const onError = () => {
    failed = true;
  };
  c.on("error", onError);
  try {
    await c.query("BEGIN");
    const rows = await c.query<Resolved>(
      "SELECT organization_id,capability_id,quote_id,action FROM app_private.resolve_quote_capability($1)",
      [hash],
    );
    const r = rows.rows[0];
    if (!r) unavailable();
    await setTransactionContext(c, {
      mode: "PUBLIC_CAPABILITY",
      organizationId: r.organization_id,
      capabilityId: r.capability_id,
      commandName,
    });
    const result = await work(c, r);
    await c.query("COMMIT");
    return result;
  } catch (error) {
    if (
      failed ||
      (error instanceof Error &&
        "severity" in error &&
        error.severity === "FATAL")
    ) {
      destroyed = true;
      c.release(true);
      throw error;
    }
    try {
      await c.query("ROLLBACK");
    } catch {
      destroyed = true;
      c.release(true);
    }
    throw error;
  } finally {
    if (!destroyed) c.release(failed);
    c.removeListener("error", onError);
  }
}
type PresentedRow = {
  id: string;
  series_id: string;
  version: string;
  status: string;
  valid_until: Date | null;
  presented_snapshot: unknown;
  snapshot_sha256: Buffer | null;
  sent_at: Date | null;
};
async function quote(c: PoolClient, r: Resolved) {
  const rows = await c.query<PresentedRow>(
    "SELECT id,series_id,version,status,valid_until,presented_snapshot,snapshot_sha256,sent_at FROM app.quotes WHERE id=$1",
    [r.quote_id],
  );
  const q = rows.rows[0];
  if (!q || !q.sent_at || !q.snapshot_sha256 || q.presented_snapshot === null)
    unavailable();
  const snapshot = parseQuoteSnapshot(q.presented_snapshot);
  if (!timingSafeEqual(quoteSnapshotHash(snapshot), q.snapshot_sha256))
    unavailable();
  return { q, snapshot };
}
async function pdf(c: PoolClient, r: Resolved) {
  const rows = await c.query<StorageLocation & { id: string }>(
    "SELECT o.id,o.provider_key,o.bucket,o.object_key,o.reserved_bytes::text FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE a.quote_id=$1 AND a.purpose='PDF' AND o.status='READY' AND o.intended_use='QUOTE_PDF' AND o.visibility='PRESENTED_QUOTE' ORDER BY o.id LIMIT 1",
    [r.quote_id],
  );
  return rows.rows[0] ?? null;
}
export type PublicPresentation = {
  snapshot: QuoteSnapshot;
  status: string;
  canAccept: boolean;
  pdfReady: boolean;
};
export async function resolvePresentedQuoteCapability(
  pool: Pool,
  token: string,
): Promise<PublicPresentation> {
  return withCapability(
    pool,
    token,
    "ResolvePresentedQuoteCapability",
    async (c, r) => {
      const { q, snapshot } = await quote(c, r),
        file = await pdf(c, r);
      const valid = await c.query<{ valid: boolean }>(
        "SELECT valid_until>statement_timestamp() AS valid FROM app.quotes WHERE id=$1",
        [r.quote_id],
      );
      return {
        snapshot,
        status:
          q.status === "SENT" && !valid.rows[0]?.valid ? "EXPIRED" : q.status,
        canAccept:
          r.action === "ACCEPT_QUOTE" &&
          q.status === "SENT" &&
          valid.rows[0]?.valid === true &&
          file !== null,
        pdfReady: file !== null,
      };
    },
  );
}
export async function publicQuoteDownload(
  pool: Pool,
  token: string,
  storage: Pick<StorageProvider, "signDownload">,
): Promise<string> {
  const object = await withCapability(
    pool,
    token,
    "ResolvePresentedQuoteCapability",
    async (c, r) => {
      await quote(c, r);
      const object = await pdf(c, r);
      if (!object) unavailable();
      return object;
    },
  );
  return storage.signDownload(object);
}
export type PublicAcceptanceResult = {
  acceptanceId: string;
  quoteId: string;
  seriesId: string;
};
async function replay(
  c: PoolClient,
  operation: string,
  hash?: Buffer,
): Promise<PublicAcceptanceResult | null> {
  const result = await c.query<{
    request_hash: Buffer;
    result_kind: string;
    result_ids: string[];
  }>(
    "SELECT request_hash,result_kind,result_ids FROM app_private.lookup_command_result($1)",
    [operation],
  );
  const row = result.rows[0];
  if (!row) return null;
  if (hash && !timingSafeEqual(row.request_hash, hash))
    throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
  const [acceptanceId, quoteId, seriesId] = row.result_ids;
  if (
    row.result_kind !== "quote_acceptance" ||
    !acceptanceId ||
    !quoteId ||
    !seriesId ||
    row.result_ids.length !== 3
  )
    throw Error("INVALID_PUBLIC_ACCEPTANCE_RECEIPT");
  return { acceptanceId, quoteId, seriesId };
}
export async function publicAcceptanceReceipt(
  pool: Pool,
  token: string,
  operation: string,
): Promise<boolean> {
  if (!uuidPattern.test(operation)) return false;
  return withCapability(
    pool,
    token,
    "AcceptQuote",
    async (c) => !!(await replay(c, operation)),
  );
}
// ConsumeAcceptanceCapability is an internal named command: never exposed as a standalone RPC.
// It runs only after this principal's immutable acceptance/receipt exists, inside AcceptQuote's commit.
async function consumeAcceptanceCapability(c: PoolClient, r: Resolved) {
  const changed = await c.query(
    "UPDATE app.public_capabilities SET consumed_at=transaction_timestamp(),version=version+1 WHERE id=$1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>statement_timestamp()",
    [r.capability_id],
  );
  if (changed.rowCount !== 1) unavailable();
}
export async function acceptQuotePublic(
  pool: Pool,
  input: {
    token: string;
    clientOperationId: string;
    correlationId: string;
    acceptorName: string;
    acceptorReference?: string | null;
  },
): Promise<PublicAcceptanceResult> {
  const operation = uuid(input.clientOperationId),
    correlation = uuid(input.correlationId),
    name = input.acceptorName.trim(),
    reference = input.acceptorReference?.trim() || null;
  if (!name || name.length > 200 || (reference && reference.length > 512))
    throw new DomainCommandError("INVALID_ACCEPTOR");
  const hash = hashCommandRequest({
    channel: "PUBLIC_LINK",
    acceptorName: name,
    acceptorReference: reference,
  });
  return withCapability(pool, input.token, "AcceptQuote", async (c, r) => {
    const completed = await replay(c, operation, hash);
    if (completed) return completed;
    if (r.action !== "ACCEPT_QUOTE") unavailable();
    await c.query("SAVEPOINT public_accept_lock");
    try {
      await c.query(
        "SELECT organization_id,capability_id,quote_id,series_id FROM app_private.lock_quote_series_for_public_acceptance()",
      );
    } catch (error) {
      await c.query("ROLLBACK TO SAVEPOINT public_accept_lock");
      const completed = await replay(c, operation, hash);
      if (completed) return completed;
      if (error instanceof Error && "code" in error && error.code === "42501")
        unavailable();
      throw error;
    }
    // A concurrent identical accept can consume the capability while we wait on the series.
    const afterLock = await replay(c, operation, hash);
    if (afterLock) return afterLock;
    const live = await c.query<{ live: boolean }>(
      "SELECT app_private.capability_allows($1,'ACCEPT_QUOTE') AS live",
      [r.quote_id],
    );
    if (!live.rows[0]?.live) unavailable();
    const { q } = await quote(c, r);
    const eligible = await c.query<{ valid: boolean }>(
      "SELECT status='SENT' AND valid_until>statement_timestamp() AS valid FROM app.quotes WHERE id=$1",
      [q.id],
    );
    if (!eligible.rows[0]?.valid || !(await pdf(c, r))) unavailable();
    const id = randomUUID();
    await c.query(
      "INSERT INTO app.quote_acceptances(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,quote_id,accepted_at,channel,acceptor_name,acceptor_reference,snapshot_sha256,presented_snapshot)VALUES($1,$2,'PUBLIC_LINK',$3,$4,$5,$6,transaction_timestamp(),'PUBLIC_LINK',$7,$8,$9,$10::jsonb)",
      [
        id,
        r.organization_id,
        correlation,
        operation,
        q.series_id,
        q.id,
        name,
        reference,
        q.snapshot_sha256,
        JSON.stringify(q.presented_snapshot),
      ],
    );
    // Receipt before projection: this proves ownership without exposing another token's acceptance.
    await c.query(
      "SELECT app_private.record_command_result($1,$2,$3,'quote_acceptance',$4::uuid[],$5)",
      [randomUUID(), operation, hash, [id, q.id, q.series_id], correlation],
    );
    const projected = await c.query(
      "UPDATE app.quotes SET status='ACCEPTED',version=version+1 WHERE id=$1 AND status='SENT' AND version=$2",
      [q.id, q.version],
    );
    if (projected.rowCount !== 1) unavailable();
    const policy = await c.query<{ id: string }>(
      "SELECT app_private.public_audit_policy() AS id",
    );
    if (!policy.rows[0]?.id) unavailable();
    await c.query(
      "SELECT app_private.append_audit($1,'quote_acceptance',$2,'quote.accept_public',NULL,$3::jsonb,NULL,$4,$5,$6)",
      [
        randomUUID(),
        id,
        JSON.stringify({
          quoteId: q.id,
          channel: "PUBLIC_LINK",
          snapshotSha256: q.snapshot_sha256?.toString("hex"),
          capabilityConsumed: true,
        }),
        policy.rows[0].id,
        correlation,
        operation,
      ],
    );
    await consumeAcceptanceCapability(c, r);
    return { acceptanceId: id, quoteId: q.id, seriesId: q.series_id };
  });
}
