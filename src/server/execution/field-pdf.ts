import "server-only";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { hashCommandRequest } from "../access/request-hash";
import { withTransactionContext } from "../db/transaction-context";
import { enqueueEffect } from "../platform/outbox";
import { generateJobPdf, type JobPdfSnapshot } from "../files/job-pdf";
import { reserveFieldObject } from "./field-files";
import {
  fieldCommand,
  lockJob,
  checkVersion,
  fieldRole,
  fieldId,
  type FieldResult,
  type FieldIdentity,
  type JobRow,
} from "./field-commands";
async function snapshot(
  c: PoolClient,
  job: JobRow,
  issuedAt: string,
): Promise<JobPdfSnapshot> {
  if (!["OWNER", "MANAGER"].includes(await fieldRole(c)))
    throw new DomainCommandError("FORBIDDEN");
  const head = await c.query<{
    organization_name: string;
    customer_name: string;
    completed_at: Date | null;
    delivery_note: string | null;
    timezone: string;
  }>(
    "SELECT g.name AS organization_name,c.display_name AS customer_name,j.completed_at,j.delivery_note,g.timezone FROM app.jobs j JOIN app.organizations g ON g.id=j.organization_id JOIN app.customers c ON c.organization_id=j.organization_id AND c.id=j.customer_id WHERE j.id=$1",
    [job.id],
  );
  const h = head.rows[0];
  if (!h) throw new DomainCommandError("JOB_NOT_FOUND");
  const visits = await c.query<{
    kind: string;
    status: string;
    scheduled_start: Date;
    scheduled_end: Date;
    outcome_note: string | null;
    operational_note: string | null;
  }>(
    "SELECT id,version,kind,status,scheduled_start,scheduled_end,outcome_note,operational_note FROM app.visits WHERE job_id=$1 ORDER BY scheduled_start,id LIMIT 1001",
    [job.id],
  );
  const items = await c.query<{
    label: string;
    required: boolean;
    done: boolean;
    note: string | null;
  }>(
    "SELECT id,version,label,required,done,note FROM app.checklist_items WHERE job_id=$1 ORDER BY position,id LIMIT 1001",
    [job.id],
  );
  const materials = await c.query<{
    description: string;
    quantity: string;
    unit: string;
    voided_at: Date | null;
  }>(
    "SELECT id,version,description,quantity::text,unit,voided_at FROM app.material_usages WHERE job_id=$1 ORDER BY used_at,id LIMIT 1001",
    [job.id],
  );
  if (
    [visits, items, materials].some((r) => r.rows.length > 1000) ||
    visits.rows.length * 3 + items.rows.length + materials.rows.length + 9 >
      2000
  )
    throw new DomainCommandError("JOB_PDF_CONTENT_LIMIT");
  const attachments = await c.query<{ id: string; status: string }>(
    "SELECT o.id,o.version,o.status FROM app.stored_objects o JOIN (SELECT organization_id,stored_object_id,job_id FROM app.job_attachments UNION ALL SELECT a.organization_id,a.stored_object_id,v.job_id FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE a.job_id=$1 ORDER BY o.id",
    [job.id],
  );
  const date = (d: Date) => d.toLocaleString("pt-BR", { timeZone: h.timezone });
  return {
    templateVersion: "job-v1",
    jobId: job.id,
    jobVersion: job.version,
    sourceRevision: hashCommandRequest(
      JSON.stringify([
        head.rows,
        visits.rows,
        items.rows,
        materials.rows,
        attachments.rows,
      ]),
    ).toString("hex"),
    issuedAt,
    organizationName: h.organization_name,
    publicNumber: job.public_number,
    lines: [
      job.title,
      `Cliente: ${h.customer_name}`,
      `Situação: ${job.status}`,
      `Emitido: ${date(new Date(issuedAt))} (${h.timezone})`,
      job.address_snapshot ?? "",
      job.description,
      ...(h.completed_at
        ? [
            `Concluído: ${date(h.completed_at)}`,
            `Entrega: ${h.delivery_note ?? ""}`,
          ]
        : []),
      ...visits.rows.flatMap((v, i) => [
        `Visita ${i + 1} (${v.kind}): ${v.status} / ${date(v.scheduled_start)} — ${date(v.scheduled_end)}`,
        v.outcome_note ?? "",
        v.operational_note ?? "",
      ]),
      ...items.rows.map(
        (i) =>
          `${i.done ? "Feito" : "Pendente"}${i.required ? " (obrigatório)" : ""}: ${i.label}\n${i.note ?? ""}`,
      ),
      ...materials.rows.map(
        (m) =>
          `Material${m.voided_at ? " (anulado)" : ""}: ${m.quantity} ${m.unit} — ${m.description}`,
      ),
      "Documento operacional. Valores comerciais e custos não integram esta ordem de serviço.",
    ],
  };
}
export async function generateJobPdfRequest(
  pool: Pool,
  input: FieldIdentity & { jobId: string; expectedVersion: string },
): Promise<FieldResult> {
  fieldId(input.jobId);
  fieldId(input.clientOperationId);
  fieldId(input.correlationId);
  const issuedAt = new Date().toISOString();
  const source = await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "GenerateJobPdf",
    },
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      if (!["OWNER", "MANAGER"].includes(await fieldRole(c)))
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
        if (
          !prior.request_hash.equals(
            hashCommandRequest({
              command: "GenerateJobPdf",
              jobId: input.jobId,
              expectedVersion: input.expectedVersion,
            }),
          )
        )
          throw new DomainCommandError("IDEMPOTENCY_HASH_MISMATCH");
        const [entityId, jobId] = prior.result_ids;
        if (!entityId || !jobId)
          throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
        return { result: { entityId, jobId, replayed: true } };
      }
      // No render/network while this short read transaction holds locks.
      const job = await lockJob(c, input.jobId);
      checkVersion(job.version, input.expectedVersion);
      return { snapshot: await snapshot(c, job, issuedAt) };
    },
  );
  if ("result" in source && source.result) return source.result;
  if (!("snapshot" in source) || !source.snapshot)
    throw new DomainCommandError("INVALID_COMMAND_RECEIPT");
  const captured = source.snapshot;
  const hash = hashCommandRequest(captured),
    generated = await generateJobPdf(captured, hash);
  return fieldCommand(
    pool,
    input,
    "GenerateJobPdf",
    { jobId: input.jobId, expectedVersion: input.expectedVersion },
    async (c) => {
      const job = await lockJob(c, input.jobId);
      checkVersion(job.version, input.expectedVersion);
      if (!hashCommandRequest(await snapshot(c, job, issuedAt)).equals(hash))
        throw new DomainCommandError("JOB_DOCUMENT_CHANGED");
      const objectId = await reserveFieldObject(c, input, {
        jobId: job.id,
        visitId: null,
        mime: "application/pdf",
        bytes: String(generated.bytes.length),
        purpose: "PDF",
        replacementOfId: null,
      });
      await enqueueEffect(c, {
        organizationId: input.organizationId,
        messageType: "JOB_PDF",
        payloadVersion: 1,
        payload: {
          jobId: job.id,
          objectId,
          snapshot: captured,
          snapshotSha256: hash.toString("hex"),
        },
        idempotencyKey: input.clientOperationId,
        correlationId: input.correlationId,
        clientOperationId: input.clientOperationId,
      });
      return {
        entityId: objectId,
        jobId: job.id,
        kind: "stored_object",
        after: {
          status: "PENDING",
          intendedUse: "JOB_PDF",
          snapshotSha256: hash.toString("hex"),
          templateVersion: "job-v1",
        },
      };
    },
  );
}
