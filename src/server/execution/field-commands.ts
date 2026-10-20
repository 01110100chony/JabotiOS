import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";

export type FieldIdentity = Readonly<{
  organizationId: string;
  verifiedUserId: string;
  clientOperationId: string;
  correlationId: string;
}>;
export type FieldResult = {
  entityId: string;
  jobId: string;
  replayed: boolean;
};
export type JobStatus =
  "DRAFT" | "READY" | "IN_PROGRESS" | "ON_HOLD" | "COMPLETED" | "CANCELLED";
export type JobRow = {
  id: string;
  version: string;
  customer_id: string;
  service_location_id: string | null;
  public_number: string;
  title: string;
  description: string;
  status: JobStatus;
  address_snapshot: string | null;
  evidence_required_count: number;
  no_visit_exception_reason: string | null;
};
export const jobColumns =
  "id,version,customer_id,service_location_id,public_number,title,description,status,address_snapshot,evidence_required_count,no_visit_exception_reason";
export type FieldCommand =
  | "CreateJob"
  | "PrepareJob"
  | "AssignJob"
  | "RevokeJobAssignment"
  | "AssignVisit"
  | "RevokeVisitAssignment"
  | "InstantiateChecklist"
  | "ScheduleVisit"
  | "ConvertRequest"
  | "ConvertAcceptedQuote"
  | "StartJob"
  | "HoldJob"
  | "RescheduleVisit"
  | "StartVisit"
  | "CompleteVisit"
  | "MarkNoShow"
  | "CancelVisit"
  | "CompleteChecklistItem"
  | "UndoChecklistItem"
  | "RecordMaterialUsage"
  | "VoidMaterialUsage"
  | "CompleteJob"
  | "CancelJob"
  | "CreateReturnJob"
  | "ReserveUpload"
  | "ReplaceObject"
  | "AttachReservedObject"
  | "FinalizeUpload"
  | "RejectUpload"
  | "GenerateJobPdf";
