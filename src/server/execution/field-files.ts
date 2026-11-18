import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { withTransactionContext } from "../db/transaction-context";
import { inspectStoredBytes, type FileMime } from "../files/file-inspection";
import type {
  StorageLocation,
  StorageProvider,
} from "../files/storage-provider";
import {
  fieldCommand,
  lockJob,
  checkVersion,
  currentMembership,
  assertOpenJob,
  fieldText,
  type FieldIdentity,
  type FieldResult,
} from "./field-commands";

export type FieldObject = StorageLocation & {
  id: string;
  version: string;
  job_id: string;
  visit_id: string | null;
  purpose: "EVIDENCE" | "REFERENCE" | "PDF";
  status: "PENDING" | "READY" | "REJECTED" | "DELETED";
  declared_mime: FileMime;
  checksum_sha256: Buffer | null;
  expires_at: Date;
  visibility: string;
  intended_use: string;
};
export async function fieldObjectMetadata(
  pool: Pool,
  input: { organizationId: string; verifiedUserId: string; objectId: string },
): Promise<FieldObject> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "ObjectMetadata",
    },
    async (c) => {
      const r = await c.query<FieldObject>(
        `SELECT o.id,o.version,o.provider_key,o.bucket,o.object_key,o.reserved_bytes,o.status,o.declared_mime,o.checksum_sha256,o.expires_at,o.visibility,o.intended_use,a.job_id,a.visit_id,a.purpose FROM app.stored_objects o JOIN (SELECT job_id,NULL::uuid AS visit_id,stored_object_id,organization_id,purpose FROM app.job_attachments UNION ALL SELECT v.job_id,v.id AS visit_id,a.stored_object_id,a.organization_id,a.purpose FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE o.id=$1`,
        [input.objectId],
      );
      if (!r.rows[0]) throw new DomainCommandError("OBJECT_NOT_FOUND");
      return r.rows[0];
    },
  );
}
async function lockTarget(
  c: PoolClient,
  jobId: string,
  visitId: string | null,
) {
  const job = await lockJob(c, jobId);
  const scope = await c.query<{ allowed: boolean }>(
    "SELECT app_private.field_child_scope($1,$2) AS allowed",
    [jobId, visitId],
  );
  if (!scope.rows[0]?.allowed) throw new DomainCommandError("FORBIDDEN");
  if (visitId) {
    const v = await c.query(
      "SELECT id FROM app.visits WHERE id=$1 AND job_id=$2",
      [visitId, jobId],
    );
    if (!v.rowCount) throw new DomainCommandError("VISIT_NOT_FOUND");
  }
  return job;
}
export type FieldReserveInput = FieldIdentity & {
  jobId: string;
  visitId?: string;
  expectedVersion: string;
  declaredMime: FileMime;
  reservedBytes: string;
  purpose: "EVIDENCE" | "REFERENCE";
  replacementOfId?: string;
};
export async function reserveFieldUpload(
  pool: Pool,
  input: FieldReserveInput,
): Promise<FieldResult> {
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
  return fieldCommand(
    pool,
    input,
    input.replacementOfId ? "ReplaceObject" : "ReserveUpload",
    {
      jobId: input.jobId,
      visitId: input.visitId ?? null,
      expectedVersion: input.expectedVersion,
      declaredMime: input.declaredMime,
      reservedBytes: input.reservedBytes,
      purpose: input.purpose,
      replacementOfId: input.replacementOfId ?? null,
    },
    async (c) => {
      const j = await lockTarget(c, input.jobId, input.visitId ?? null);
      assertOpenJob(j);
      checkVersion(j.version, input.expectedVersion);
      if (input.replacementOfId) {
        const old = await c.query<{
          purpose: string;
          job_id: string;
          visit_id: string | null;
        }>(
          `SELECT a.purpose,a.job_id,a.visit_id FROM app.stored_objects o JOIN (SELECT job_id,NULL::uuid AS visit_id,stored_object_id FROM app.job_attachments UNION ALL SELECT v.job_id,v.id,a.stored_object_id FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a ON a.stored_object_id=o.id WHERE o.id=$1 AND o.status IN ('READY','REJECTED')`,
          [input.replacementOfId],
        );
        if (
          old.rows[0]?.job_id !== j.id ||
          old.rows[0].visit_id !== (input.visitId ?? null) ||
          old.rows[0].purpose !== input.purpose
        )
          throw new DomainCommandError("INVALID_REPLACEMENT");
        await c.query("SELECT app_private.lock_stored_object($1)", [
          input.replacementOfId,
        ]);
      }
      const objectId = await reserveFieldObject(c, input, {
        jobId: j.id,
        visitId: input.visitId ?? null,
        mime: input.declaredMime,
        bytes: input.reservedBytes,
        purpose: input.purpose,
        replacementOfId: input.replacementOfId ?? null,
      });
      return {
        entityId: objectId,
        jobId: j.id,
        kind: "stored_object",
        after: {
          status: "PENDING",
          jobId: j.id,
          visitId: input.visitId ?? null,
          purpose: input.purpose,
          replacementOfId: input.replacementOfId ?? null,
        },
      };
    },
    true,
  );
}
export async function reserveFieldObject(
  c: PoolClient,
  input: FieldIdentity,
  value: {
    jobId: string;
    visitId: string | null;
    mime: FileMime;
    bytes: string;
    purpose: "EVIDENCE" | "REFERENCE" | "PDF";
    replacementOfId: string | null;
  },
): Promise<string> {
  const q = await c.query<{
      used_bytes: string;
      quota_bytes: string;
      attachment_count: string;
    }>("SELECT * FROM app_private.field_file_usage($1)", [value.jobId]),
    quota = q.rows[0];
  if (
    !quota ||
    BigInt(quota.used_bytes) + BigInt(value.bytes) > BigInt(quota.quota_bytes)
  )
    throw new DomainCommandError("OBJECT_QUOTA_EXCEEDED");
  if (BigInt(quota.attachment_count) >= 50n)
    throw new DomainCommandError("JOB_ATTACHMENT_LIMIT");
  const member = await currentMembership(c),
    policy = await c.query<{ id: string }>(
      "SELECT app_private.field_retention_policy($1) AS id",
      [value.purpose === "PDF" ? "ISSUED_DOCUMENT" : "OPERATIONAL_FILE"],
    );
  if (!policy.rows[0]?.id)
    throw new DomainCommandError("OBJECT_POLICY_NOT_FOUND");
  const id = randomUUID();
  await c.query("SELECT set_config('app.field_object_operation',$1,true)", [
    input.clientOperationId,
  ]);
  await c.query(
    "INSERT INTO app.stored_objects(id,organization_id,provenance_source,correlation_id,client_operation_id,provider_key,bucket,object_key,declared_mime,reserved_bytes,status,uploader_membership_id,intended_use,visibility,expires_at,replacement_of_id,retention_policy_id) VALUES($1,$2,'USER_ENTRY',$3,$4,'SUPABASE','jabotios-private',$5,$6,$7,'PENDING',$8,$9,'ASSIGNED_OPERATIONAL',transaction_timestamp()+interval '15 minutes',$10,$11)",
    [
      id,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      `${input.organizationId}/${id}`,
      value.mime,
      value.bytes,
      member,
      value.purpose === "PDF" ? "JOB_PDF" : "OPERATIONAL_EVIDENCE",
      value.replacementOfId,
      policy.rows[0].id,
    ],
  );
  // Exact explicit relation, created with the reservation before provider bytes exist.
  if (value.visitId)
    await c.query(
      "INSERT INTO app.visit_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,visit_id,stored_object_id,purpose) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7)",
      [
        randomUUID(),
        input.organizationId,
        input.correlationId,
        input.clientOperationId,
        value.visitId,
        id,
        value.purpose,
      ],
    );
  else
    await c.query(
      "INSERT INTO app.job_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,job_id,stored_object_id,purpose) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7)",
      [
        randomUUID(),
        input.organizationId,
        input.correlationId,
        input.clientOperationId,
        value.jobId,
        id,
        value.purpose,
      ],
    );
  return id;
}
export async function attachReservedFieldObject(
  pool: Pool,
  input: FieldIdentity & {
    objectId: string;
    jobId: string;
    visitId?: string;
    purpose: "EVIDENCE" | "REFERENCE";
  },
): Promise<FieldResult> {
  return fieldCommand(
    pool,
    input,
    "AttachReservedObject",
    {
      objectId: input.objectId,
      jobId: input.jobId,
      visitId: input.visitId ?? null,
      purpose: input.purpose,
    },
    async (c) => {
      await lockTarget(c, input.jobId, input.visitId ?? null);
      await c.query("SELECT app_private.lock_stored_object($1)", [
        input.objectId,
      ]);
      const r = await c.query<{
        job_id: string;
        visit_id: string | null;
        purpose: string;
      }>(
        "SELECT job_id,NULL::uuid AS visit_id,purpose FROM app.job_attachments WHERE stored_object_id=$1 UNION ALL SELECT v.job_id,v.id,a.purpose FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id WHERE a.stored_object_id=$1",
        [input.objectId],
      );
      if (
        r.rows[0]?.job_id !== input.jobId ||
        r.rows[0].visit_id !== (input.visitId ?? null) ||
        r.rows[0].purpose !== input.purpose
      )
        throw new DomainCommandError("OBJECT_ALREADY_ATTACHED");
      return {
        entityId: input.objectId,
        jobId: input.jobId,
        kind: "stored_object",
        after: { linked: true },
      };
    },
    true,
  );
}
export async function finalizeFieldUpload(
  pool: Pool,
  input: FieldIdentity & { objectId: string; expectedVersion: string },
  storage: StorageProvider,
): Promise<FieldResult> {
  const object = await fieldObjectMetadata(pool, input);
  if (object.intended_use === "JOB_PDF")
    throw new DomainCommandError("GENERATED_PDF_REQUIRES_CLAIM");
  if (object.status !== "PENDING") {
    // Receipt check occurs inside the serialized command; successful retry does not read bytes again.
    return fieldCommand(
      pool,
      input,
      "FinalizeUpload",
      { objectId: input.objectId, expectedVersion: input.expectedVersion },
      async () => {
        throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
      },
      true,
    );
  }
  checkVersion(object.version, input.expectedVersion);
  const bytes = await storage.inspectBytes(object),
    inspected = await inspectStoredBytes(bytes, object.declared_mime);
  return fieldCommand(
    pool,
    input,
    "FinalizeUpload",
    { objectId: input.objectId, expectedVersion: input.expectedVersion },
    async (c) => {
      await lockTarget(c, object.job_id, object.visit_id);
      await c.query("SELECT app_private.lock_stored_object($1)", [object.id]);
      const quota = await c.query<{ used_bytes: string; quota_bytes: string }>(
        "SELECT used_bytes::text,quota_bytes::text FROM app_private.field_file_usage($1)",
        [object.job_id],
      );
      if (
        !quota.rows[0] ||
        BigInt(quota.rows[0].used_bytes) > BigInt(quota.rows[0].quota_bytes)
      )
        throw new DomainCommandError("OBJECT_QUOTA_EXCEEDED");
      const r = await c.query(
        "UPDATE app.stored_objects SET status='READY',actual_bytes=$3,detected_mime=$4,checksum_sha256=$5,ready_at=transaction_timestamp(),version=version+1 WHERE id=$1 AND version=$2 AND status='PENDING' AND expires_at>statement_timestamp() RETURNING id",
        [
          object.id,
          input.expectedVersion,
          String(inspected.actualBytes),
          inspected.detectedMime,
          inspected.checksumSha256,
        ],
      );
      if (!r.rowCount)
        throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
      return {
        entityId: object.id,
        jobId: object.job_id,
        kind: "stored_object",
        after: {
          status: "READY",
          checksum: inspected.checksumSha256.toString("hex"),
        },
      };
    },
    true,
  );
}
export async function rejectFieldUpload(
  pool: Pool,
  input: FieldIdentity & {
    objectId: string;
    expectedVersion: string;
    reason: string;
  },
): Promise<FieldResult> {
  const reason = fieldText(input.reason, 1000),
    object = await fieldObjectMetadata(pool, input);
  return fieldCommand(
    pool,
    input,
    "RejectUpload",
    {
      objectId: input.objectId,
      expectedVersion: input.expectedVersion,
      reason,
    },
    async (c) => {
      await lockTarget(c, object.job_id, object.visit_id);
      await c.query("SELECT app_private.lock_stored_object($1)", [object.id]);
      const r = await c.query(
        "UPDATE app.stored_objects SET status='REJECTED',version=version+1 WHERE id=$1 AND version=$2 AND status='PENDING' RETURNING id",
        [object.id, input.expectedVersion],
      );
      if (!r.rowCount)
        throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
      return {
        entityId: object.id,
        jobId: object.job_id,
        kind: "stored_object",
        after: { status: "REJECTED" },
        reason,
      };
    },
    true,
  );
}
export async function authorizedFieldDownload(
  pool: Pool,
  input: { organizationId: string; verifiedUserId: string; objectId: string },
  storage: StorageProvider,
): Promise<string> {
  const o = await fieldObjectMetadata(pool, input);
  if (o.status !== "READY") throw new DomainCommandError("OBJECT_NOT_READY");
  return storage.signDownload(o);
}
