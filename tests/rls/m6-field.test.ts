import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { fieldFixture, fieldIdentity, fieldMember } from "../support/field";
import { runTestSql } from "../support/postgres";
import {
  assignJob,
  assignVisit,
  scheduleVisit,
  createJob,
  instantiateChecklist,
} from "../../src/server/execution/field-commands";
import {
  jobDetail,
  assignedVisits,
  jobChecklist,
} from "../../src/server/execution/field-queries";
import {
  assignedCustomerContext,
  customerSearch,
} from "../../src/server/customers-sales/crm-queries";
import {
  reserveFieldUpload,
  fieldObjectMetadata,
  rejectFieldUpload,
} from "../../src/server/execution/field-files";
import {
  setTransactionContext,
  withTransactionContext,
} from "../../src/server/db/transaction-context";
const pool = runtimePool("user", 1),
  pub = runtimePool("public"),
  system = runtimePool("system");
let a: Awaited<ReturnType<typeof fieldFixture>>,
  b: typeof a,
  w: ReturnType<typeof fieldMember>;
const ctx = (userId = a.userId) => ({
  mode: "USER" as const,
  organizationId: a.organizationId,
  userId,
  commandName: "JobDetail",
});
beforeAll(async () => {
  a = await fieldFixture(pool);
  b = await fieldFixture(pool);
  w = fieldMember(a.organizationId);
  await assignVisit(pool, {
    ...fieldIdentity(a),
    visitId: a.visitId,
    membershipId: w.membershipId,
    expectedVersion: "1",
  });
});
afterAll(async () => {
  await Promise.all([pool.end(), pub.end(), system.end()]);
});
test("new table prefix is FORCE RLS, actual runtime isolated A/B and missing context", async () => {
  for (const t of [
    "jobs",
    "visits",
    "job_assignments",
    "visit_assignments",
    "checklist_items",
    "material_usages",
    "job_attachments",
    "visit_attachments",
  ]) {
    expect((await pool.query(`SELECT id FROM app.${t}`)).rowCount).toBe(0);
    expect(
      runTestSql(
        `SELECT relrowsecurity AND relforcerowsecurity AND relowner='app_migrator'::regrole FROM pg_class WHERE oid='app.${t}'::regclass`,
      ),
    ).toBe("t");
  }
  expect(
    await jobDetail(pool, { ...fieldIdentity(a), jobId: b.jobId }),
  ).toBeNull();
  expect(
    await jobDetail(pool, {
      ...fieldIdentity(a),
      organizationId: b.organizationId,
      jobId: b.jobId,
    }),
  ).toBeNull();
  const m = fieldMember(a.organizationId, "MANAGER");
  expect(
    (
      await jobDetail(pool, {
        ...fieldIdentity(a),
        verifiedUserId: m.userId,
        jobId: a.jobId,
      })
    )?.id,
  ).toBe(a.jobId);
});
test("invalid/empty context, spoofed mode, reuse, savepoint and rollback fail closed", async () => {
  const c = await pool.connect();
  try {
    for (const value of ["", "broken", b.organizationId]) {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.mode','USER',true),set_config('app.organization_id',$1,true),set_config('app.user_id',$2,true),set_config('app.command_name','JobDetail',true)",
        [value, a.userId],
      );
      expect((await c.query("SELECT id FROM app.jobs")).rowCount).toBe(0);
      await c.query("ROLLBACK");
    }
    await c.query("BEGIN");
    await setTransactionContext(c, ctx());
    expect((await c.query("SELECT id FROM app.jobs")).rowCount).toBe(1);
    await c.query("SAVEPOINT scope");
    await c.query("SELECT set_config('app.organization_id',$1,true)", [
      b.organizationId,
    ]);
    expect((await c.query("SELECT id FROM app.jobs")).rowCount).toBe(0);
    await c.query("ROLLBACK TO SAVEPOINT scope");
    expect((await c.query("SELECT id FROM app.jobs")).rowCount).toBe(1);
    await c.query("ROLLBACK");
    expect((await c.query("SELECT id FROM app.jobs")).rowCount).toBe(0);
    await c.query("BEGIN");
    await c.query(
      "SELECT set_config('app.mode','PUBLIC_CAPABILITY',true),set_config('app.organization_id',$1,true),set_config('app.command_name','JobDetail',true)",
      [a.organizationId],
    );
    expect((await c.query("SELECT id FROM app.jobs")).rowCount).toBe(0);
    await c.query("ROLLBACK");
  } finally {
    c.release();
  }
  expect((await pool.query("SELECT id FROM app.jobs")).rowCount).toBe(0);
});
test("visit-only worker gets minimal customer context but no broad CRM or sibling checklist", async () => {
  const q = { organizationId: a.organizationId, verifiedUserId: w.userId };
  expect((await assignedCustomerContext(pool, q, a.customerId))?.id).toBe(
    a.customerId,
  );
  expect(await customerSearch(pool, q, {})).toEqual({ items: [], total: 0 });
  const v = await scheduleVisit(pool, {
    ...fieldIdentity(a),
    jobId: a.jobId,
    expectedVersion: "1",
    scheduledStart: "2026-10-20T10:00:00Z",
    scheduledEnd: "2026-10-20T11:00:00Z",
  });
  await instantiateChecklist(pool, {
    ...fieldIdentity(a),
    jobId: a.jobId,
    expectedVersion: "1",
    templateVersion: "v1",
    items: [
      { position: 1, label: "General", required: true },
      { position: 2, label: "Own", required: true, visitId: a.visitId },
      { position: 3, label: "Sibling", required: true, visitId: v.entityId },
    ],
  });
  expect(
    (await assignedVisits(pool, { ...q, jobId: a.jobId })).map((x) => x.id),
  ).toEqual([a.visitId]);
  expect(
    (await jobChecklist(pool, { ...q, jobId: a.jobId })).map((x) => x.label),
  ).toEqual(["Own"]);
  await expect(
    assignJob(pool, {
      ...fieldIdentity({ ...a, userId: w.userId }),
      jobId: a.jobId,
      expectedVersion: "1",
      membershipId: w.membershipId,
    }),
  ).rejects.toThrow("FORBIDDEN");
});
test("suspension removes assignment-derived rows and file access at next transaction", async () => {
  const other = fieldMember(a.organizationId);
  await assignJob(pool, {
    ...fieldIdentity(a),
    jobId: a.jobId,
    expectedVersion: "1",
    membershipId: other.membershipId,
  });
  const identity = fieldIdentity({ ...a, userId: other.userId }),
    upload = await reserveFieldUpload(pool, {
      ...identity,
      jobId: a.jobId,
      expectedVersion: "1",
      declaredMime: "image/png",
      reservedBytes: "1024",
      purpose: "EVIDENCE",
    });
  expect(
    (
      await fieldObjectMetadata(pool, {
        ...identity,
        objectId: upload.entityId,
      })
    ).id,
  ).toBe(upload.entityId);
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${other.membershipId}'`,
  );
  expect(await jobDetail(pool, { ...identity, jobId: a.jobId })).toBeNull();
  await expect(
    fieldObjectMetadata(pool, { ...identity, objectId: upload.entityId }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
});
test("tenant FK and wrong-job visit references are rejected with actual runtime", async () => {
  await expect(
    withTransactionContext(
      pool,
      { ...ctx(), commandName: "InstantiateChecklist" },
      (c) =>
        c.query(
          "INSERT INTO app.checklist_items(id,organization_id,provenance_source,correlation_id,client_operation_id,job_id,visit_id,position,label,required,template_version) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,20,'Bad',true,'v1')",
          [
            randomUUID(),
            a.organizationId,
            randomUUID(),
            randomUUID(),
            a.jobId,
            b.visitId,
          ],
        ),
    ),
  ).rejects.toThrow("foreign key");
  const localJob = await createJob(pool, {
    ...fieldIdentity(a),
    customerId: a.customerId,
    title: "Different job in the same tenant",
    addressSnapshot: "Rua 20",
  });
  const local = await scheduleVisit(pool, {
    ...fieldIdentity(a),
    jobId: localJob.jobId,
    expectedVersion: "1",
    scheduledStart: "2026-10-22T10:00:00Z",
    scheduledEnd: "2026-10-22T11:00:00Z",
  });
  await expect(
    withTransactionContext(
      pool,
      { ...ctx(), commandName: "InstantiateChecklist" },
      (c) =>
        c.query(
          "INSERT INTO app.checklist_items(id,organization_id,provenance_source,correlation_id,client_operation_id,job_id,visit_id,position,label,required,template_version) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,21,'Bad',true,'v1')",
          [
            randomUUID(),
            a.organizationId,
            randomUUID(),
            randomUUID(),
            a.jobId,
            local.entityId,
          ],
        ),
    ),
  ).rejects.toThrow();
});
test("public/system cannot use Field grants and worker retention helper exposes no policy rows", async () => {
  await expect(pub.query("SELECT id FROM app.jobs")).rejects.toThrow(
    "permission denied",
  );
  await expect(system.query("SELECT id FROM app.jobs")).rejects.toThrow(
    "permission denied",
  );
  await withTransactionContext(pool, ctx(w.userId), async (c) => {
    expect(
      (await c.query("SELECT id FROM app.retention_policies")).rowCount,
    ).toBe(0);
    expect(
      (
        await c.query(
          "SELECT app_private.field_retention_policy('AUDIT') AS id",
        )
      ).rows[0]?.id,
    ).toBeTruthy();
    expect(
      (
        await c.query(
          "SELECT app_private.field_retention_policy('UNKNOWN') AS id",
        )
      ).rows[0]?.id,
    ).toBeNull();
  });
});

test("assigned worker cannot inspect or reject another uploader's pending reservation", async () => {
  const f = await fieldFixture(pool),
    worker = fieldMember(f.organizationId);
  await assignVisit(pool, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    membershipId: worker.membershipId,
    expectedVersion: "1",
  });
  const reserved = await reserveFieldUpload(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    visitId: f.visitId,
    expectedVersion: "1",
    declaredMime: "image/png",
    reservedBytes: "100",
    purpose: "EVIDENCE",
  });
  const workerIdentity = { ...fieldIdentity(f), verifiedUserId: worker.userId };
  await expect(
    fieldObjectMetadata(pool, {
      ...workerIdentity,
      objectId: reserved.entityId,
    }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
  await expect(
    rejectFieldUpload(pool, {
      ...workerIdentity,
      objectId: reserved.entityId,
      expectedVersion: "1",
      reason: "Not mine",
    }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
  const own = await reserveFieldUpload(pool, {
    ...workerIdentity,
    jobId: f.jobId,
    visitId: f.visitId,
    expectedVersion: "1",
    declaredMime: "image/png",
    reservedBytes: "100",
    purpose: "EVIDENCE",
  });
  await rejectFieldUpload(pool, {
    ...workerIdentity,
    clientOperationId: randomUUID(),
    objectId: own.entityId,
    expectedVersion: "1",
    reason: "Own abandoned upload",
  });
  expect(
    (
      await fieldObjectMetadata(pool, {
        ...fieldIdentity(f),
        objectId: reserved.entityId,
      })
    ).status,
  ).toBe("PENDING");
});
