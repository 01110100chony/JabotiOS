import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { parseMoneyMinor, validateQuantity } from "../finance/money";
import {
  fieldCommand,
  lockJob,
  checkVersion,
  assertOpenJob,
  currentMembership,
  fieldRole,
  fieldText,
  insertJob,
  type FieldIdentity,
  type FieldResult,
} from "./field-commands";

type Versioned = FieldIdentity & { expectedVersion: string };
export async function completeChecklistItem(
  pool: Pool,
  input: Versioned & { checklistItemId: string; note?: string },
): Promise<FieldResult> {
  return checklistTransition(pool, input, true);
}
export async function undoChecklistItem(
  pool: Pool,
  input: Versioned & { checklistItemId: string; note?: string },
): Promise<FieldResult> {
  return checklistTransition(pool, input, false);
}
async function checklistTransition(
  pool: Pool,
  input: Versioned & { checklistItemId: string; note?: string },
  done: boolean,
): Promise<FieldResult> {
  const note =
    input.note === undefined ? null : fieldText(input.note, 10000, true);
  return fieldCommand(
    pool,
    input,
    done ? "CompleteChecklistItem" : "UndoChecklistItem",
    {
      checklistItemId: input.checklistItemId,
      expectedVersion: input.expectedVersion,
      note,
    },
    async (c) => {
      const initial = await c.query<{ job_id: string }>(
        "SELECT job_id FROM app.checklist_items WHERE id=$1",
        [input.checklistItemId],
      );
      if (!initial.rows[0])
        throw new DomainCommandError("CHECKLIST_ITEM_NOT_FOUND");
      const job = await lockJob(c, initial.rows[0].job_id);
      assertOpenJob(job);
      const r = await c.query<{ id: string; version: string; done: boolean }>(
          "SELECT id,version,done FROM app.checklist_items WHERE id=$1 FOR UPDATE",
          [input.checklistItemId],
        ),
        item = r.rows[0];
      if (!item) throw new DomainCommandError("CHECKLIST_ITEM_NOT_FOUND");
      checkVersion(item.version, input.expectedVersion);
      if (item.done === done)
        throw new DomainCommandError("INVALID_CHECKLIST_TRANSITION");
      const member = await currentMembership(c);
      await c.query(
        "UPDATE app.checklist_items SET done=$2,done_at=CASE WHEN $2 THEN transaction_timestamp() ELSE NULL END,done_membership_id=CASE WHEN $2 THEN $3::uuid ELSE NULL END,note=coalesce($4,note),version=version+1 WHERE id=$1",
        [item.id, done, member, note],
      );
      return {
        entityId: item.id,
        jobId: job.id,
        kind: "checklist_item",
        before: { done: item.done },
        after: { done, note },
      };
    },
    true,
  );
}