type Effect = {
  entityId: string;
  jobId: string;
  kind: string;
  auditKind?: string;
  auditId?: string;
  before?: Record<string, unknown>;
  after: Record<string, unknown>;
  reason?: string;
};
export function fieldText(value: string, max = 10000, empty = false): string {
  const clean = value.trim();
  if ((!empty && !clean) || clean.length > max)
    throw new DomainCommandError("INVALID_FIELD_TEXT");
  return clean;
}
export function fieldId(value: string): string {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      value,
    )
  )
    throw new DomainCommandError("INVALID_ID_FORMAT");
  return value.toLowerCase();
}
export function checkVersion(actual: string, expected: string): void {
  if (actual !== expected) throw new DomainCommandError("STALE_VERSION");
}
export async function fieldRole(c: PoolClient): Promise<string> {
  const r = await c.query<{ role: string }>(
    "SELECT app_private.active_role() AS role",
  );
  return r.rows[0]?.role ?? "";
}
export async function currentMembership(c: PoolClient): Promise<string> {
  const r = await c.query<{ id: string }>(
    "SELECT id FROM app.memberships WHERE user_id=app_private.context_user() AND status='ACTIVE'",
  );
  if (!r.rows[0]) throw new DomainCommandError("FORBIDDEN");
  return r.rows[0].id;
}
export async function fieldCommand(
  pool: Pool,
  input: FieldIdentity,
  name: FieldCommand,
  payload: Record<string, unknown>,
  work: (c: PoolClient) => Promise<Effect>,
  worker = false,
): Promise<FieldResult> {
  fieldId(input.clientOperationId);
  fieldId(input.correlationId);
  for (const [key, value] of Object.entries(payload))
    if (key.endsWith("Id") && value !== null && value !== undefined) {
      if (typeof value !== "string")
        throw new DomainCommandError("INVALID_ID_FORMAT");
      fieldId(value);
    }
  const hash = hashCommandRequest({ command: name, ...payload });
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
      const role = await fieldRole(c);
      if (
        !(
          worker ? ["OWNER", "MANAGER", "WORKER"] : ["OWNER", "MANAGER"]
        ).includes(role)
      )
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
        const [entityId, jobId] = prior.result_ids;
        if (!entityId || !jobId)
          throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
        return { entityId, jobId, replayed: true };
      }
      const r = await work(c);
      const policy = await c.query<{ id: string }>(
        "SELECT app_private.field_retention_policy('AUDIT') AS id",
      );
      if (!policy.rows[0]?.id)
        throw new DomainCommandError("AUDIT_POLICY_NOT_FOUND");
      await c.query(
        "SELECT app_private.append_audit($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10)",
        [
          randomUUID(),
          r.auditKind ?? r.kind,
          r.auditId ?? r.entityId,
          `field.${name}`,
          r.before ? JSON.stringify(r.before) : null,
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
          r.kind,
          [r.entityId, r.jobId],
          input.correlationId,
        ],
      );
      return { entityId: r.entityId, jobId: r.jobId, replayed: false };
    },
  );
}
export async function lockJob(c: PoolClient, id: string): Promise<JobRow> {
  const r = await c.query<JobRow>(
    `SELECT ${jobColumns} FROM app.jobs WHERE id=$1 FOR UPDATE`,
    [id],
  );
  if (!r.rows[0]) throw new DomainCommandError("JOB_NOT_FOUND");
  return r.rows[0];
}
export function assertOpenJob(j: JobRow): void {
  if (["COMPLETED", "CANCELLED"].includes(j.status))
    throw new DomainCommandError("JOB_CLOSED");
}
export type CreateJobInput = FieldIdentity & {
  customerId: string;
  title: string;
  description?: string;
  serviceLocationId?: string;
  addressSnapshot?: string;
  evidenceRequiredCount?: number;
};
export async function insertJob(
  c: PoolClient,
  input: CreateJobInput,
  sourceRequestId: string | null = null,
  previousJobId: string | null = null,
  returnReason: string | null = null,
  generatedId: string = randomUUID(),
  recurrenceOccurrenceId: string | null = null,
): Promise<string> {
  const title = fieldText(input.title, 200),
    description = fieldText(input.description ?? "", 10000, true);
  const count = input.evidenceRequiredCount ?? 0;
  if (!Number.isInteger(count) || count < 0 || count > 50)
    throw new DomainCommandError("INVALID_EVIDENCE_COUNT");
  const customer = await c.query(
    "SELECT id FROM app.customers WHERE id=$1 AND status='ACTIVE'",
    [input.customerId],
  );
  if (!customer.rowCount) throw new DomainCommandError("CUSTOMER_NOT_FOUND");
  const org = await c.query<{ field_enabled: boolean }>(
    "SELECT field_enabled FROM app.organizations WHERE id=app_private.context_org()",
  );
  if (!org.rows[0]?.field_enabled)
    throw new DomainCommandError("FIELD_DISABLED");
  let address = input.addressSnapshot
    ? fieldText(input.addressSnapshot, 10000)
    : null;
  if (input.serviceLocationId) {
    const loc = await c.query<{
      address_line: string;
      city: string;
      region: string;
    }>(
      "SELECT address_line,city,region FROM app.service_locations WHERE id=$1 AND customer_id=$2 AND status='ACTIVE'",
      [input.serviceLocationId, input.customerId],
    );
    if (!loc.rows[0]) throw new DomainCommandError("LOCATION_NOT_FOUND");
    address ??= `${loc.rows[0].address_line}, ${loc.rows[0].city} - ${loc.rows[0].region}`;
  }
  const id = generatedId;
  await c.query(
    recurrenceOccurrenceId === null
      ? "INSERT INTO app.jobs(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,service_location_id,public_number,title,description,status,address_snapshot,evidence_required_count,source_request_id,previous_job_id,return_reason) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,'DRAFT',$10,$11,$12,$13,$14)"
      : "INSERT INTO app.jobs(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,service_location_id,public_number,title,description,status,address_snapshot,evidence_required_count,source_request_id,previous_job_id,return_reason,recurrence_occurrence_id) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,'DRAFT',$10,$11,$12,$13,$14,$15)",
    [
      id,
      input.organizationId,
      input.correlationId,
      input.clientOperationId,
      input.customerId,
      input.serviceLocationId ?? null,
      `OS-${new Date().getUTCFullYear()}-${id.replaceAll("-", "").slice(0, 16).toUpperCase()}`,
      title,
      description,
      address,
      count,
      sourceRequestId,
      previousJobId,
      returnReason,
      ...(recurrenceOccurrenceId === null ? [] : [recurrenceOccurrenceId]),
    ],
  );
  return id;
}
export async function createJob(
  pool: Pool,
  input: CreateJobInput,
): Promise<FieldResult> {
  return fieldCommand(
    pool,
    input,
    "CreateJob",
    {
      customerId: input.customerId,
      title: input.title,
      description: input.description ?? "",
      serviceLocationId: input.serviceLocationId ?? null,
      addressSnapshot: input.addressSnapshot ?? null,
      evidenceRequiredCount: input.evidenceRequiredCount ?? 0,
    },
    async (c) => {
      const id = await insertJob(c, input);
      return {
        entityId: id,
        jobId: id,
        kind: "job",
        after: { status: "DRAFT" },
      };
    },
  );
}
export async function prepareJob(
  pool: Pool,
  input: FieldIdentity & {
    jobId: string;
    expectedVersion: string;
    noVisitExceptionReason?: string;
  },
): Promise<FieldResult> {
  const reason = input.noVisitExceptionReason
    ? fieldText(input.noVisitExceptionReason)
    : null;
  return fieldCommand(
    pool,
    input,
    "PrepareJob",
    {
      jobId: input.jobId,
      expectedVersion: input.expectedVersion,
      noVisitExceptionReason: reason,
    },
    async (c) => {
      const j = await lockJob(c, input.jobId);
      checkVersion(j.version, input.expectedVersion);
      if (j.status !== "DRAFT")
        throw new DomainCommandError("INVALID_JOB_TRANSITION");
      await c.query(
        "UPDATE app.jobs SET status='READY',ready_at=transaction_timestamp(),no_visit_exception_reason=$2,version=version+1 WHERE id=$1",
        [j.id, reason],
      );
      return {
        entityId: j.id,
        jobId: j.id,
        kind: "job",
        before: { status: j.status },
        after: { status: "READY", noVisitExceptionReason: reason },
        ...(reason ? { reason } : {}),
      };
    },
  );
}
type Assign = FieldIdentity & {
  jobId: string;
  membershipId: string;
  expectedVersion: string;
};
async function activeAssignee(c: PoolClient, id: string): Promise<void> {
  const r = await c.query(
    "SELECT id FROM app.memberships WHERE id=$1 AND status='ACTIVE'",
    [id],
  );
  if (!r.rowCount) throw new DomainCommandError("MEMBERSHIP_NOT_FOUND");
}
export async function assignJob(
  pool: Pool,
  input: Assign,
): Promise<FieldResult> {
  return fieldCommand(
    pool,
    input,
    "AssignJob",
    {
      jobId: input.jobId,
      membershipId: input.membershipId,
      expectedVersion: input.expectedVersion,
    },
    async (c) => {
      const j = await lockJob(c, input.jobId);
      checkVersion(j.version, input.expectedVersion);
      assertOpenJob(j);
      await activeAssignee(c, input.membershipId);
      const existing = await c.query<{ id: string }>(
        "SELECT id FROM app.job_assignments WHERE job_id=$1 AND membership_id=$2 AND revoked_at IS NULL",
        [j.id, input.membershipId],
      );
      const id = existing.rows[0]?.id ?? randomUUID();
      if (!existing.rows[0])
        await c.query(
          "INSERT INTO app.job_assignments(id,organization_id,provenance_source,correlation_id,client_operation_id,job_id,membership_id) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6)",
          [
            id,
            input.organizationId,
            input.correlationId,
            input.clientOperationId,
            j.id,
            input.membershipId,
          ],
        );
      return {
        entityId: id,
        jobId: j.id,
        kind: "job_assignment",
        after: { membershipId: input.membershipId },
      };
    },
  );
}
export type VisitRow = {
  id: string;
  job_id: string;
  version: string;
  kind: "FIRST" | "RETURN";
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  scheduled_start: Date;
  scheduled_end: Date;
  reschedule_count: number;
  address_snapshot: string;
};
export const visitColumns =
  "id,job_id,version,kind,status,scheduled_start,scheduled_end,reschedule_count,address_snapshot";
