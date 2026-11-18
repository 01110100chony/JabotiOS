import "server-only";
import type { Pool, PoolClient } from "pg";
import { DomainCommandError } from "../access/organization-commands";
import { withTransactionContext } from "../db/transaction-context";
import { fieldId } from "./field-commands";
import type { FieldQuery } from "./field-queries";

export type FieldReadiness = {
  status: string;
  version: string;
  evidence_required_count: number;
  no_visit_exception_reason: string | null;
  open_visits: string;
  completed_visits: string;
  pending_checklist: string;
  ready_evidence: string;
  preparing_evidence: string;
};

/** Management-only advisory snapshot. CompleteJob always revalidates under its lock. */
export async function readFieldReadiness(
  c: PoolClient,
  jobId: string,
): Promise<FieldReadiness | null> {
  const allowed = await c.query<{ allowed: boolean }>(
    "SELECT app_private.field_management() AND app_private.organization_is_operational() AS allowed",
  );
  if (!allowed.rows[0]?.allowed) throw new DomainCommandError("FORBIDDEN");
  return (
    (
      await c.query<FieldReadiness>(
        `WITH evidence AS (
      SELECT o.status,o.expires_at FROM app.stored_objects o
      JOIN (SELECT organization_id,stored_object_id,job_id,purpose FROM app.job_attachments
        UNION ALL SELECT a.organization_id,a.stored_object_id,v.job_id,a.purpose
        FROM app.visit_attachments a JOIN app.visits v ON v.organization_id=a.organization_id AND v.id=a.visit_id) a
        ON a.organization_id=o.organization_id AND a.stored_object_id=o.id
      WHERE a.job_id=$1 AND a.purpose='EVIDENCE' AND o.intended_use='OPERATIONAL_EVIDENCE'
        AND o.visibility='ASSIGNED_OPERATIONAL'
    ) SELECT j.status,j.version,j.evidence_required_count,j.no_visit_exception_reason,
      (SELECT count(*)::text FROM app.visits v WHERE v.job_id=j.id AND v.status NOT IN ('COMPLETED','CANCELLED','NO_SHOW')) AS open_visits,
      (SELECT count(*)::text FROM app.visits v WHERE v.job_id=j.id AND v.status='COMPLETED') AS completed_visits,
      (SELECT count(*)::text FROM app.checklist_items i WHERE i.job_id=j.id AND i.required AND NOT i.done) AS pending_checklist,
      (SELECT count(*)::text FROM evidence WHERE status='READY') AS ready_evidence,
      (SELECT count(*)::text FROM evidence WHERE status='PENDING' AND expires_at>transaction_timestamp()) AS preparing_evidence
    FROM app.jobs j WHERE j.id=$1`,
        [jobId],
      )
    ).rows[0] ?? null
  );
}

export async function fieldReadiness(
  pool: Pool,
  input: FieldQuery & { jobId: string },
) {
  fieldId(input.jobId);
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: input.organizationId,
      userId: input.verifiedUserId,
      commandName: "JobCompletionPrerequisites",
    },
    async (c) => {
      await c.query("SET LOCAL statement_timeout='8s'");
      return readFieldReadiness(c, input.jobId);
    },
    "REPEATABLE_READ_READ_ONLY",
  );
}
