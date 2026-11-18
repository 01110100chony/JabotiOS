import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { fieldFixture, fieldIdentity, fieldMember } from "../support/field";
import { runTestSql } from "../support/postgres";
import {
  createJob,
  prepareJob,
  scheduleVisit,
  assignJob,
  assignVisit,
  instantiateChecklist,
  revokeVisitAssignment,
} from "../../src/server/execution/field-commands";
import {
  jobDetail,
  assignedVisits,
  jobChecklist,
  jobTeam,
} from "../../src/server/execution/field-queries";
import {
  reserveFieldUpload,
  fieldObjectMetadata,
  attachReservedFieldObject,
} from "../../src/server/execution/field-files";
const pool = runtimePool("user", 8);
let f: Awaited<ReturnType<typeof fieldFixture>>;
beforeAll(async () => {
  f = await fieldFixture(pool);
});
afterAll(() => pool.end());
test("same-operation concurrent creation replays one job and hash mismatch has no second effect", async () => {
  const input = {
    ...fieldIdentity(f),
    customerId: f.customerId,
    title: "Concurrent job",
    addressSnapshot: "Rua 1",
  };
  const r = await Promise.all([createJob(pool, input), createJob(pool, input)]);
  expect(r[0].jobId).toBe(r[1].jobId);
  expect(r.map((x) => x.replayed).sort()).toEqual([false, true]);
  await expect(createJob(pool, { ...input, title: "Changed" })).rejects.toThrow(
    "IDEMPOTENCY_HASH_MISMATCH",
  );
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${input.clientOperationId}'`,
    ),
  ).toBe("1");
});
test("parallel schedules serialize FIRST selection, and checklist definition seals at READY", async () => {
  const job = await createJob(pool, {
    ...fieldIdentity(f),
    customerId: f.customerId,
    title: "FIRST race",
    addressSnapshot: "Rua",
  });
  const inputs = [0, 1].map(() => ({
    ...fieldIdentity(f),
    jobId: job.jobId,
    expectedVersion: "1",
    scheduledStart: "2026-10-18T12:00:00Z",
    scheduledEnd: "2026-10-18T13:00:00Z",
  }));
  await Promise.all(inputs.map((i) => scheduleVisit(pool, i)));
  const rows = await assignedVisits(pool, {
    ...fieldIdentity(f),
    jobId: job.jobId,
  });
  expect(rows.map((v) => v.kind).sort()).toEqual(["FIRST", "RETURN"]);
  await instantiateChecklist(pool, {
    ...fieldIdentity(f),
    jobId: job.jobId,
    expectedVersion: "1",
    templateVersion: "v1",
    items: [{ position: 1, label: "Definição histórica", required: true }],
  });
  await prepareJob(pool, {
    ...fieldIdentity(f),
    jobId: job.jobId,
    expectedVersion: "1",
  });
  await expect(
    instantiateChecklist(pool, {
      ...fieldIdentity(f),
      jobId: job.jobId,
      expectedVersion: "2",
      templateVersion: "v2",
      items: [{ position: 2, label: "Outra", required: false }],
    }),
  ).rejects.toThrow("CHECKLIST_DEFINITION_SEALED");
  expect(
    (await jobChecklist(pool, { ...fieldIdentity(f), jobId: job.jobId }))[0]
      ?.template_version,
  ).toBe("v1");
});
test("job assignment sees all visits, visit-only sees only its child and no job checklist or sibling object", async () => {
  const w = fieldMember(f.organizationId),
    whole = fieldMember(f.organizationId),
    base = { ...fieldIdentity(f), jobId: f.jobId, expectedVersion: "1" };
  const other = await scheduleVisit(pool, {
    ...base,
    scheduledStart: "2026-10-19T12:00:00Z",
    scheduledEnd: "2026-10-19T13:00:00Z",
  });
  await instantiateChecklist(pool, {
    ...base,
    templateVersion: "v1",
    items: [
      { position: 1, label: "Geral", required: true },
      { position: 2, label: "Visita", required: true, visitId: f.visitId },
      { position: 3, label: "Outra", required: true, visitId: other.entityId },
    ],
  });
  const assignment = await assignVisit(pool, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    membershipId: w.membershipId,
    expectedVersion: "1",
  });
  await assignJob(pool, { ...base, membershipId: whole.membershipId });
  const query = {
    organizationId: f.organizationId,
    verifiedUserId: w.userId,
    jobId: f.jobId,
  };
  expect((await jobDetail(pool, query))?.id).toBe(f.jobId);
  expect((await assignedVisits(pool, query)).map((v) => v.id)).toEqual([
    f.visitId,
  ]);
  expect((await jobChecklist(pool, query)).map((v) => v.label)).toEqual([
    "Visita",
  ]);
  expect(await jobTeam(pool, query)).toEqual([]);
  expect(
    (await assignedVisits(pool, { ...query, verifiedUserId: whole.userId }))
      .length,
  ).toBe(2);
  const upload = await reserveFieldUpload(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    visitId: other.entityId,
    expectedVersion: "1",
    declaredMime: "image/png",
    reservedBytes: "1024",
    purpose: "EVIDENCE",
  });
  await expect(
    fieldObjectMetadata(pool, { ...query, objectId: upload.entityId }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
  await expect(
    reserveFieldUpload(pool, {
      ...fieldIdentity({ ...f, userId: w.userId }),
      jobId: f.jobId,
      expectedVersion: "1",
      declaredMime: "image/png",
      reservedBytes: "1024",
      purpose: "EVIDENCE",
    }),
  ).rejects.toThrow("FORBIDDEN");
  await revokeVisitAssignment(pool, {
    ...fieldIdentity(f),
    assignmentId: assignment.entityId,
    expectedVersion: "1",
  });
  expect(await jobDetail(pool, query)).toBeNull();
});
test("worker can reserve exact visit evidence; object cannot be linked into another parent", async () => {
  const w = fieldMember(f.organizationId);
  await assignVisit(pool, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    membershipId: w.membershipId,
    expectedVersion: "1",
  });
  const i = fieldIdentity({ ...f, userId: w.userId }),
    r = await reserveFieldUpload(pool, {
      ...i,
      jobId: f.jobId,
      visitId: f.visitId,
      expectedVersion: "1",
      declaredMime: "image/png",
      reservedBytes: "1024",
      purpose: "EVIDENCE",
    });
  expect(
    (await fieldObjectMetadata(pool, { ...i, objectId: r.entityId })).visit_id,
  ).toBe(f.visitId);
  await expect(
    attachReservedFieldObject(pool, {
      ...fieldIdentity(f),
      objectId: r.entityId,
      jobId: f.jobId,
      purpose: "EVIDENCE",
    }),
  ).rejects.toThrow("OBJECT_ALREADY_ATTACHED");
});
test("stale preparation and invalid child FK roll back domain, audit and receipt atomically", async () => {
  await expect(
    prepareJob(pool, {
      ...fieldIdentity(f),
      jobId: f.jobId,
      expectedVersion: "999",
    }),
  ).rejects.toThrow("STALE_VERSION");
  const i = fieldIdentity(f);
  await expect(
    instantiateChecklist(pool, {
      ...i,
      jobId: f.jobId,
      expectedVersion: "1",
      templateVersion: "v1",
      items: [
        {
          position: 10,
          label: "Rollback",
          required: true,
          visitId: randomUUID(),
        },
      ],
    }),
  ).rejects.toThrow();
  expect(
    runTestSql(
      `SELECT (SELECT count(*) FROM app.checklist_items WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.audit_events WHERE client_operation_id='${i.clientOperationId}')+(SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${i.clientOperationId}')`,
    ),
  ).toBe("0");
});
test("50-object cap includes hidden sibling links; racing final reservations have one effect", async () => {
  const local = await fieldFixture(pool),
    w = fieldMember(local.organizationId);
  await assignVisit(pool, {
    ...fieldIdentity(local),
    visitId: local.visitId,
    membershipId: w.membershipId,
    expectedVersion: "1",
  });
  for (let n = 0; n < 49; n++)
    await reserveFieldUpload(pool, {
      ...fieldIdentity(local),
      jobId: local.jobId,
      expectedVersion: "1",
      declaredMime: "image/png",
      reservedBytes: "1",
      purpose: "EVIDENCE",
    });
  const inputs = [0, 1].map(() => ({
    ...fieldIdentity({ ...local, userId: w.userId }),
    jobId: local.jobId,
    visitId: local.visitId,
    expectedVersion: "1",
    declaredMime: "image/png" as const,
    reservedBytes: "1",
    purpose: "EVIDENCE" as const,
  }));
  const results = await Promise.allSettled(
    inputs.map((i) => reserveFieldUpload(pool, i)),
  );
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(
    results
      .filter((x) => x.status === "rejected")
      .map((x) => (x.reason instanceof Error ? x.reason.message : "unknown")),
  ).toEqual(["JOB_ATTACHMENT_LIMIT"]);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.job_attachments WHERE job_id='${local.jobId}'`,
    ),
  ).toBe("49");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.visit_attachments WHERE visit_id='${local.visitId}'`,
    ),
  ).toBe("1");
}, 40000);
