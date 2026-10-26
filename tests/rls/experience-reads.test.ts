import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { fieldFixture, fieldIdentity, fieldMember } from "../support/field";
import { runTestSql } from "../support/postgres";
import { fieldReadiness } from "../../src/server/execution/field-readiness";
import {
  assignVisit,
  instantiateChecklist,
  prepareJob,
} from "../../src/server/execution/field-commands";
import { startJob } from "../../src/server/execution/field-lifecycle";
import { completeJob } from "../../src/server/execution/field-completion";

const pool = runtimePool("user", 1);
afterAll(() => pool.end());

test("EXP Field prerequisite snapshot exposes simultaneous causes without weakening CompleteJob", async () => {
  const f = await fieldFixture(pool);
  await instantiateChecklist(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "1",
    templateVersion: "exp-1",
    items: [{ position: 1, label: "Conferir instalação", required: true }],
  });
  await prepareJob(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "1",
  });
  await startJob(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "2",
  });
  const result = await fieldReadiness(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
  });
  expect(result).toMatchObject({
    status: "IN_PROGRESS",
    open_visits: "1",
    completed_visits: "0",
    pending_checklist: "1",
    ready_evidence: "0",
    preparing_evidence: "0",
    evidence_required_count: 1,
  });
  await expect(
    completeJob(pool, {
      ...fieldIdentity(f),
      jobId: f.jobId,
      expectedVersion: "3",
      deliveryAcknowledged: true,
      deliveryNote: "Conferência",
    }),
  ).rejects.toThrow("OPEN_VISITS");
  expect(
    (await fieldReadiness(pool, { ...fieldIdentity(f), jobId: f.jobId }))
      ?.status,
  ).toBe("IN_PROGRESS");
});

test("EXP prerequisite snapshot denies worker global counts even for an assigned visit", async () => {
  const f = await fieldFixture(pool),
    worker = fieldMember(f.organizationId);
  await assignVisit(pool, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    expectedVersion: "1",
    membershipId: worker.membershipId,
  });
  await expect(
    fieldReadiness(pool, {
      ...fieldIdentity({ ...f, userId: worker.userId }),
      jobId: f.jobId,
    }),
  ).rejects.toThrow("FORBIDDEN");
});

test("EXP prerequisite snapshot isolates tenants and cleans the reused runtime connection", async () => {
  const a = await fieldFixture(pool),
    b = await fieldFixture(pool);
  expect(
    await fieldReadiness(pool, { ...fieldIdentity(a), jobId: b.jobId }),
  ).toBeNull();
  await expect(
    fieldReadiness(pool, {
      ...fieldIdentity(a),
      organizationId: b.organizationId,
      jobId: b.jobId,
    }),
  ).rejects.toThrow();
  expect((await pool.query("SELECT id FROM app.jobs")).rowCount).toBe(0);
  expect(
    (await fieldReadiness(pool, { ...fieldIdentity(a), jobId: a.jobId }))
      ?.version,
  ).toBe("1");
  expect((await pool.query("SELECT id FROM app.jobs")).rowCount).toBe(0);
});

test("EXP management readiness reauthorizes suspension and uses the real non-owner runtime", async () => {
  const f = await fieldFixture(pool),
    manager = fieldMember(f.organizationId, "MANAGER");
  const input = {
    ...fieldIdentity({ ...f, userId: manager.userId }),
    jobId: f.jobId,
  };
  expect((await fieldReadiness(pool, input))?.status).toBe("DRAFT");
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${manager.membershipId}'`,
  );
  await expect(fieldReadiness(pool, input)).rejects.toThrow();
  const role = (
    await pool.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      "SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user",
    )
  ).rows[0];
  expect(role).toEqual({ rolsuper: false, rolbypassrls: false });
});
