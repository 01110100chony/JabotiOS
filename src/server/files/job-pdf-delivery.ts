import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  withTransactionContext,
  setTransactionContext,
} from "../db/transaction-context";
import {
  finalizeOutboxOnClient,
  readClaimedOutbox,
  type OutboxClaim,
} from "../platform/outbox";
import { hashCommandRequest } from "../access/request-hash";
import { generateJobPdf, parseJobPdfSnapshot } from "./job-pdf";
import {
  configuredJobPdfStore,
  type JobPdfObject,
  type JobPdfStore,
} from "./quote-pdf-store";
const columns =
  "id,organization_id,provider_key,bucket,object_key,reserved_bytes,declared_mime,intended_use,visibility,status,expires_at,version,checksum_sha256";
export async function processJobPdf(
  pool: Pool,
  claim: OutboxClaim,
  deadlineAt: number,
  store?: JobPdfStore,
): Promise<void> {
  const context = (commandName: "ReadJobPdf" | "FinalizeJobPdf") => ({
    mode: "SYSTEM" as const,
    systemOperation: "PDF" as const,
    organizationId: claim.organizationId,
    claimId: claim.id,
    claimToken: claim.token,
    claimGeneration: claim.generation,
    commandName,
    deadlineAt,
  });
  const completed = () =>
    withTransactionContext(
      pool,
      {
        ...context("ReadJobPdf"),
        systemOperation: "OUTBOX_DELIVER",
        commandName: "FinalizeOutbox",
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
  const message = await readClaimedOutbox(pool, claim, deadlineAt),
    payload = message.payload;
  if (
    message.message_type !== "JOB_PDF" ||
    message.payload_version !== 1 ||
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  )
    throw Error("INVALID_JOB_PDF_PAYLOAD");
  const p = payload as Record<string, unknown>;
  if (
    typeof p.jobId !== "string" ||
    typeof p.objectId !== "string" ||
    typeof p.snapshotSha256 !== "string" ||
    !/^[0-9a-f]{64}$/u.test(p.snapshotSha256)
  )
    throw Error("INVALID_JOB_PDF_PAYLOAD");
  const snapshot = parseJobPdfSnapshot(p.snapshot);
  if (snapshot.jobId !== p.jobId) throw Error("INVALID_JOB_PDF_PAYLOAD");
  const generated = await generateJobPdf(
    p.snapshot,
    Buffer.from(p.snapshotSha256, "hex"),
  );
  const object = await withTransactionContext(
    pool,
    context("ReadJobPdf"),
    async (c) => {
      const r = await c.query<JobPdfObject>(
        `SELECT ${columns} FROM app.stored_objects WHERE id=app_private.job_pdf_object_id()`,
      );
      if (!r.rows[0]) throw Error("STALE_OUTBOX_CLAIM");
      return r.rows[0];
    },
  );
  if (object.status === "PENDING" && object.expires_at.getTime() <= Date.now())
    throw Error("PDF_RESERVATION_EXPIRED");
  if (Date.now() >= deadlineAt - 5000) throw Error("OUTBOX_BUDGET_EXHAUSTED");
  await (store ?? configuredJobPdfStore()).put(
    object,
    generated.bytes,
    generated.checksumSha256,
    AbortSignal.timeout(Math.max(1, deadlineAt - Date.now() - 5000)),
  );
  try {
    await withTransactionContext(pool, context("FinalizeJobPdf"), async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      await c.query("SELECT app_private.lock_job_pdf_parent()");
      await c.query("SELECT app_private.lock_stored_object($1)", [object.id]);
      const quota = await c.query<{ used_bytes: string; quota_bytes: string }>(
        "SELECT used_bytes::text,quota_bytes::text FROM app_private.job_pdf_quota()",
      );
      if (
        !quota.rows[0] ||
        BigInt(quota.rows[0].used_bytes) > BigInt(quota.rows[0].quota_bytes)
      )
        throw Error("OBJECT_QUOTA_EXCEEDED");
      const r = await c.query<JobPdfObject>(
          `SELECT ${columns} FROM app.stored_objects WHERE id=$1`,
          [object.id],
        ),
        current = r.rows[0];
      if (!current || current.reserved_bytes !== String(generated.bytes.length))
        throw Error("INVALID_OBJECT_RESERVATION");
      if (current.status === "READY") {
        if (!current.checksum_sha256?.equals(generated.checksumSha256))
          throw Error("PDF_STORAGE_HASH_MISMATCH");
      } else {
        const q = await c.query(
          "UPDATE app.stored_objects SET status='READY',actual_bytes=$2,detected_mime='application/pdf',checksum_sha256=$3,ready_at=transaction_timestamp(),version=version+1 WHERE id=$1 AND status='PENDING' AND expires_at>statement_timestamp()",
          [object.id, String(generated.bytes.length), generated.checksumSha256],
        );
        if (q.rowCount !== 1) throw Error("INVALID_OBJECT_RESERVATION");
        const policy = await c.query<{ id: string }>(
          "SELECT id FROM app.retention_policies WHERE data_class='AUDIT' ORDER BY policy_version DESC LIMIT 1",
        );
        if (!policy.rows[0]) throw Error("STALE_OUTBOX_CLAIM");
        await c.query(
          "SELECT app_private.append_audit($1,'stored_object',$2,'files.finalize_job_pdf',NULL,$3::jsonb,NULL,$4,$5,$6)",
          [
            randomUUID(),
            object.id,
            JSON.stringify({
              status: "READY",
              jobId: p.jobId,
              snapshotSha256: p.snapshotSha256,
              checksumSha256: generated.checksumSha256.toString("hex"),
            }),
            policy.rows[0].id,
            claim.id,
            claim.token,
          ],
        );
        await c.query(
          "SELECT app_private.record_command_result($1,$2,$3,'stored_object',$4::uuid[],$5)",
          [
            randomUUID(),
            claim.token,
            generated.checksumSha256,
            [object.id, p.jobId],
            claim.id,
          ],
        );
      }
      await setTransactionContext(c, {
        ...context("FinalizeJobPdf"),
        systemOperation: "OUTBOX_DELIVER",
        commandName: "FinalizeOutbox",
      });
      await finalizeOutboxOnClient(c, claim, { kind: "DONE" });
    });
  } catch (error) {
    if (await completed()) return;
    throw error;
  }
}
