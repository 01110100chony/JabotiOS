import "server-only";
import type { Pool, PoolClient } from "pg";
import { withTransactionContext } from "../db/transaction-context";
import {
  fieldRole,
  visitWindow,
  jobColumns,
  fieldId,
  type JobRow,
} from "./field-commands";
export type FieldQuery = { organizationId: string; verifiedUserId: string };
function query<T>(
  pool: Pool,
  input: FieldQuery,
  name: string,
  work: (c: PoolClient) => Promise<T>,
): Promise<T> {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: name,
    },
    work,
  );
}
export async function assignedJobs(
  pool: Pool,
  input: FieldQuery & { limit?: number; offset?: number },
): Promise<JobRow[]> {
  return query(
    pool,
    input,
    "AssignedJobs",
    async (c) =>
      (
        await c.query<JobRow>(
          `SELECT ${jobColumns} FROM app.jobs WHERE status NOT IN ('COMPLETED','CANCELLED') ORDER BY created_at DESC,id LIMIT $1 OFFSET $2`,
          [
            Math.max(1, Math.min(input.limit ?? 50, 100)),
            Math.max(0, input.offset ?? 0),
          ],
        )
      ).rows,
  );
}
export async function openJobs(
  pool: Pool,
  input: FieldQuery & { limit?: number; offset?: number },
): Promise<JobRow[]> {
  return assignedJobs(pool, input);
}
export async function jobDetail(
  pool: Pool,
  input: FieldQuery & { jobId: string },
): Promise<JobRow | null> {
  try {
    fieldId(input.jobId);
  } catch {
    return null;
  }
  return query(
    pool,
    input,
    "JobDetail",
    async (c) =>
      (
        await c.query<JobRow>(
          `SELECT ${jobColumns} FROM app.jobs WHERE id=$1`,
          [input.jobId],
        )
      ).rows[0] ?? null,
  );
}
export type VisitView = {
  id: string;
  job_id: string;
  version: string;
  kind: string;
  status: string;
  scheduled_start: Date;
  scheduled_end: Date;
  started_at: Date | null;
  completed_at: Date | null;
  closed_at: Date | null;
  address_snapshot: string;
  outcome_note: string | null;
  operational_note: string | null;
  reschedule_count: number;
};
const visits =
  "id,job_id,version,kind,status,scheduled_start,scheduled_end,started_at,completed_at,closed_at,address_snapshot,outcome_note,operational_note,reschedule_count";
export async function assignedVisits(
  pool: Pool,
  input: FieldQuery & { jobId: string },
): Promise<VisitView[]> {
  return query(
    pool,
    input,
    "AssignedVisits",
    async (c) =>
      (
        await c.query<VisitView>(
          `SELECT ${visits} FROM app.visits WHERE job_id=$1 ORDER BY scheduled_start,id`,
          [input.jobId],
        )
      ).rows,
  );
}
export async function calendar(
  pool: Pool,
  input: FieldQuery & { start: string; end: string },
): Promise<VisitView[]> {
  const [a, b] = visitWindow(input.start, input.end);
  return query(
    pool,
    input,
    "Calendar",
    async (c) =>
      (
        await c.query<VisitView>(
          `SELECT ${visits} FROM app.visits WHERE scheduled_start<$2 AND scheduled_end>$1 AND status<>'CANCELLED' ORDER BY scheduled_start,id LIMIT 500`,
          [a, b],
        )
      ).rows,
  );
}
export async function visitHistory(
  pool: Pool,
  input: FieldQuery & { visitId: string },
): Promise<VisitView | null> {
  return query(
    pool,
    input,
    "VisitHistory",
    async (c) =>
      (
        await c.query<VisitView>(
          `SELECT ${visits} FROM app.visits WHERE id=$1`,
          [input.visitId],
        )
      ).rows[0] ?? null,
  );
}
export async function jobHistory(
  pool: Pool,
  input: FieldQuery & { customerId: string },
): Promise<JobRow[]> {
  return query(
    pool,
    input,
    "JobHistory",
    async (c) =>
      (
        await c.query<JobRow>(
          `SELECT ${jobColumns} FROM app.jobs WHERE customer_id=$1 ORDER BY created_at DESC,id LIMIT 100`,
          [input.customerId],
        )
      ).rows,
  );
}
export type AssignmentView = {
  id: string;
  membership_id: string;
  version: string;
  assigned_at: Date;
  revoked_at: Date | null;
};
export async function jobTeam(
  pool: Pool,
  input: FieldQuery & { jobId: string },
): Promise<AssignmentView[]> {
  return query(
    pool,
    input,
    "JobTeam",
    async (c) =>
      (
        await c.query<AssignmentView>(
          "SELECT id,membership_id,version,assigned_at,revoked_at FROM app.job_assignments WHERE job_id=$1 ORDER BY assigned_at,id",
          [input.jobId],
        )
      ).rows,
  );
}
export async function visitTeams(
  pool: Pool,
  input: FieldQuery & { visitIds: string[] },
): Promise<(AssignmentView & { visit_id: string })[]> {
  return query(
    pool,
    input,
    "VisitTeams",
    async (c) =>
      (
        await c.query<AssignmentView & { visit_id: string }>(
          "SELECT id,visit_id,membership_id,version,assigned_at,revoked_at FROM app.visit_assignments WHERE visit_id=ANY($1::uuid[]) ORDER BY visit_id,assigned_at,id",
          [input.visitIds],
        )
      ).rows,
  );
}
export async function myJobAssignments(pool: Pool, input: FieldQuery) {
  return query(
    pool,
    input,
    "MyJobAssignments",
    async (c) =>
      (
        await c.query<AssignmentView & { job_id: string }>(
          "SELECT a.id,a.membership_id,a.version,a.assigned_at,a.revoked_at,a.job_id FROM app.job_assignments a JOIN app.memberships m ON m.organization_id=a.organization_id AND m.id=a.membership_id WHERE m.user_id=app_private.context_user() AND a.revoked_at IS NULL ORDER BY a.assigned_at,a.id",
        )
      ).rows,
  );
}
export async function myVisitAssignments(pool: Pool, input: FieldQuery) {
  return query(
    pool,
    input,
    "MyVisitAssignments",
    async (c) =>
      (
        await c.query<AssignmentView & { visit_id: string }>(
          "SELECT a.id,a.membership_id,a.version,a.assigned_at,a.revoked_at,a.visit_id FROM app.visit_assignments a JOIN app.memberships m ON m.organization_id=a.organization_id AND m.id=a.membership_id WHERE m.user_id=app_private.context_user() AND a.revoked_at IS NULL ORDER BY a.assigned_at,a.id",
        )
      ).rows,
  );
}
export type ChecklistView = {
  id: string;
  job_id: string;
  visit_id: string | null;
  version: string;
  position: number;
  label: string;
  required: boolean;
  template_version: string;
  done: boolean;
  done_at: Date | null;
  done_membership_id: string | null;
  note: string | null;
};
const checklist =
  "id,job_id,visit_id,version,position,label,required,template_version,done,done_at,done_membership_id,note";
