import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import {
  withTransactionContext,
  setTransactionContext,
} from "../db/transaction-context";
import { finalizeOutboxOnClient, type OutboxClaim } from "../platform/outbox";
import { generateQuotePdf } from "./quote-pdf";
import {
  configuredQuotePdfStore,
  type QuotePdfStore,
  type QuotePdfObject,
} from "./quote-pdf-store";
const columns =
  "o.id,o.organization_id,o.provider_key,o.bucket,o.object_key,o.reserved_bytes,o.declared_mime,o.intended_use,o.visibility,o.status,o.expires_at,o.version,o.checksum_sha256";
function context(
  claim: OutboxClaim,
  commandName: "ReadQuotePdf" | "ReserveQuotePdf" | "FinalizeQuotePdf",
  deadlineAt: number,
) {
  return {
    mode: "SYSTEM" as const,
    systemOperation: "PDF" as const,
    organizationId: claim.organizationId,
    claimId: claim.id,
    claimToken: claim.token,
    claimGeneration: claim.generation,
    commandName,
    deadlineAt,
  };
}
async function audit(
  c: PoolClient,
  claim: OutboxClaim,
  id: string,
  source: string,
  after: Record<string, unknown>,
) {
  const policy = await c.query<{ id: string }>(
    "SELECT id FROM app.retention_policies WHERE data_class='AUDIT' ORDER BY policy_version DESC LIMIT 1",
  );
  if (!policy.rows[0]) throw new DomainCommandError("STALE_OUTBOX_CLAIM");
  await c.query(
    "SELECT app_private.append_audit($1,'stored_object',$2,$3,NULL,$4::jsonb,NULL,$5,$6,$7)",
    [
      randomUUID(),
      id,
      source,
      JSON.stringify(after),
      policy.rows[0].id,
      claim.id,
      claim.token,
    ],
  );
}
async function receipt(
  c: PoolClient,
  claim: OutboxClaim,
  objectId: string,
  quoteId: string,
  hash: Buffer,
) {
  await c.query(
    "SELECT app_private.record_command_result($1,$2,$3,'stored_object',$4::uuid[],$5)",
    [randomUUID(), claim.token, hash, [objectId, quoteId], claim.id],
  );
}
export async function processQuotePdf(
  pool: Pool,
  claim: OutboxClaim,
  deadlineAt: number,
  store?: QuotePdfStore,
): Promise<void> {
  const completed = () =>
    withTransactionContext(
      pool,
      {
        mode: "SYSTEM",
        organizationId: claim.organizationId,
        systemOperation: "OUTBOX_DELIVER",
        commandName: "FinalizeOutbox",
        claimId: claim.id,
        claimToken: claim.token,
        claimGeneration: claim.generation,
        deadlineAt,
      },
      async (c) => {
        const r = await c.query<{ request_hash: Buffer }>(
          "SELECT request_hash FROM app_private.lookup_command_result($1)",
          [claim.token],
        );
        return (
          r.rows[0]?.request_hash.equals(
            hashCommandRequest({
              id: claim.id,
              generation: claim.generation,
              kind: "DONE",
              errorCode: null,
            }),
          ) === true
        );
      },
    );
  if (await completed()) return;
  const quote = await withTransactionContext(
    pool,
    context(claim, "ReadQuotePdf", deadlineAt),
    async (c) => {
      const r = await c.query<{
        id: string;
        presented_snapshot: unknown;
        snapshot_sha256: Buffer;
      }>(
        "SELECT id,presented_snapshot,snapshot_sha256 FROM app.quotes WHERE id=app_private.pdf_quote_id()",
      );
      if (!r.rows[0]) throw new DomainCommandError("STALE_OUTBOX_CLAIM");
      return r.rows[0];
    },
  );
  if (Date.now() >= deadlineAt - 5000) throw Error("OUTBOX_BUDGET_EXHAUSTED");
  const generated = await generateQuotePdf(
    quote.presented_snapshot,
    quote.snapshot_sha256,
  );
  const object = await withTransactionContext(
    pool,
    context(claim, "ReserveQuotePdf", deadlineAt),
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      const existing = await c.query<QuotePdfObject>(
        `SELECT ${columns} FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE a.quote_id=$1 AND a.purpose='PDF' AND o.status IN ('PENDING','READY') ORDER BY o.created_at,o.id`,
        [quote.id],
      );
      for (const row of existing.rows) {
        await c.query("SELECT app_private.lock_stored_object($1)", [row.id]);
        if (row.status === "READY" || row.expires_at.getTime() > Date.now())
          return row;
        await c.query(
          "UPDATE app.stored_objects SET status='REJECTED',version=version+1 WHERE id=$1",
          [row.id],
        );
        await audit(c, claim, row.id, "files.expired_quote_pdf", {
          status: "REJECTED",
          reason: "RESERVATION_EXPIRED",
        });
      }
      const quota = await c.query<{ used_bytes: string; quota_bytes: string }>(
        "SELECT used_bytes::text,quota_bytes::text FROM app_private.pdf_quota()",
      );
      const limit = quota.rows[0];
      if (
        !limit ||
        BigInt(limit.used_bytes) + BigInt(generated.bytes.length) >
          BigInt(limit.quota_bytes)
      )
        throw new DomainCommandError("OBJECT_QUOTA_EXCEEDED");
      const policy = await c.query<{ id: string }>(
        "SELECT id FROM app.retention_policies WHERE data_class='ISSUED_DOCUMENT' ORDER BY policy_version DESC LIMIT 1",
      );
      if (!policy.rows[0])
        throw new DomainCommandError("OBJECT_POLICY_NOT_FOUND");
      const id = randomUUID();
      await c.query(
        "INSERT INTO app.stored_objects(id,organization_id,provenance_source,correlation_id,client_operation_id,provider_key,bucket,object_key,declared_mime,reserved_bytes,status,intended_use,visibility,expires_at,retention_policy_id)VALUES($1,$2,'SYSTEM',$3,$4,'SUPABASE','jabotios-private',$5,'application/pdf',$6,'PENDING','QUOTE_PDF','PRESENTED_QUOTE',transaction_timestamp()+interval '15 minutes',$7)",
        [
          id,
          claim.organizationId,
          claim.id,
          claim.token,
          `${claim.organizationId}/${id}`,
          String(generated.bytes.length),
          policy.rows[0].id,
        ],
      );
      await c.query(
        "INSERT INTO app.quote_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,quote_id,stored_object_id,purpose)VALUES($1,$2,'SYSTEM',$3,$4,$5,$6,'PDF')",
        [
          randomUUID(),
          claim.organizationId,
          claim.id,
          claim.token,
          quote.id,
          id,
        ],
      );
      await audit(c, claim, id, "files.reserve_quote_pdf", {
        status: "PENDING",
        quoteId: quote.id,
      });
      await receipt(
        c,
        claim,
        id,
        quote.id,
        hashCommandRequest({
          quoteId: quote.id,
          bytes: generated.bytes.length,
        }),
      );
      const row = await c.query<QuotePdfObject>(
        `SELECT ${columns} FROM app.stored_objects o WHERE id=$1`,
        [id],
      );
      if (!row.rows[0]) throw new DomainCommandError("STALE_OUTBOX_CLAIM");
      return row.rows[0];
    },
  );
  if (Date.now() >= deadlineAt - 5000) throw Error("OUTBOX_BUDGET_EXHAUSTED");
  await (store ?? configuredQuotePdfStore()).put(
    object,
    generated.bytes,
    generated.checksumSha256,
    AbortSignal.timeout(Math.max(1, deadlineAt - Date.now() - 5000)),
  );
  try {
    await withTransactionContext(
      pool,
      context(claim, "FinalizeQuotePdf", deadlineAt),
      async (c) => {
        await c.query("SELECT app_private.lock_organization()");
        await c.query("SELECT app_private.lock_stored_object($1)", [object.id]);
        const quota = await c.query<{
          used_bytes: string;
          quota_bytes: string;
        }>(
          "SELECT used_bytes::text,quota_bytes::text FROM app_private.pdf_quota()",
        );
        if (
          !quota.rows[0] ||
          BigInt(quota.rows[0].used_bytes) > BigInt(quota.rows[0].quota_bytes)
        )
          throw new DomainCommandError("OBJECT_QUOTA_EXCEEDED");
        const current = await c.query<QuotePdfObject>(
          `SELECT ${columns} FROM app.stored_objects o WHERE id=$1`,
          [object.id],
        );
        const row = current.rows[0];
        if (!row) throw new DomainCommandError("STALE_OUTBOX_CLAIM");
        if (row.status === "READY") {
          if (!row.checksum_sha256?.equals(generated.checksumSha256))
            throw new DomainCommandError("PDF_STORAGE_HASH_MISMATCH");
        } else {
          const result = await c.query(
            "UPDATE app.stored_objects SET status='READY',actual_bytes=$2,detected_mime='application/pdf',checksum_sha256=$3,ready_at=transaction_timestamp(),version=version+1 WHERE id=$1 AND version=$4 AND status='PENDING' AND expires_at>statement_timestamp()",
            [
              row.id,
              String(generated.bytes.length),
              generated.checksumSha256,
              row.version,
            ],
          );
          if (result.rowCount !== 1)
            throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
          await audit(c, claim, row.id, "files.finalize_quote_pdf", {
            status: "READY",
            quoteId: quote.id,
            checksumSha256: generated.checksumSha256.toString("hex"),
          });
          await receipt(
            c,
            claim,
            row.id,
            quote.id,
            hashCommandRequest({
              quoteId: quote.id,
              checksum: generated.checksumSha256.toString("hex"),
            }),
          );
        }
        await setTransactionContext(c, {
          mode: "SYSTEM",
          organizationId: claim.organizationId,
          systemOperation: "OUTBOX_DELIVER",
          commandName: "FinalizeOutbox",
          claimId: claim.id,
          claimToken: claim.token,
          claimGeneration: claim.generation,
          deadlineAt,
        });
        await finalizeOutboxOnClient(c, claim, { kind: "DONE" });
      },
    );
  } catch (error) {
    if (await completed()) return;
    throw error;
  }
}
