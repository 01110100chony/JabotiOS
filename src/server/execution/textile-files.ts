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
import { checkVersion, currentMembership, fieldText } from "./field-commands";
import {
  textileCommand,
  lockOrder,
  openOrder,
  type TextileIdentity,
} from "./textile-commands";
export type TextileObject = StorageLocation & {
  id: string;
  version: string;
  order_id: string;
  operation_id: string | null;
  purpose: "EVIDENCE" | "REFERENCE";
  status: "PENDING" | "READY" | "REJECTED" | "DELETED";
  declared_mime: FileMime;
  checksum_sha256: Buffer | null;
  expires_at: Date;
  intended_use: string;
  visibility: string;
};
const links =
  "SELECT order_id,NULL::uuid AS operation_id,stored_object_id,organization_id,purpose FROM app.production_order_attachments UNION ALL SELECT p.order_id,p.id,a.stored_object_id,a.organization_id,a.purpose FROM app.production_operation_attachments a JOIN app.production_operations p ON p.organization_id=a.organization_id AND p.id=a.operation_id";
export async function textileObjectMetadata(
  pool: Pool,
  input: { organizationId: string; verifiedUserId: string; objectId: string },
): Promise<TextileObject> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "ObjectMetadata",
    },
    async (c) => {
      const r = (
        await c.query<TextileObject>(
          `SELECT o.id,o.version,o.provider_key,o.bucket,o.object_key,o.reserved_bytes,o.status,o.declared_mime,o.checksum_sha256,o.expires_at,o.intended_use,o.visibility,a.order_id,a.operation_id,a.purpose FROM app.stored_objects o JOIN(${links}) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE o.id=$1`,
          [input.objectId],
        )
      ).rows[0];
      if (!r) throw new DomainCommandError("OBJECT_NOT_FOUND");
      return r;
    },
  );
}
async function target(
  c: PoolClient,
  orderId: string,
  operationId: string | null,
) {
  const o = await lockOrder(c, orderId);
  if (operationId) {
    if (
      !(
        await c.query(
          "SELECT id FROM app.production_operations WHERE order_id=$1 AND id=$2",
          [orderId, operationId],
        )
      ).rowCount
    )
      throw new DomainCommandError("OPERATION_NOT_FOUND");
  }
  return o;
}
export type TextileReserveInput = TextileIdentity & {
  orderId: string;
  operationId?: string;
  expectedVersion: string;
  declaredMime: FileMime;
  reservedBytes: string;
  purpose: "EVIDENCE" | "REFERENCE";
  replacementOfId?: string;
};
export async function reserveTextileUpload(
  pool: Pool,
  input: TextileReserveInput,
) {
  if (
    !/^[1-9][0-9]*$/u.test(input.reservedBytes) ||
    !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(
      input.declaredMime,
    ) ||
    BigInt(input.reservedBytes) >
      (input.declaredMime === "application/pdf" ? 15728640n : 12582912n) ||
    !["EVIDENCE", "REFERENCE"].includes(input.purpose)
  )
    throw new DomainCommandError("INVALID_UPLOAD_RESERVATION");
  return textileCommand(
    pool,
    input,
    input.replacementOfId ? "ReplaceObject" : "ReserveUpload",
    {
      orderId: input.orderId,
      operationId: input.operationId ?? null,
      expectedVersion: input.expectedVersion,
      declaredMime: input.declaredMime,
      reservedBytes: input.reservedBytes,
      purpose: input.purpose,
      replacementOfId: input.replacementOfId ?? null,
    },
    async (c) => {
      const o = await target(c, input.orderId, input.operationId ?? null);
      openOrder(o);
      checkVersion(o.version, input.expectedVersion);
      if (!input.operationId) {
        const r = await c.query<{ role: string }>(
          "SELECT app_private.active_role() AS role",
        );
        if (r.rows[0]?.role === "WORKER")
          throw new DomainCommandError("FORBIDDEN");
      }
      if (input.replacementOfId) {
        const old = (
          await c.query<{
            order_id: string;
            operation_id: string | null;
            purpose: string;
          }>(
            `SELECT a.order_id,a.operation_id,a.purpose FROM app.stored_objects o JOIN(${links}) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE o.id=$1 AND o.status IN ('READY','REJECTED')`,
            [input.replacementOfId],
          )
        ).rows[0];
        if (
          old?.order_id !== o.id ||
          old.operation_id !== (input.operationId ?? null) ||
          old.purpose !== input.purpose
        )
          throw new DomainCommandError("INVALID_REPLACEMENT");
        await c.query("SELECT app_private.lock_stored_object($1)", [
          input.replacementOfId,
        ]);
      }
      const quota = (
        await c.query<{
          used_bytes: string;
          quota_bytes: string;
          attachment_count: string;
        }>("SELECT * FROM app_private.textile_file_usage($1)", [o.id])
      ).rows[0];
      if (
        !quota ||
        BigInt(quota.used_bytes) + BigInt(input.reservedBytes) >
          BigInt(quota.quota_bytes)
      )
        throw new DomainCommandError("OBJECT_QUOTA_EXCEEDED");
      if (BigInt(quota.attachment_count) >= 50n)
        throw new DomainCommandError("ORDER_ATTACHMENT_LIMIT");
      const member = await currentMembership(c),
        policy = (
          await c.query<{ id: string }>(
            "SELECT app_private.field_retention_policy('OPERATIONAL_FILE') AS id",
          )
        ).rows[0]?.id;
      if (!policy) throw new DomainCommandError("OBJECT_POLICY_NOT_FOUND");
      const id = randomUUID();
      await c.query(
        "SELECT set_config('app.textile_object_operation',$1,true)",
        [input.clientOperationId],
      );
      await c.query(
        "INSERT INTO app.stored_objects(id,organization_id,provenance_source,correlation_id,client_operation_id,provider_key,bucket,object_key,declared_mime,reserved_bytes,status,uploader_membership_id,intended_use,visibility,expires_at,replacement_of_id,retention_policy_id) VALUES($1,$2,'USER_ENTRY',$3,$4,'SUPABASE','jabotios-private',$5,$6,$7,'PENDING',$8,$9,'ASSIGNED_OPERATIONAL',transaction_timestamp()+interval '15 minutes',$10,$11)",
        [
          id,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          `${input.organizationId}/${id}`,
          input.declaredMime,
          input.reservedBytes,
          member,
          input.purpose === "REFERENCE"
            ? "TEXTILE_REFERENCE"
            : "OPERATIONAL_EVIDENCE",
          input.replacementOfId ?? null,
          policy,
        ],
      );
      if (input.operationId)
        await c.query(
          "INSERT INTO app.production_operation_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,operation_id,stored_object_id,purpose) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7)",
          [
            randomUUID(),
            input.organizationId,
            input.correlationId,
            input.clientOperationId,
            input.operationId,
            id,
            input.purpose,
          ],
        );
      else
        await c.query(
          "INSERT INTO app.production_order_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,order_id,stored_object_id,purpose) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7)",
          [
            randomUUID(),
            input.organizationId,
            input.correlationId,
            input.clientOperationId,
            o.id,
            id,
            input.purpose,
          ],
        );
      return {
        entityId: id,
        orderId: o.id,
        kind: "stored_object",
        after: {
          status: "PENDING",
          purpose: input.purpose,
          operationId: input.operationId ?? null,
          replacementOfId: input.replacementOfId ?? null,
        },
      };
    },
    true,
  );
}
export async function attachReservedTextileObject(
  pool: Pool,
  input: TextileIdentity & {
    objectId: string;
    orderId: string;
    operationId?: string;
    purpose: "EVIDENCE" | "REFERENCE";
  },
) {
  return textileCommand(
    pool,
    input,
    "AttachReservedObject",
    {
      objectId: input.objectId,
      orderId: input.orderId,
      operationId: input.operationId ?? null,
      purpose: input.purpose,
    },
    async (c) => {
      await target(c, input.orderId, input.operationId ?? null);
      await c.query("SELECT app_private.lock_stored_object($1)", [
        input.objectId,
      ]);
      const a = (
        await c.query<{
          order_id: string;
          operation_id: string | null;
          purpose: string;
        }>(
          `SELECT order_id,operation_id,purpose FROM(${links}) a WHERE stored_object_id=$1`,
          [input.objectId],
        )
      ).rows[0];
      if (
        a?.order_id !== input.orderId ||
        a.operation_id !== (input.operationId ?? null) ||
        a.purpose !== input.purpose
      )
        throw new DomainCommandError("OBJECT_ALREADY_ATTACHED");
      return {
        entityId: input.objectId,
        orderId: input.orderId,
        kind: "stored_object",
        after: { linked: true },
      };
    },
    true,
  );
}
export async function finalizeTextileUpload(
  pool: Pool,
  input: TextileIdentity & { objectId: string; expectedVersion: string },
  storage: StorageProvider,
) {
  const object = await textileObjectMetadata(pool, input);
  if (object.status !== "PENDING")
    return textileCommand(
      pool,
      input,
      "FinalizeUpload",
      { objectId: input.objectId, expectedVersion: input.expectedVersion },
      async () => {
        throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
      },
      true,
    );
  checkVersion(object.version, input.expectedVersion);
  const inspected = await inspectStoredBytes(
    await storage.inspectBytes(object),
    object.declared_mime,
  );
  return textileCommand(
    pool,
    input,
    "FinalizeUpload",
    { objectId: input.objectId, expectedVersion: input.expectedVersion },
    async (c) => {
      await target(c, object.order_id, object.operation_id);
      await c.query("SELECT app_private.lock_stored_object($1)", [object.id]);
      const q = (
        await c.query<{ used_bytes: string; quota_bytes: string }>(
          "SELECT used_bytes::text,quota_bytes::text FROM app_private.textile_file_usage($1)",
          [object.order_id],
        )
      ).rows[0];
      if (!q || BigInt(q.used_bytes) > BigInt(q.quota_bytes))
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
        orderId: object.order_id,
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
export async function rejectTextileUpload(
  pool: Pool,
  input: TextileIdentity & {
    objectId: string;
    expectedVersion: string;
    reason: string;
  },
) {
  const reason = fieldText(input.reason, 1000),
    object = await textileObjectMetadata(pool, input);
  return textileCommand(
    pool,
    input,
    "RejectUpload",
    {
      objectId: input.objectId,
      expectedVersion: input.expectedVersion,
      reason,
    },
    async (c) => {
      await target(c, object.order_id, object.operation_id);
      await c.query("SELECT app_private.lock_stored_object($1)", [object.id]);
      if (
        !(
          await c.query(
            "UPDATE app.stored_objects SET status='REJECTED',version=version+1 WHERE id=$1 AND version=$2 AND status='PENDING' RETURNING id",
            [object.id, input.expectedVersion],
          )
        ).rowCount
      )
        throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
      return {
        entityId: object.id,
        orderId: object.order_id,
        kind: "stored_object",
        after: { status: "REJECTED" },
        reason,
      };
    },
    true,
  );
}