export async function jobChecklist(
  pool: Pool,
  input: FieldQuery & { jobId: string },
): Promise<ChecklistView[]> {
  return query(
    pool,
    input,
    "JobChecklist",
    async (c) =>
      (
        await c.query<ChecklistView>(
          `SELECT ${checklist} FROM app.checklist_items WHERE job_id=$1 ORDER BY position,id`,
          [input.jobId],
        )
      ).rows,
  );
}
export async function visitChecklist(
  pool: Pool,
  input: FieldQuery & { visitId: string },
): Promise<ChecklistView[]> {
  return query(
    pool,
    input,
    "VisitChecklist",
    async (c) =>
      (
        await c.query<ChecklistView>(
          `SELECT ${checklist} FROM app.checklist_items WHERE visit_id=$1 ORDER BY position,id`,
          [input.visitId],
        )
      ).rows,
  );
}
export type MaterialView = {
  id: string;
  job_id: string;
  visit_id: string | null;
  version: string;
  description: string;
  unit: string;
  quantity_scale: number;
  quantity: string;
  used_at: Date;
  voided_at: Date | null;
  void_reason: string | null;
  cost_minor?: string | null;
  currency?: string;
};
export async function jobMaterials(
  pool: Pool,
  input: FieldQuery & { jobId: string },
): Promise<MaterialView[]> {
  return query(pool, input, "JobMaterials", async (c) => {
    const role = await fieldRole(c);
    // Worker SQL never selects cost or currency. No SELECT * followed by redaction.
    const cost =
      role === "OWNER" || role === "MANAGER" ? ",cost_minor,currency" : "";
    return (
      await c.query<MaterialView>(
        `SELECT id,job_id,visit_id,version,description,unit,quantity_scale,quantity::text,used_at,voided_at,void_reason${cost} FROM app.material_usages WHERE job_id=$1 ORDER BY used_at,id`,
        [input.jobId],
      )
    ).rows;
  });
}
export async function assignedMaterials(
  pool: Pool,
  input: FieldQuery & { jobId: string },
): Promise<MaterialView[]> {
  return jobMaterials(pool, input);
}
export type AttachmentView = {
  id: string;
  stored_object_id: string;
  visit_id: string | null;
  purpose: string;
  status: string;
  version: string;
  expires_at: Date;
  document_status: string | null;
  declared_mime: string;
};
export async function authorizedAggregateAttachments(
  pool: Pool,
  input: FieldQuery & { jobId: string },
): Promise<AttachmentView[]> {
  return query(
    pool,
    input,
    "AuthorizedAggregateAttachments",
    async (c) =>
      (
        await c.query<AttachmentView>(
          `SELECT a.id,a.stored_object_id,a.visit_id,a.purpose,o.status,o.version,o.expires_at,o.declared_mime,CASE WHEN a.purpose='PDF' THEN app_private.field_pdf_delivery_status(o.id) ELSE NULL END AS document_status FROM (SELECT id,organization_id,stored_object_id,job_id,NULL::uuid AS visit_id,purpose,attached_at FROM app.job_attachments UNION ALL SELECT a.id,a.organization_id,a.stored_object_id,v.job_id,v.id,a.purpose,a.attached_at FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a JOIN app.stored_objects o ON o.organization_id=a.organization_id AND o.id=a.stored_object_id WHERE a.job_id=$1 ORDER BY a.attached_at,a.id`,
          [input.jobId],
        )
      ).rows,
  );
}
