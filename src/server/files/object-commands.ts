import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";
import type { QuoteIdentity } from "../customers-sales/quote-commands";
import { inspectStoredBytes, type FileMime } from "./file-inspection";
import type { StorageLocation, StorageProvider } from "./storage-provider";
export type StoredObject = StorageLocation & {
  id: string;
  organization_id: string;
  version: string;
  declared_mime: FileMime;
  status: "PENDING" | "READY" | "REJECTED" | "DELETED";
  expires_at: Date;
  intended_use: string;
  visibility: string;
  checksum_sha256: Buffer | null;
  quote_id: string;
  purpose: string;
};
type Result = { objectId: string; quoteId: string; replayed: boolean };
type Command =
  | "ReserveUpload"
  | "ReplaceObject"
  | "AttachReservedObject"
  | "FinalizeUpload"
  | "RejectUpload";
const columns =
  "o.id,o.organization_id,o.version,o.provider_key,o.bucket,o.object_key,o.reserved_bytes,o.declared_mime,o.status,o.expires_at,o.intended_use,o.visibility,o.checksum_sha256,a.quote_id,a.purpose";
export async function objectMetadata(
  pool: Pool,
  input: { organizationId: string; verifiedUserId: string; objectId: string },
): Promise<StoredObject> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "ObjectMetadata",
    },
    async (c) => {
      const r = await c.query<StoredObject>(
        `SELECT ${columns} FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE o.id=$1`,
        [input.objectId],
      );
      if (!r.rows[0]) throw new DomainCommandError("OBJECT_NOT_FOUND");
      return r.rows[0];
    },
  );
}
async function command(
  pool: Pool,
  input: QuoteIdentity,
  name: Command,
  payload: Record<string, unknown>,
  work: (c: PoolClient) => Promise<{
    objectId: string;
    quoteId: string;
    after: Record<string, unknown>;
    reason?: string;
  }>,
): Promise<Result> {
  const hash = hashCommandRequest(payload);
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: name,
    },
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      const role = await c.query<{ role: string }>(
        "SELECT app_private.active_role() AS role",
      );
      if (!["OWNER", "MANAGER"].includes(role.rows[0]?.role ?? ""))
        throw new DomainCommandError("FORBIDDEN");
      const receipt = await c.query<{
        request_hash: Buffer;
        result_ids: string[];
      }>(
        "SELECT request_hash,result_ids FROM app_private.lookup_command_result($1)",
        [input.clientOperationId],
      );
      const prior = receipt.rows[0];
      if (prior) {
        if (!prior.request_hash.equals(hash))
          throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
        const [objectId, quoteId] = prior.result_ids;
        if (!objectId || !quoteId)
          throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
        return { objectId, quoteId, replayed: true };
      }
      const r = await work(c);
      const policy = await c.query<{ id: string }>(
        "SELECT id FROM app.retention_policies WHERE data_class='AUDIT' ORDER BY policy_version DESC LIMIT 1",
      );
      if (!policy.rows[0])
        throw new DomainCommandError("AUDIT_POLICY_NOT_FOUND");
      await c.query(
        "SELECT app_private.append_audit($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10)",
        [
          randomUUID(),
          "stored_object",
          r.objectId,
          `files.${name}`,
          null,
          JSON.stringify(r.after),
          r.reason ?? null,
          policy.rows[0].id,
          input.correlationId,
          input.clientOperationId,
        ],
      );
      await c.query(
        "SELECT app_private.record_command_result($1,$2,$3,$4,$5::uuid[],$6)",
        [
          randomUUID(),
          input.clientOperationId,
          hash,
          "stored_object",
          [r.objectId, r.quoteId],
          input.correlationId,
        ],
      );
      return { objectId: r.objectId, quoteId: r.quoteId, replayed: false };
    },
  );
}
async function lockQuote(c: PoolClient, quoteId: string) {
  const r = await c.query<{
    id: string;
    series_id: string;
    status: string;
    version: string;
  }>("SELECT id,series_id,status,version FROM app.quotes WHERE id=$1", [
    quoteId,
  ]);
  const q = r.rows[0];
  if (!q) throw new DomainCommandError("QUOTE_NOT_FOUND");
  await c.query("SELECT id FROM app.quote_series WHERE id=$1 FOR UPDATE", [
    q.series_id,
  ]);
  const locked = await c.query<{
    id: string;
    series_id: string;
    status: string;
    version: string;
  }>("SELECT id,series_id,status,version FROM app.quotes WHERE id=$1", [
    quoteId,
  ]);
  if (!locked.rows[0]) throw new DomainCommandError("QUOTE_NOT_FOUND");
  return locked.rows[0];
}
async function attachReservedObjectInTransaction(
  c: PoolClient,
  input: QuoteIdentity & {
    quoteId: string;
    objectId: string;
    purpose: "PDF" | "EVIDENCE" | "REFERENCE";
  },
): Promise<void> {
  // Internal same-transaction command: reserve creates this explicit link before bytes exist.
  await c.query("SELECT app_private.lock_stored_object($1)", [input.objectId]);
  await c.query(
    "INSERT INTO app.quote_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,stored_object_id,purpose) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7)",
    [
      randomUUID(),
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      input.quoteId,
      input.objectId,
      input.purpose,
    ],
  );
}
export async function attachReservedObject(
  pool: Pool,
  input: QuoteIdentity & {
    quoteId: string;
    objectId: string;
    purpose: "PDF" | "EVIDENCE" | "REFERENCE";
  },
): Promise<Result> {
  return command(
    pool,
    input,
    "AttachReservedObject",
    {
      quoteId: input.quoteId,
      objectId: input.objectId,
      purpose: input.purpose,
    },
    async (c) => {
      await lockQuote(c, input.quoteId);
      await c.query("SELECT app_private.lock_stored_object($1)", [
        input.objectId,
      ]);
      const existing = await c.query<{ quote_id: string; purpose: string }>(
        "SELECT quote_id,purpose FROM app.quote_attachments WHERE stored_object_id=$1",
        [input.objectId],
      );
      if (existing.rows[0]) {
        if (
          existing.rows[0].quote_id !== input.quoteId ||
          existing.rows[0].purpose !== input.purpose
        )
          throw new DomainCommandError("OBJECT_ALREADY_ATTACHED");
      } else await attachReservedObjectInTransaction(c, input);
      return {
        objectId: input.objectId,
        quoteId: input.quoteId,
        after: { quoteId: input.quoteId, purpose: input.purpose },
      };
    },
  );
}
type Reserve = QuoteIdentity & {
  quoteId: string;
  expectedQuoteVersion: string;
  declaredMime: FileMime;
  reservedBytes: string;
  purpose: "EVIDENCE" | "REFERENCE";
  replacementOfId?: string;
};
export async function reserveUpload(
  pool: Pool,
  input: Reserve,
): Promise<Result> {
  return reserve(pool, input, "ReserveUpload");
}
export async function replaceObject(
  pool: Pool,
  input: Reserve & { replacementOfId: string },
): Promise<Result> {
  return reserve(pool, input, "ReplaceObject");
}
async function reserve(
  pool: Pool,
  input: Reserve,
  name: "ReserveUpload" | "ReplaceObject",
): Promise<Result> {
  if (
    !/^[1-9][0-9]*$/u.test(input.reservedBytes) ||
    BigInt(input.reservedBytes) >
      (input.declaredMime === "application/pdf" ? 15728640n : 12582912n) ||
    !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(
      input.declaredMime,
    ) ||
    !["EVIDENCE", "REFERENCE"].includes(input.purpose)
  )
    throw new DomainCommandError("INVALID_UPLOAD_RESERVATION");
  const payload = {
    quoteId: input.quoteId,
    expectedQuoteVersion: input.expectedQuoteVersion,
    declaredMime: input.declaredMime,
    reservedBytes: input.reservedBytes,
    purpose: input.purpose,
    replacementOfId: input.replacementOfId ?? null,
  };
  return command(pool, input, name, payload, async (c) => {
    const q = await lockQuote(c, input.quoteId);
    if (q.version !== input.expectedQuoteVersion)
      throw new DomainCommandError("STALE_VERSION");
    if (input.replacementOfId) {
      await c.query("SELECT app_private.lock_stored_object($1)", [
        input.replacementOfId,
      ]);
      const original = await c.query<{ quote_id: string; purpose: string }>(
        "SELECT a.quote_id,a.purpose FROM app.quote_attachments a JOIN app.stored_objects o ON o.organization_id=a.organization_id AND o.id=a.stored_object_id WHERE o.id=$1 AND o.status IN ('READY','REJECTED')",
        [input.replacementOfId],
      );
      if (
        original.rows[0]?.quote_id !== input.quoteId ||
        original.rows[0]?.purpose !== input.purpose
      )
        throw new DomainCommandError("INVALID_REPLACEMENT");
    }
    const usage = await c.query<{ quota: string; used: string }>(
      "SELECT o.object_quota_bytes AS quota,coalesce((SELECT sum(reserved_bytes) FROM app.stored_objects WHERE status IN ('PENDING','READY')),0)::text AS used FROM app.organizations o WHERE id=$1",
      [input.organizationId],
    );
    const limit = usage.rows[0];
    if (
      !limit ||
      BigInt(limit.used) + BigInt(input.reservedBytes) > BigInt(limit.quota)
    )
      throw new DomainCommandError("OBJECT_QUOTA_EXCEEDED");
    const membership = await c.query<{ id: string }>(
      "SELECT id FROM app.memberships WHERE user_id=$1 AND status='ACTIVE'",
      [input.verifiedUserId],
    );
    if (!membership.rows[0]) throw new DomainCommandError("FORBIDDEN");
    const policy = await c.query<{ id: string }>(
      "SELECT id FROM app.retention_policies WHERE data_class='OPERATIONAL_FILE' ORDER BY policy_version DESC LIMIT 1",
    );
    if (!policy.rows[0])
      throw new DomainCommandError("OBJECT_POLICY_NOT_FOUND");
    const objectId = randomUUID();
    await c.query(
      "INSERT INTO app.stored_objects(id,organization_id,provenance_source,correlation_id,client_operation_id,provider_key,bucket,object_key,declared_mime,reserved_bytes,status,uploader_membership_id,intended_use,visibility,expires_at,replacement_of_id,retention_policy_id) VALUES($1,$2,'USER_ENTRY',$3,$4,'SUPABASE','jabotios-private',$5,$6,$7,'PENDING',$8,$9,'MANAGEMENT',transaction_timestamp()+interval '15 minutes',$10,$11)",
      [
        objectId,
        input.organizationId,
        input.correlationId,
        input.clientOperationId,
        `${input.organizationId}/${objectId}`,
        input.declaredMime,
        input.reservedBytes,
        membership.rows[0].id,
        input.purpose === "REFERENCE"
          ? "TEXTILE_REFERENCE"
          : "OPERATIONAL_EVIDENCE",
        input.replacementOfId ?? null,
        policy.rows[0].id,
      ],
    );
    await attachReservedObjectInTransaction(c, { ...input, objectId });
    return {
      objectId,
      quoteId: input.quoteId,
      after: {
        status: "PENDING",
        quoteId: input.quoteId,
        reservedBytes: input.reservedBytes,
        replacementOfId: input.replacementOfId ?? null,
      },
    };
  });
}
export async function rejectUpload(
  pool: Pool,
  input: QuoteIdentity & {
    objectId: string;
    expectedVersion: string;
    reason: string;
  },
): Promise<Result> {
  if (!input.reason.trim() || input.reason.length > 1000)
    throw new DomainCommandError("REJECTION_REASON_REQUIRED");
  return command(
    pool,
    input,
    "RejectUpload",
    {
      objectId: input.objectId,
      expectedVersion: input.expectedVersion,
      reason: input.reason,
    },
    async (c) => {
      const a = await c.query<{ quote_id: string }>(
        "SELECT quote_id FROM app.quote_attachments WHERE stored_object_id=$1",
        [input.objectId],
      );
      if (!a.rows[0]) throw new DomainCommandError("OBJECT_NOT_FOUND");
      await lockQuote(c, a.rows[0].quote_id);
      await c.query("SELECT app_private.lock_stored_object($1)", [
        input.objectId,
      ]);
      const r = await c.query(
        "UPDATE app.stored_objects SET status='REJECTED',version=version+1 WHERE id=$1 AND version=$2 AND status='PENDING' RETURNING id",
        [input.objectId, input.expectedVersion],
      );
      if (!r.rowCount) throw new DomainCommandError("STALE_VERSION");
      return {
        objectId: input.objectId,
        quoteId: a.rows[0].quote_id,
        after: { status: "REJECTED" },
        reason: input.reason,
      };
    },
  );
}
export async function finalizeUpload(
  pool: Pool,
  input: QuoteIdentity & { objectId: string; expectedVersion: string },
  storage: StorageProvider,
): Promise<Result> {
  const hash = hashCommandRequest({
    objectId: input.objectId,
    expectedVersion: input.expectedVersion,
  });
  const prior = await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "FinalizeUpload",
    },
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      const role = await c.query<{ role: string }>(
        "SELECT app_private.active_role() AS role",
      );
      if (!["OWNER", "MANAGER"].includes(role.rows[0]?.role ?? ""))
        throw new DomainCommandError("FORBIDDEN");
      const r = await c.query<{ request_hash: Buffer; result_ids: string[] }>(
        "SELECT request_hash,result_ids FROM app_private.lookup_command_result($1)",
        [input.clientOperationId],
      );
      const row = r.rows[0];
      if (!row) return undefined;
      if (!row.request_hash.equals(hash))
        throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
      const [objectId, quoteId] = row.result_ids;
      if (!objectId || !quoteId)
        throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
      return { objectId, quoteId, replayed: true };
    },
  );
  if (prior) return prior;
  const object = await objectMetadata(pool, input);
  if (object.status !== "PENDING" || object.version !== input.expectedVersion)
    throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
  // Provider read and bounded decoding never run while database locks are held.
  const bytes = await storage.inspectBytes(object);
  const inspected = await inspectStoredBytes(bytes, object.declared_mime);
  return command(
    pool,
    input,
    "FinalizeUpload",
    { objectId: input.objectId, expectedVersion: input.expectedVersion },
    async (c) => {
      await lockQuote(c, object.quote_id);
      await c.query("SELECT app_private.lock_stored_object($1)", [
        input.objectId,
      ]);
      const quota = await c.query<{ quota: string; used: string }>(
        "SELECT o.object_quota_bytes AS quota,coalesce((SELECT sum(reserved_bytes) FROM app.stored_objects WHERE status IN ('PENDING','READY')),0)::text AS used FROM app.organizations o WHERE id=$1",
        [input.organizationId],
      );
      if (
        !quota.rows[0] ||
        BigInt(quota.rows[0].used) > BigInt(quota.rows[0].quota)
      )
        throw new DomainCommandError("OBJECT_QUOTA_EXCEEDED");
      const r = await c.query(
        "UPDATE app.stored_objects SET status='READY',actual_bytes=$3,detected_mime=$4,checksum_sha256=$5,ready_at=transaction_timestamp(),version=version+1 WHERE id=$1 AND version=$2 AND status='PENDING' AND expires_at>statement_timestamp() RETURNING id",
        [
          input.objectId,
          input.expectedVersion,
          String(inspected.actualBytes),
          inspected.detectedMime,
          inspected.checksumSha256,
        ],
      );
      if (!r.rowCount)
        throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
      return {
        objectId: input.objectId,
        quoteId: object.quote_id,
        after: {
          status: "READY",
          actualBytes: String(inspected.actualBytes),
          checksumSha256: inspected.checksumSha256.toString("hex"),
        },
      };
    },
  );
}
export async function authorizedDownload(
  pool: Pool,
  input: { organizationId: string; verifiedUserId: string; objectId: string },
  storage: StorageProvider,
): Promise<string> {
  const object = await objectMetadata(pool, input);
  if (object.status !== "READY")
    throw new DomainCommandError("OBJECT_NOT_READY");
  return storage.signDownload(object);
}