export async function recordMaterialUsage(
  pool: Pool,
  input: Versioned & {
    jobId: string;
    visitId?: string;
    catalogItemId?: string;
    description: string;
    unit: string;
    quantityScale: number;
    quantity: string;
    costMinor?: string;
  },
): Promise<FieldResult> {
  const description = fieldText(input.description, 512),
    quantity = validateQuantity(
      input.quantity,
      input.unit,
      input.quantityScale,
    );
  if (
    quantity.raw <= 0n ||
    quantity.raw >= 1000000000000n * 10n ** BigInt(quantity.scale)
  )
    throw new DomainCommandError("INVALID_MATERIAL_QUANTITY");
  const cost =
    input.costMinor === undefined
      ? null
      : parseMoneyMinor(input.costMinor).toString();
  return fieldCommand(
    pool,
    input,
    "RecordMaterialUsage",
    {
      jobId: input.jobId,
      visitId: input.visitId ?? null,
      catalogItemId: input.catalogItemId ?? null,
      expectedVersion: input.expectedVersion,
      description,
      unit: quantity.unit,
      quantityScale: quantity.scale,
      quantity: quantity.normalizedString,
      costMinor: cost,
    },
    async (c) => {
      const job = await lockJob(c, input.jobId);
      assertOpenJob(job);
      checkVersion(job.version, input.expectedVersion);
      if ((await fieldRole(c)) === "WORKER" && cost !== null)
        throw new DomainCommandError("FORBIDDEN");
      if (input.catalogItemId) {
        const catalog = await c.query(
          "SELECT id FROM app.catalog_items WHERE id=$1 AND status='ACTIVE'",
          [input.catalogItemId],
        );
        if (!catalog.rowCount)
          throw new DomainCommandError("CATALOG_ITEM_NOT_FOUND");
      }
      const id = randomUUID();
      // Worker SQL does not name the optional management-only cost column.
      if (cost === null)
        await c.query(
          "INSERT INTO app.material_usages(id,organization_id,provenance_source,correlation_id,client_operation_id,job_id,visit_id,catalog_item_id,description,unit,quantity_scale,quantity,used_at,currency) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,$10,$11,transaction_timestamp(),'BRL')",
          [
            id,
            input.organizationId,
            input.correlationId,
            input.clientOperationId,
            job.id,
            input.visitId ?? null,
            input.catalogItemId ?? null,
            description,
            quantity.unit,
            quantity.scale,
            quantity.normalizedString,
          ],
        );
      else
        await c.query(
          "INSERT INTO app.material_usages(id,organization_id,provenance_source,correlation_id,client_operation_id,job_id,visit_id,catalog_item_id,description,unit,quantity_scale,quantity,used_at,currency,cost_minor) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,$10,$11,transaction_timestamp(),'BRL',$12)",
          [
            id,
            input.organizationId,
            input.correlationId,
            input.clientOperationId,
            job.id,
            input.visitId ?? null,
            input.catalogItemId ?? null,
            description,
            quantity.unit,
            quantity.scale,
            quantity.normalizedString,
            cost,
          ],
        );
      return {
        entityId: id,
        jobId: job.id,
        kind: "material_usage",
        after: {
          description,
          quantity: quantity.normalizedString,
          unit: quantity.unit,
          visitId: input.visitId ?? null,
        },
      };
    },
    true,
  );
}
export async function voidMaterialUsage(
  pool: Pool,
  input: Versioned & { materialUsageId: string; reason: string },
): Promise<FieldResult> {
  const reason = fieldText(input.reason, 1000);
  return fieldCommand(
    pool,
    input,
    "VoidMaterialUsage",
    {
      materialUsageId: input.materialUsageId,
      expectedVersion: input.expectedVersion,
      reason,
    },
    async (c) => {
      const initial = await c.query<{ job_id: string }>(
        "SELECT job_id FROM app.material_usages WHERE id=$1",
        [input.materialUsageId],
      );
      if (!initial.rows[0])
        throw new DomainCommandError("MATERIAL_USAGE_NOT_FOUND");
      const job = await lockJob(c, initial.rows[0].job_id);
      const row = await c.query<{
          id: string;
          version: string;
          voided_at: Date | null;
        }>(
          "SELECT id,version,voided_at FROM app.material_usages WHERE id=$1 FOR UPDATE",
          [input.materialUsageId],
        ),
        item = row.rows[0];
      if (!item) throw new DomainCommandError("MATERIAL_USAGE_NOT_FOUND");
      checkVersion(item.version, input.expectedVersion);
      if (item.voided_at)
        throw new DomainCommandError("MATERIAL_ALREADY_VOIDED");
      await c.query(
        "UPDATE app.material_usages SET voided_at=transaction_timestamp(),void_reason=$2,version=version+1 WHERE id=$1",
        [item.id, reason],
      );
      return {
        entityId: item.id,
        jobId: job.id,
        kind: "material_usage",
        after: { voided: true },
        reason,
      };
    },
    true,
  );
}