export async function lockVisit(
  c: PoolClient,
  id: string,
): Promise<{ job: JobRow; visit: VisitRow }> {
  const initial = await c.query<{ job_id: string }>(
    "SELECT job_id FROM app.visits WHERE id=$1",
    [id],
  );
  if (!initial.rows[0]) throw new DomainCommandError("VISIT_NOT_FOUND");
  const job = await lockJob(c, initial.rows[0].job_id);
  const r = await c.query<VisitRow>(
    `SELECT ${visitColumns} FROM app.visits WHERE id=$1 FOR UPDATE`,
    [id],
  );
  if (!r.rows[0]) throw new DomainCommandError("VISIT_NOT_FOUND");
  return { job, visit: r.rows[0] };
}
export async function assignVisit(
  pool: Pool,
  input: FieldIdentity & {
    visitId: string;
    membershipId: string;
    expectedVersion: string;
  },
): Promise<FieldResult> {
  return fieldCommand(
    pool,
    input,
    "AssignVisit",
    {
      visitId: input.visitId,
      membershipId: input.membershipId,
      expectedVersion: input.expectedVersion,
    },
    async (c) => {
      const { job, visit } = await lockVisit(c, input.visitId);
      assertOpenJob(job);
      checkVersion(visit.version, input.expectedVersion);
      if (["COMPLETED", "CANCELLED", "NO_SHOW"].includes(visit.status))
        throw new DomainCommandError("VISIT_CLOSED");
      await activeAssignee(c, input.membershipId);
      const existing = await c.query<{ id: string }>(
        "SELECT id FROM app.visit_assignments WHERE visit_id=$1 AND membership_id=$2 AND revoked_at IS NULL",
        [visit.id, input.membershipId],
      );
      const id = existing.rows[0]?.id ?? randomUUID();
      if (!existing.rows[0])
        await c.query(
          "INSERT INTO app.visit_assignments(id,organization_id,provenance_source,correlation_id,client_operation_id,visit_id,membership_id) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6)",
          [
            id,
            input.organizationId,
            input.correlationId,
            input.clientOperationId,
            visit.id,
            input.membershipId,
          ],
        );
      return {
        entityId: id,
        jobId: job.id,
        kind: "visit_assignment",
        after: { membershipId: input.membershipId },
      };
    },
  );
}
export async function revokeJobAssignment(
  pool: Pool,
  input: FieldIdentity & { assignmentId: string; expectedVersion: string },
): Promise<FieldResult> {
  return fieldCommand(
    pool,
    input,
    "RevokeJobAssignment",
    {
      assignmentId: input.assignmentId,
      expectedVersion: input.expectedVersion,
    },
    async (c) => {
      const r = await c.query<{
        id: string;
        job_id: string;
        version: string;
        revoked_at: Date | null;
      }>(
        "SELECT id,job_id,version,revoked_at FROM app.job_assignments WHERE id=$1",
        [input.assignmentId],
      );
      const a = r.rows[0];
      if (!a) throw new DomainCommandError("ASSIGNMENT_NOT_FOUND");
      await lockJob(c, a.job_id);
      checkVersion(a.version, input.expectedVersion);
      if (a.revoked_at) throw new DomainCommandError("ASSIGNMENT_REVOKED");
      await c.query(
        "UPDATE app.job_assignments SET revoked_at=transaction_timestamp(),version=version+1 WHERE id=$1",
        [a.id],
      );
      return {
        entityId: a.id,
        jobId: a.job_id,
        kind: "job_assignment",
        after: { revoked: true },
      };
    },
  );
}
export async function revokeVisitAssignment(
  pool: Pool,
  input: FieldIdentity & { assignmentId: string; expectedVersion: string },
): Promise<FieldResult> {
  return fieldCommand(
    pool,
    input,
    "RevokeVisitAssignment",
    {
      assignmentId: input.assignmentId,
      expectedVersion: input.expectedVersion,
    },
    async (c) => {
      const r = await c.query<{
        id: string;
        visit_id: string;
        version: string;
        revoked_at: Date | null;
      }>(
        "SELECT id,visit_id,version,revoked_at FROM app.visit_assignments WHERE id=$1",
        [input.assignmentId],
      );
      const a = r.rows[0];
      if (!a) throw new DomainCommandError("ASSIGNMENT_NOT_FOUND");
      const { job } = await lockVisit(c, a.visit_id);
      checkVersion(a.version, input.expectedVersion);
      if (a.revoked_at) throw new DomainCommandError("ASSIGNMENT_REVOKED");
      await c.query(
        "UPDATE app.visit_assignments SET revoked_at=transaction_timestamp(),version=version+1 WHERE id=$1",
        [a.id],
      );
      return {
        entityId: a.id,
        jobId: job.id,
        kind: "visit_assignment",
        after: { revoked: true },
      };
    },
  );
}
export type ChecklistDefinition = {
  position: number;
  label: string;
  required: boolean;
  visitId?: string;
};
export async function instantiateChecklist(
  pool: Pool,
  input: FieldIdentity & {
    jobId: string;
    expectedVersion: string;
    templateVersion: string;
    items: ChecklistDefinition[];
  },
): Promise<FieldResult> {
  const template = fieldText(input.templateVersion, 128);
  if (input.items.length < 1 || input.items.length > 100)
    throw new DomainCommandError("INVALID_CHECKLIST");
  return fieldCommand(
    pool,
    input,
    "InstantiateChecklist",
    {
      jobId: input.jobId,
      expectedVersion: input.expectedVersion,
      templateVersion: template,
      items: input.items,
    },
    async (c) => {
      const j = await lockJob(c, input.jobId);
      checkVersion(j.version, input.expectedVersion);
      if (j.status !== "DRAFT")
        throw new DomainCommandError("CHECKLIST_DEFINITION_SEALED");
      for (const item of input.items) {
        if (item.visitId) fieldId(item.visitId);
        if (
          !Number.isInteger(item.position) ||
          item.position < 1 ||
          typeof item.required !== "boolean"
        )
          throw new DomainCommandError("INVALID_CHECKLIST");
        await c.query(
          "INSERT INTO app.checklist_items(id,organization_id,provenance_source,correlation_id,client_operation_id,job_id,visit_id,position,label,required,template_version) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,$7,$8,$9,$10)",
          [
            randomUUID(),
            input.organizationId,
            input.correlationId,
            input.clientOperationId,
            j.id,
            item.visitId ?? null,
            item.position,
            fieldText(item.label, 512),
            item.required,
            template,
          ],
        );
      }
      return {
        entityId: j.id,
        jobId: j.id,
        kind: "job",
        after: { templateVersion: template, itemCount: input.items.length },
      };
    },
  );
}
export function visitWindow(start: string, end: string): [Date, Date] {
  const pattern =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u;
  const a = new Date(start),
    b = new Date(end);
  const validCivil = (value: string) => {
    const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
    return (
      Number.isFinite(day.getTime()) &&
      day.toISOString().slice(0, 10) === value.slice(0, 10) &&
      Number(value.slice(11, 13)) < 24 &&
      Number(value.slice(14, 16)) < 60 &&
      (value[16] !== ":" || Number(value.slice(17, 19)) < 60)
    );
  };
  if (
    !pattern.test(start) ||
    !pattern.test(end) ||
    !validCivil(start) ||
    !validCivil(end) ||
    !Number.isFinite(a.getTime()) ||
    !Number.isFinite(b.getTime()) ||
    b <= a
  )
    throw new DomainCommandError("INVALID_VISIT_WINDOW");
  return [a, b];
}
export async function scheduleVisit(
  pool: Pool,
  input: FieldIdentity & {
    jobId: string;
    expectedVersion: string;
    scheduledStart: string;
    scheduledEnd: string;
    addressSnapshot?: string;
  },
): Promise<FieldResult> {
  const [start, end] = visitWindow(input.scheduledStart, input.scheduledEnd);
  return fieldCommand(
    pool,
    input,
    "ScheduleVisit",
    {
      jobId: input.jobId,
      expectedVersion: input.expectedVersion,
      scheduledStart: start.toISOString(),
      scheduledEnd: end.toISOString(),
      addressSnapshot: input.addressSnapshot ?? null,
    },
    async (c) => {
      const j = await lockJob(c, input.jobId);
      checkVersion(j.version, input.expectedVersion);
      assertOpenJob(j);
      const existing = await c.query(
        "SELECT id FROM app.visits WHERE job_id=$1 AND kind='FIRST' AND status IN ('SCHEDULED','IN_PROGRESS','COMPLETED')",
        [j.id],
      );
      const kind = existing.rowCount ? "RETURN" : "FIRST",
        id = randomUUID();
      const address = fieldText(
        input.addressSnapshot ?? j.address_snapshot ?? "",
        10000,
      );
      await c.query(
        "INSERT INTO app.visits(id,organization_id,provenance_source,correlation_id,client_operation_id,job_id,kind,status,scheduled_start,scheduled_end,address_snapshot) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,'SCHEDULED',$7,$8,$9)",
        [
          id,
          input.organizationId,
          input.correlationId,
          input.clientOperationId,
          j.id,
          kind,
          start,
          end,
          address,
        ],
      );
      return {
        entityId: id,
        jobId: j.id,
        kind: "visit",
        after: {
          kind,
          status: "SCHEDULED",
          scheduledStart: start.toISOString(),
          scheduledEnd: end.toISOString(),
        },
      };
    },
  );
}
