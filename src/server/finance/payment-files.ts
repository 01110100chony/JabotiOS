import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import {
  financeCommand,
  financeId,
  financeText,
  type FinanceIdentity,
} from "./receivables";
import { financeQuery, type FinanceQuery } from "./receivable-queries";
import { inspectStoredBytes, type FileMime } from "../files/file-inspection";
import type {
  StorageLocation,
  StorageProvider,
} from "../files/storage-provider";
export type PaymentObject = StorageLocation & {
  id: string;
  payment_id: string;
  version: string;
  status: string;
  declared_mime: FileMime;
  expires_at: string;
  checksum_sha256: Buffer | null;
};
async function metadata(c: PoolClient, id: string): Promise<PaymentObject> {
  const o = (
    await c.query<PaymentObject>(
      "SELECT o.id,a.payment_id,o.version,o.provider_key,o.bucket,o.object_key,o.reserved_bytes,o.status,o.declared_mime,o.expires_at::text,o.checksum_sha256 FROM app.stored_objects o JOIN app.payment_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE o.id=$1 AND o.visibility='MANAGEMENT' AND o.intended_use='PAYMENT_RECEIPT'",
      [id],
    )
  ).rows[0];
  if (!o) throw new DomainCommandError("OBJECT_NOT_FOUND");
  return o;
}
export function paymentObjectMetadata(
  pool: Pool,
  input: FinanceQuery & { objectId: string },
) {
  financeId(input.objectId);
  return financeQuery(pool, input, "ObjectMetadata", (c) =>
    metadata(c, input.objectId),
  );
}
async function lockPayment(c: PoolClient, id: string) {
  await c.query(
    "SELECT app_private.lock_financial_rows('PAYMENT',$1::uuid[])",
    [[id]],
  );
}
async function quota(c: PoolClient, additional = "0") {
  const q = (
    await c.query<{ used_bytes: string; quota_bytes: string }>(
      "SELECT used_bytes::text,quota_bytes::text FROM app_private.payment_file_usage()",
    )
  ).rows[0];
  if (!q || BigInt(q.used_bytes) + BigInt(additional) > BigInt(q.quota_bytes))
    throw new DomainCommandError("OBJECT_QUOTA_EXCEEDED");
}
export async function reservePaymentUpload(
  pool: Pool,
  input: FinanceIdentity & {
    paymentId: string;
    declaredMime: FileMime;
    reservedBytes: string;
    replacementOfId?: string;
  },
) {
  const paymentId = financeId(input.paymentId),
    replacementOfId = input.replacementOfId
      ? financeId(input.replacementOfId)
      : null;
  if (
    typeof input.reservedBytes !== "string" ||
    !/^[1-9][0-9]*$/u.test(input.reservedBytes) ||
    !["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(
      input.declaredMime,
    ) ||
    BigInt(input.reservedBytes) >
      (input.declaredMime === "application/pdf" ? 15728640n : 12582912n)
  )
    throw new DomainCommandError("INVALID_UPLOAD_RESERVATION");
  return financeCommand(
    pool,
    input,
    replacementOfId ? "ReplaceObject" : "ReserveUpload",
    {
      paymentId,
      declaredMime: input.declaredMime,
      reservedBytes: input.reservedBytes,
      replacementOfId,
    },
    async (c) => {
      await lockPayment(c, paymentId);
      if (replacementOfId) {
        const old = await metadata(c, replacementOfId);
        if (old.payment_id !== paymentId || old.status !== "READY")
          throw new DomainCommandError("INVALID_REPLACEMENT");
        await c.query("SELECT app_private.lock_stored_object($1)", [
          replacementOfId,
        ]);
      }
      await quota(c, input.reservedBytes);
      const member = (
          await c.query<{ id: string }>(
            "SELECT id FROM app.memberships WHERE user_id=app_private.context_user() AND status='ACTIVE'",
          )
        ).rows[0]?.id,
        policy = (
          await c.query<{ id: string }>(
            "SELECT id FROM app.retention_policies WHERE data_class='FINANCIAL' ORDER BY policy_version DESC LIMIT 1",
          )
        ).rows[0]?.id;
      if (!member || !policy)
        throw new DomainCommandError("OBJECT_POLICY_NOT_FOUND");
      const id = randomUUID();
      await c.query(
        "SELECT set_config('app.payment_object_operation',$1,true)",
        [input.clientOperationId],
      );
      await c.query(
        "INSERT INTO app.stored_objects(id,organization_id,provenance_source,correlation_id,client_operation_id,provider_key,bucket,object_key,declared_mime,reserved_bytes,status,uploader_membership_id,intended_use,visibility,expires_at,replacement_of_id,retention_policy_id) VALUES($1,$2,'USER_ENTRY',$3,$4,'SUPABASE','jabotios-private',$5,$6,$7,'PENDING',$8,'PAYMENT_RECEIPT','MANAGEMENT',statement_timestamp()+interval '15 minutes',$9,$10)",
        [
          id,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          `${input.organizationId}/${id}`,
          input.declaredMime,
          input.reservedBytes,
          member,
          replacementOfId,
          policy,
        ],
      );
      await c.query(
        "INSERT INTO app.payment_attachments(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,stored_object_id,purpose,attached_at) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,'RECEIPT',statement_timestamp())",
        [
          randomUUID(),
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          paymentId,
          id,
        ],
      );
      return {
        entityId: id,
        kind: "STORED_OBJECT",
        event: "PAYMENT_RECEIPT_RESERVED",
        after: {
          paymentId,
          status: "PENDING",
          visibility: "MANAGEMENT",
          replacementOfId,
        },
      };
    },
  );
}
export async function attachReservedPaymentObject(
  pool: Pool,
  input: FinanceIdentity & { paymentId: string; objectId: string },
) {
  const paymentId = financeId(input.paymentId),
    objectId = financeId(input.objectId);
  return financeCommand(
    pool,
    input,
    "AttachReservedObject",
    { paymentId, objectId },
    async (c) => {
      await lockPayment(c, paymentId);
      await c.query("SELECT app_private.lock_stored_object($1)", [objectId]);
      const o = await metadata(c, objectId);
      if (o.payment_id !== paymentId)
        throw new DomainCommandError("OBJECT_ALREADY_ATTACHED");
      return {
        entityId: objectId,
        kind: "STORED_OBJECT",
        event: "PAYMENT_RECEIPT_LINK_VERIFIED",
        after: { paymentId },
      };
    },
  );
}
export async function finalizePaymentUpload(
  pool: Pool,
  input: FinanceIdentity & { objectId: string; expectedVersion: string },
  storage: StorageProvider,
) {
  const object = await paymentObjectMetadata(pool, input),
    payload = {
      objectId: input.objectId,
      expectedVersion: input.expectedVersion,
    };
  if (object.status !== "PENDING")
    return financeCommand(pool, input, "FinalizeUpload", payload, async () => {
      throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
    });
  if (object.version !== input.expectedVersion)
    throw new DomainCommandError("STALE_VERSION");
  const inspected = await inspectStoredBytes(
    await storage.inspectBytes(object),
    object.declared_mime,
  );
  return financeCommand(pool, input, "FinalizeUpload", payload, async (c) => {
    await lockPayment(c, object.payment_id);
    await c.query("SELECT app_private.lock_stored_object($1)", [object.id]);
    await quota(c);
    const r = await c.query(
      "UPDATE app.stored_objects SET status='READY',actual_bytes=$3,detected_mime=$4,checksum_sha256=$5,ready_at=statement_timestamp(),version=version+1 WHERE id=$1 AND version=$2 AND status='PENDING' AND expires_at>statement_timestamp() RETURNING id",
      [
        object.id,
        input.expectedVersion,
        String(inspected.actualBytes),
        inspected.detectedMime,
        inspected.checksumSha256,
      ],
    );
    if (!r.rowCount) throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
    return {
      entityId: object.id,
      kind: "STORED_OBJECT",
      event: "PAYMENT_RECEIPT_READY",
      after: {
        paymentId: object.payment_id,
        status: "READY",
        checksum: inspected.checksumSha256.toString("hex"),
      },
    };
  });
}
export async function rejectPaymentUpload(
  pool: Pool,
  input: FinanceIdentity & {
    objectId: string;
    expectedVersion: string;
    reason: string;
  },
) {
  const object = await paymentObjectMetadata(pool, input),
    reason = financeText(input.reason);
  return financeCommand(
    pool,
    input,
    "RejectUpload",
    {
      objectId: input.objectId,
      expectedVersion: input.expectedVersion,
      reason,
    },
    async (c) => {
      await lockPayment(c, object.payment_id);
      await c.query("SELECT app_private.lock_stored_object($1)", [object.id]);
      const r = await c.query(
        "UPDATE app.stored_objects SET status='REJECTED',version=version+1 WHERE id=$1 AND version=$2 AND status='PENDING' RETURNING id",
        [object.id, input.expectedVersion],
      );
      if (!r.rowCount)
        throw new DomainCommandError("INVALID_OBJECT_RESERVATION");
      return {
        entityId: object.id,
        kind: "STORED_OBJECT",
        event: "PAYMENT_RECEIPT_REJECTED",
        after: { paymentId: object.payment_id, status: "REJECTED" },
        reason,
      };
    },
  );
}
export function paymentReceipts(
  pool: Pool,
  input: FinanceQuery & { paymentId: string; offset?: number },
) {
  financeId(input.paymentId);
  return financeQuery(
    pool,
    input,
    "AuthorizedAggregateAttachments",
    async (c) =>
      (
        await c.query<{
          id: string;
          status: string;
          version: string;
          declared_mime: string;
          replacement_of_id: string | null;
        }>(
          "SELECT o.id,o.status,o.version,o.declared_mime,o.replacement_of_id FROM app.payment_attachments a JOIN app.stored_objects o ON o.organization_id=a.organization_id AND o.id=a.stored_object_id WHERE a.payment_id=$1 ORDER BY a.attached_at,a.id LIMIT 25 OFFSET $2",
          [input.paymentId, Math.max(0, input.offset ?? 0)],
        )
      ).rows,
  );
}