export async function completeJob(
  pool: Pool,
  input: Versioned & {
    jobId: string;
    deliveryAcknowledged: boolean;
    deliveryNote: string;
  },
): Promise<FieldResult> {
  const note = fieldText(input.deliveryNote);
  return fieldCommand(
    pool,
    input,
    "CompleteJob",
    {
      jobId: input.jobId,
      expectedVersion: input.expectedVersion,
      deliveryAcknowledged: input.deliveryAcknowledged,
      deliveryNote: note,
    },
    async (c) => {
      const job = await lockJob(c, input.jobId);
      checkVersion(job.version, input.expectedVersion);
      if (job.status !== "IN_PROGRESS")
        throw new DomainCommandError("INVALID_JOB_TRANSITION");
      if (input.deliveryAcknowledged !== true)
        throw new DomainCommandError("DELIVERY_ACK_REQUIRED");
      const visits = await c.query<{ status: string }>(
        "SELECT status FROM app.visits WHERE job_id=$1",
        [job.id],
      );
      if (
        visits.rows.some(
          (v) => !["COMPLETED", "CANCELLED", "NO_SHOW"].includes(v.status),
        )
      )
        throw new DomainCommandError("OPEN_VISITS");
      if (
        !visits.rows.some((v) => v.status === "COMPLETED") &&
        !job.no_visit_exception_reason
      )
        throw new DomainCommandError("COMPLETED_VISIT_OR_EXCEPTION_REQUIRED");
      const checklist = await c.query(
        "SELECT id FROM app.checklist_items WHERE job_id=$1 AND required AND NOT done LIMIT 1",
        [job.id],
      );
      if (checklist.rowCount)
        throw new DomainCommandError("REQUIRED_CHECKLIST_PENDING");
      const evidence = await c.query<{ count: string }>(
        "SELECT count(*) FROM app.stored_objects o JOIN (SELECT organization_id,stored_object_id,job_id,purpose FROM app.job_attachments UNION ALL SELECT a.organization_id,a.stored_object_id,v.job_id,a.purpose FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE a.job_id=$1 AND a.purpose='EVIDENCE' AND o.status='READY' AND o.intended_use='OPERATIONAL_EVIDENCE' AND o.visibility='ASSIGNED_OPERATIONAL'",
        [job.id],
      );
      if (
        BigInt(evidence.rows[0]?.count ?? "0") <
        BigInt(job.evidence_required_count)
      )
        throw new DomainCommandError("REQUIRED_EVIDENCE_PENDING");
      await c.query(
        "UPDATE app.jobs SET status='COMPLETED',completed_at=transaction_timestamp(),delivery_acknowledged_at=transaction_timestamp(),delivery_note=$2,version=version+1 WHERE id=$1",
        [job.id, note],
      );
      return {
        entityId: job.id,
        jobId: job.id,
        kind: "job",
        before: { status: job.status },
        after: {
          status: "COMPLETED",
          deliveryAcknowledged: true,
          deliveryNote: note,
        },
      };
    },
  );
}
export async function cancelJob(
  pool: Pool,
  input: Versioned & { jobId: string; reason: string },
): Promise<FieldResult> {
  const reason = fieldText(input.reason);
  return fieldCommand(
    pool,
    input,
    "CancelJob",
    { jobId: input.jobId, expectedVersion: input.expectedVersion, reason },
    async (c) => {
      const job = await lockJob(c, input.jobId);
      assertOpenJob(job);
      checkVersion(job.version, input.expectedVersion);
      const active = await c.query(
        "SELECT id FROM app.visits WHERE job_id=$1 AND status='IN_PROGRESS' LIMIT 1",
        [job.id],
      );
      if (active.rowCount)
        throw new DomainCommandError("RUNNING_VISIT_REQUIRES_OUTCOME");
      const cancelled = await c.query<{ id: string }>(
        "UPDATE app.visits SET status='CANCELLED',closed_at=transaction_timestamp(),outcome_note=$2,version=version+1 WHERE job_id=$1 AND status='SCHEDULED' RETURNING id",
        [job.id, reason],
      );
      await c.query(
        "UPDATE app.jobs SET status='CANCELLED',cancelled_at=transaction_timestamp(),version=version+1 WHERE id=$1",
        [job.id],
      );
      return {
        entityId: job.id,
        jobId: job.id,
        kind: "job",
        before: { status: job.status },
        after: {
          status: "CANCELLED",
          cancelledVisitIds: cancelled.rows.map((v) => v.id),
        },
        reason,
      };
    },
  );
}
export async function createReturnJob(
  pool: Pool,
  input: Versioned & {
    previousJobId: string;
    reason: string;
    description?: string;
  },
): Promise<FieldResult> {
  const reason = fieldText(input.reason),
    description = fieldText(input.description ?? "", 10000, true);
  return fieldCommand(
    pool,
    input,
    "CreateReturnJob",
    {
      previousJobId: input.previousJobId,
      expectedVersion: input.expectedVersion,
      reason,
      description,
    },
    async (c) => {
      const previous = await lockJob(c, input.previousJobId);
      checkVersion(previous.version, input.expectedVersion);
      if (previous.status !== "COMPLETED")
        throw new DomainCommandError("RETURN_REQUIRES_COMPLETED_JOB");
      const id = await insertJob(
        c,
        {
          ...input,
          customerId: previous.customer_id,
          title: `Retorno ${previous.public_number}`,
          description,
          ...(previous.address_snapshot
            ? { addressSnapshot: previous.address_snapshot }
            : {}),
          evidenceRequiredCount: previous.evidence_required_count,
        },
        null,
        previous.id,
        reason,
      );
      return {
        entityId: id,
        jobId: id,
        kind: "job",
        after: { status: "DRAFT", previousJobId: previous.id },
        reason,
      };
    },
  );
}
