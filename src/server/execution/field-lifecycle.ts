import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { parseQuoteSnapshot, type QuoteSnapshot } from "../files/quote-pdf";
import {
  fieldCommand,
  lockJob,
  lockVisit,
  checkVersion,
  assertOpenJob,
  fieldText,
  visitWindow,
  insertJob,
  type FieldIdentity,
  type FieldResult,
} from "./field-commands";

type JobTransition = FieldIdentity & { jobId: string; expectedVersion: string };
export async function startJob(
  pool: Pool,
  input: JobTransition & { noVisitExceptionReason?: string },
): Promise<FieldResult> {
  const reason = input.noVisitExceptionReason
    ? fieldText(input.noVisitExceptionReason)
    : null;
  return fieldCommand(
    pool,
    input,
    "StartJob",
    {
      jobId: input.jobId,
      expectedVersion: input.expectedVersion,
      noVisitExceptionReason: reason,
    },
    async (c) => {
      const j = await lockJob(c, input.jobId);
      checkVersion(j.version, input.expectedVersion);
      if (!["READY", "ON_HOLD"].includes(j.status))
        throw new DomainCommandError("INVALID_JOB_TRANSITION");
      const exception = reason ?? j.no_visit_exception_reason,
        visits = await c.query(
          "SELECT id FROM app.visits WHERE job_id=$1 LIMIT 1",
          [j.id],
        );
      if (!visits.rowCount && !exception)
        throw new DomainCommandError("VISIT_OR_EXCEPTION_REQUIRED");
      await c.query(
        "UPDATE app.jobs SET status='IN_PROGRESS',started_at=coalesce(started_at,transaction_timestamp()),no_visit_exception_reason=$2,version=version+1 WHERE id=$1",
        [j.id, exception],
      );
      return {
        entityId: j.id,
        jobId: j.id,
        kind: "job",
        before: { status: j.status },
        after: { status: "IN_PROGRESS", noVisitExceptionReason: exception },
        ...(exception ? { reason: exception } : {}),
      };
    },
  );
}
export async function holdJob(
  pool: Pool,
  input: JobTransition & { reason: string },
): Promise<FieldResult> {
  const reason = fieldText(input.reason);
  return fieldCommand(
    pool,
    input,
    "HoldJob",
    { jobId: input.jobId, expectedVersion: input.expectedVersion, reason },
    async (c) => {
      const j = await lockJob(c, input.jobId);
      checkVersion(j.version, input.expectedVersion);
      if (!["READY", "IN_PROGRESS"].includes(j.status))
        throw new DomainCommandError("INVALID_JOB_TRANSITION");
      await c.query(
        "UPDATE app.jobs SET status='ON_HOLD',version=version+1 WHERE id=$1",
        [j.id],
      );
      return {
        entityId: j.id,
        jobId: j.id,
        kind: "job",
        before: { status: j.status },
        after: { status: "ON_HOLD" },
        reason,
      };
    },
  );
}
type VisitTransition = FieldIdentity & {
  visitId: string;
  expectedVersion: string;
};
export async function rescheduleVisit(
  pool: Pool,
  input: VisitTransition & {
    scheduledStart: string;
    scheduledEnd: string;
    addressSnapshot: string;
    reason: string;
  },
): Promise<FieldResult> {
  const [start, end] = visitWindow(input.scheduledStart, input.scheduledEnd),
    address = fieldText(input.addressSnapshot, 10000),
    reason = fieldText(input.reason);
  return fieldCommand(
    pool,
    input,
    "RescheduleVisit",
    {
      visitId: input.visitId,
      expectedVersion: input.expectedVersion,
      scheduledStart: start.toISOString(),
      scheduledEnd: end.toISOString(),
      addressSnapshot: address,
      reason,
    },
    async (c) => {
      const { job, visit } = await lockVisit(c, input.visitId);
      assertOpenJob(job);
      checkVersion(visit.version, input.expectedVersion);
      if (visit.status !== "SCHEDULED")
        throw new DomainCommandError("INVALID_VISIT_TRANSITION");
      await c.query(
        "UPDATE app.visits SET scheduled_start=$2,scheduled_end=$3,address_snapshot=$4,reschedule_count=reschedule_count+1,version=version+1 WHERE id=$1",
        [visit.id, start, end, address],
      );
      return {
        entityId: visit.id,
        jobId: job.id,
        kind: "visit",
        before: {
          scheduledStart: visit.scheduled_start.toISOString(),
          scheduledEnd: visit.scheduled_end.toISOString(),
          addressSnapshot: visit.address_snapshot,
          rescheduleCount: visit.reschedule_count,
        },
        after: {
          scheduledStart: start.toISOString(),
          scheduledEnd: end.toISOString(),
          addressSnapshot: address,
          rescheduleCount: visit.reschedule_count + 1,
        },
        reason,
      };
    },
  );
}
export async function startVisit(
  pool: Pool,
  input: VisitTransition & { operationalNote?: string },
): Promise<FieldResult> {
  const note = fieldText(input.operationalNote ?? "", 10000, true);
  return fieldCommand(
    pool,
    input,
    "StartVisit",
    {
      visitId: input.visitId,
      expectedVersion: input.expectedVersion,
      operationalNote: note,
    },
    async (c) => {
      const { job, visit } = await lockVisit(c, input.visitId);
      checkVersion(visit.version, input.expectedVersion);
      if (job.status !== "IN_PROGRESS")
        throw new DomainCommandError("JOB_MUST_BE_IN_PROGRESS");
      if (visit.status !== "SCHEDULED")
        throw new DomainCommandError("INVALID_VISIT_TRANSITION");
      const r = await c.query<{ kind: string | null }>(
          "SELECT app_private.field_start_visit_kind($1,$2) AS kind",
          [job.id, visit.id],
        ),
        kind = r.rows[0]?.kind;
      if (!kind || kind === "FIRST_VISIT_REQUIRED")
        throw new DomainCommandError("FIRST_VISIT_REQUIRED");
      await c.query(
        "UPDATE app.visits SET status='IN_PROGRESS',kind=$2,started_at=transaction_timestamp(),operational_note=$3,version=version+1 WHERE id=$1",
        [visit.id, kind, note],
      );
      return {
        entityId: visit.id,
        jobId: job.id,
        kind: "visit",
        before: { status: visit.status, kind: visit.kind },
        after: { status: "IN_PROGRESS", kind, operationalNote: note },
      };
    },
    true,
  );
}
export async function completeVisit(
  pool: Pool,
  input: VisitTransition & { outcomeNote: string; operationalNote?: string },
): Promise<FieldResult> {
  const outcome = fieldText(input.outcomeNote),
    note =
      input.operationalNote === undefined
        ? null
        : fieldText(input.operationalNote, 10000, true);
  return fieldCommand(
    pool,
    input,
    "CompleteVisit",
    {
      visitId: input.visitId,
      expectedVersion: input.expectedVersion,
      outcomeNote: outcome,
      operationalNote: note,
    },
    async (c) => {
      const { job, visit } = await lockVisit(c, input.visitId);
      checkVersion(visit.version, input.expectedVersion);
      if (job.status !== "IN_PROGRESS")
        throw new DomainCommandError("JOB_MUST_BE_IN_PROGRESS");
      if (visit.status !== "IN_PROGRESS")
        throw new DomainCommandError("INVALID_VISIT_TRANSITION");
      await c.query(
        "UPDATE app.visits SET status='COMPLETED',completed_at=transaction_timestamp(),closed_at=transaction_timestamp(),outcome_note=$2,operational_note=coalesce($3,operational_note),version=version+1 WHERE id=$1",
        [visit.id, outcome, note],
      );
      return {
        entityId: visit.id,
        jobId: job.id,
        kind: "visit",
        before: { status: visit.status },
        after: { status: "COMPLETED", outcomeNote: outcome },
      };
    },
    true,
  );
}
export async function markNoShow(
  pool: Pool,
  input: VisitTransition & { reason: string },
): Promise<FieldResult> {
  return closeScheduledVisit(pool, input, "MarkNoShow");
}
export async function cancelVisit(
  pool: Pool,
  input: VisitTransition & { reason: string },
): Promise<FieldResult> {
  return closeScheduledVisit(pool, input, "CancelVisit");
}
async function closeScheduledVisit(
  pool: Pool,
  input: VisitTransition & { reason: string },
  name: "MarkNoShow" | "CancelVisit",
): Promise<FieldResult> {
  const reason = fieldText(input.reason),
    status = name === "MarkNoShow" ? "NO_SHOW" : "CANCELLED";
  return fieldCommand(
    pool,
    input,
    name,
    { visitId: input.visitId, expectedVersion: input.expectedVersion, reason },
    async (c) => {
      const { job, visit } = await lockVisit(c, input.visitId);
      assertOpenJob(job);
      checkVersion(visit.version, input.expectedVersion);
      if (visit.status !== "SCHEDULED")
        throw new DomainCommandError("INVALID_VISIT_TRANSITION");
      await c.query(
        "UPDATE app.visits SET status=$2,closed_at=transaction_timestamp(),outcome_note=$3,version=version+1 WHERE id=$1",
        [visit.id, status, reason],
      );
      return {
        entityId: visit.id,
        jobId: job.id,
        kind: "visit",
        before: { status: visit.status },
        after: { status },
        reason,
      };
    },
  );
}
export async function convertRequestToField(
  pool: Pool,
  input: FieldIdentity & {
    requestId: string;
    expectedVersion: string;
    customerId?: string;
    title: string;
    serviceLocationId?: string;
    addressSnapshot?: string;
    evidenceRequiredCount?: number;
  },
): Promise<FieldResult> {
  return fieldCommand(
    pool,
    input,
    "ConvertRequest",
    {
      target: "FIELD",
      requestId: input.requestId,
      expectedVersion: input.expectedVersion,
      customerId: input.customerId ?? null,
      title: input.title,
      serviceLocationId: input.serviceLocationId ?? null,
      addressSnapshot: input.addressSnapshot ?? null,
      evidenceRequiredCount: input.evidenceRequiredCount ?? 0,
    },
    async (c) => {
      const r = await c.query<{
          id: string;
          version: string;
          status: string;
          customer_id: string | null;
          description: string;
          converted_job_id: string | null;
          converted_series_id: string | null;
          converted_order_id: string | null;
        }>(
          "SELECT id,version,status,customer_id,description,converted_job_id,converted_series_id,converted_order_id FROM app.service_requests WHERE id=$1 FOR UPDATE",
          [input.requestId],
        ),
        request = r.rows[0];
      if (!request) throw new DomainCommandError("SERVICE_REQUEST_NOT_FOUND");
      if (
        input.customerId &&
        request.customer_id &&
        input.customerId !== request.customer_id
      )
        throw new DomainCommandError("CUSTOMER_MISMATCH");
      if (request.converted_job_id)
        return {
          entityId: request.converted_job_id,
          jobId: request.converted_job_id,
          kind: "job",
          auditKind: "service_request",
          auditId: request.id,
          after: { existingJobId: request.converted_job_id },
        };
      if (request.converted_series_id || request.converted_order_id)
        throw new DomainCommandError("DESTINATION_ALREADY_CONVERTED");
      checkVersion(request.version, input.expectedVersion);
      if (request.status !== "QUALIFIED")
        throw new DomainCommandError("INVALID_STATE_TRANSITION");
      const customerId = request.customer_id ?? input.customerId;
      if (!customerId) throw new DomainCommandError("CUSTOMER_REQUIRED");
      const jobId = randomUUID();
      // Deferred cycle: establish the trusted customer and destination once before INSERT checks lineage.
      await c.query(
        "UPDATE app.service_requests SET customer_id=$2,status='CONVERTED',converted_job_id=$3,converted_at=transaction_timestamp(),version=version+1 WHERE id=$1",
        [request.id, customerId, jobId],
      );
      await insertJob(
        c,
        { ...input, customerId, description: request.description },
        request.id,
        null,
        null,
        jobId,
      );
      return {
        entityId: jobId,
        jobId,
        kind: "job",
        auditKind: "service_request",
        auditId: request.id,
        before: { status: request.status },
        after: { status: "CONVERTED", jobId },
      };
    },
  );
}
export function acceptedOperationalDescription(
  snapshot: QuoteSnapshot,
): string {
  const reference = `Execução do orçamento ${snapshot.publicNumber}, revisão ${snapshot.revisionNo}.`;
  const lines = snapshot.items
    .map((item) => `${item.description} — ${item.quantity} ${item.unit}`)
    .join("\n");
  const detailed = `${reference}\n${lines}`;
  return detailed.length <= 10000
    ? detailed
    : `${reference}\nEscopo aceito: ${snapshot.items.length} itens. O orçamento aceito preserva o detalhamento integral. Registre aqui as instruções operacionais necessárias à equipe.`;
}
export async function convertAcceptedQuoteToField(
  pool: Pool,
  input: FieldIdentity & {
    acceptanceId: string;
    expectedVersion: string;
    title?: string;
    description?: string;
    serviceLocationId?: string;
    evidenceRequiredCount?: number;
  },
): Promise<FieldResult> {
  return fieldCommand(
    pool,
    input,
    "ConvertAcceptedQuote",
    {
      target: "FIELD",
      acceptanceId: input.acceptanceId,
      expectedVersion: input.expectedVersion,
      title: input.title ?? null,
      description: input.description ?? null,
      serviceLocationId: input.serviceLocationId ?? null,
      evidenceRequiredCount: input.evidenceRequiredCount ?? 0,
    },
    async (c) => {
      const first = await c.query<{ series_id: string }>(
        "SELECT series_id FROM app.quote_acceptances WHERE id=$1",
        [input.acceptanceId],
      );
      if (!first.rows[0]) throw new DomainCommandError("ACCEPTANCE_NOT_FOUND");
      const series = await c.query<{
          id: string;
          customer_id: string;
          service_request_id: string | null;
          public_number: string;
        }>(
          "SELECT id,customer_id,service_request_id,public_number FROM app.quote_series WHERE id=$1 FOR UPDATE",
          [first.rows[0].series_id],
        ),
        s = series.rows[0];
      if (!s) throw new DomainCommandError("ACCEPTANCE_NOT_FOUND");
      const r = await c.query<{
          id: string;
          version: string;
          converted_job_id: string | null;
          converted_order_id: string | null;
          presented_snapshot: unknown;
          snapshot_sha256: Buffer;
        }>(
          "SELECT id,version,converted_job_id,converted_order_id,presented_snapshot,snapshot_sha256 FROM app.quote_acceptances WHERE id=$1 FOR UPDATE",
          [input.acceptanceId],
        ),
        a = r.rows[0];
      if (!a) throw new DomainCommandError("ACCEPTANCE_NOT_FOUND");
      if (a.converted_job_id)
        return {
          entityId: a.converted_job_id,
          jobId: a.converted_job_id,
          kind: "job",
          auditKind: "quote_acceptance",
          auditId: a.id,
          after: { existingJobId: a.converted_job_id },
        };
      if (a.converted_order_id)
        throw new DomainCommandError("DESTINATION_ALREADY_CONVERTED");
      checkVersion(a.version, input.expectedVersion);
      const snapshot = parseQuoteSnapshot(a.presented_snapshot);
      const jobId = await insertJob(
        c,
        {
          ...input,
          customerId: s.customer_id,
          title: input.title ?? `Serviço ${s.public_number}`,
          description:
            input.description === undefined
              ? acceptedOperationalDescription(snapshot)
              : fieldText(input.description, 10000, true),
          ...(snapshot.customerAddress
            ? { addressSnapshot: snapshot.customerAddress }
            : {}),
        },
        s.service_request_id,
      );
      await c.query(
        "UPDATE app.quote_acceptances SET converted_job_id=$2,converted_at=transaction_timestamp(),version=version+1 WHERE id=$1",
        [a.id, jobId],
      );
      return {
        entityId: jobId,
        jobId,
        kind: "job",
        auditKind: "quote_acceptance",
        auditId: a.id,
        after: { jobId, snapshotSha256: a.snapshot_sha256.toString("hex") },
      };
    },
  );
}
