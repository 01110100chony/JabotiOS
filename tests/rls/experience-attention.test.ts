import { afterAll, expect, test } from "vitest";
import { runtimePool, outboxFixture } from "../support/outbox";
import {
  fieldFixture,
  fieldIdentity as id,
  fieldMember,
} from "../support/field";
import { runTestSql } from "../support/postgres";
import {
  attentionOverview,
  attentionList,
} from "../../src/server/execution/attention-queries";
import {
  createJob,
  prepareJob,
  scheduleVisit,
  assignVisit,
  instantiateChecklist,
} from "../../src/server/execution/field-commands";
import {
  startJob,
  startVisit,
  completeVisit,
  markNoShow,
} from "../../src/server/execution/field-lifecycle";
const pool = runtimePool("user", 2);
afterAll(() => pool.end());

test("EXP attention distinguishes absent operational data from records without an eligible situation", async () => {
  const empty = await outboxFixture(pool);
  const emptyResult = await attentionOverview(pool, id(empty));
  expect(emptyResult.hasOperationalData).toBe(false);
  expect(emptyResult.groups.map((g) => g.kind)).toEqual([
    "recurrence",
    "acceptance",
    "field",
    "partial",
  ]);
  expect(emptyResult.groups.every((g) => g.items.length === 0)).toBe(true);
  const draft = await fieldFixture(pool);
  const draftResult = await attentionOverview(pool, id(draft));
  expect(draftResult.hasOperationalData).toBe(true);
  expect(draftResult.groups.every((g) => g.items.length === 0)).toBe(true);
});

test("EXP Field attention starts only after relevant visits close, preserving causes and future-work distinction", async () => {
  const f = await fieldFixture(pool);
  await instantiateChecklist(pool, {
    ...id(f),
    jobId: f.jobId,
    expectedVersion: "1",
    templateVersion: "exp-2",
    items: [{ position: 1, label: "Obrigatório", required: true }],
  });
  await prepareJob(pool, { ...id(f), jobId: f.jobId, expectedVersion: "1" });
  await startJob(pool, { ...id(f), jobId: f.jobId, expectedVersion: "2" });
  expect(
    (await attentionList(pool, { ...id(f), kind: "field" })).items,
  ).toEqual([]);
  await startVisit(pool, {
    ...id(f),
    visitId: f.visitId,
    expectedVersion: "1",
  });
  await completeVisit(pool, {
    ...id(f),
    visitId: f.visitId,
    expectedVersion: "2",
    outcomeNote: "Atendimento realizado",
  });
  const [row] = (await attentionList(pool, { ...id(f), kind: "field" })).items;
  expect(row?.id).toBe(f.jobId);
  expect(row?.reason).toContain("checklist");
  expect(row?.reason).toContain("evidências");
  expect(row?.reason).not.toMatch(/atrasad/iu);
  await scheduleVisit(pool, {
    ...id(f),
    jobId: f.jobId,
    expectedVersion: "3",
    scheduledStart: "2027-01-15T10:00:00Z",
    scheduledEnd: "2027-01-15T11:00:00Z",
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "field" })).items,
  ).toEqual([]);
});

test("EXP no-show without performed service is not a closing task", async () => {
  const f = await fieldFixture(pool);
  await prepareJob(pool, { ...id(f), jobId: f.jobId, expectedVersion: "1" });
  await startJob(pool, { ...id(f), jobId: f.jobId, expectedVersion: "2" });
  await markNoShow(pool, {
    ...id(f),
    visitId: f.visitId,
    expectedVersion: "1",
    reason: "Cliente ausente",
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "field" })).items,
  ).toEqual([]);
});

test("EXP visit-only worker attention contains only own active checklist and denies management situation kinds", async () => {
  const f = await fieldFixture(pool),
    worker = fieldMember(f.organizationId);
  const sibling = await scheduleVisit(pool, {
    ...id(f),
    jobId: f.jobId,
    expectedVersion: "1",
    scheduledStart: "2027-01-20T10:00:00Z",
    scheduledEnd: "2027-01-20T11:00:00Z",
  });
  await instantiateChecklist(pool, {
    ...id(f),
    jobId: f.jobId,
    expectedVersion: "1",
    templateVersion: "exp-2",
    items: [
      { position: 1, label: "SEGREDO geral", required: true },
      {
        position: 2,
        label: "Item autorizado",
        required: true,
        visitId: f.visitId,
      },
      {
        position: 3,
        label: "SEGREDO visita irmã",
        required: true,
        visitId: sibling.entityId,
      },
    ],
  });
  await assignVisit(pool, {
    ...id(f),
    visitId: f.visitId,
    expectedVersion: "1",
    membershipId: worker.membershipId,
  });
  await prepareJob(pool, { ...id(f), jobId: f.jobId, expectedVersion: "1" });
  await startJob(pool, { ...id(f), jobId: f.jobId, expectedVersion: "2" });
  await startVisit(pool, {
    ...id(f),
    visitId: f.visitId,
    expectedVersion: "1",
  });
  const q = id({ ...f, userId: worker.userId }),
    result = await attentionOverview(pool, q);
  expect(result.groups.map((g) => g.kind)).toEqual(["checklist", "rework"]);
  expect(result.groups[0]?.items).toHaveLength(1);
  expect(result.groups[0]?.items[0]?.reason).toMatch(/^1 item/u);
  expect(JSON.stringify(result)).not.toContain("SEGREDO");
  await expect(
    attentionList(pool, { ...q, kind: "acceptance" }),
  ).rejects.toThrow("FORBIDDEN");
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${worker.membershipId}'`,
  );
  await expect(attentionOverview(pool, q)).rejects.toThrow("FORBIDDEN");
});

test("EXP attention keyset pagination stays exact beyond home and first page limits", async () => {
  const f = await fieldFixture(pool);
  for (let n = 0; n < 28; n++) {
    const job = await createJob(pool, {
      ...id(f),
      customerId: f.customerId,
      title: `Remoto ${n}`,
      evidenceRequiredCount: 0,
    });
    await prepareJob(pool, {
      ...id(f),
      jobId: job.jobId,
      expectedVersion: "1",
      noVisitExceptionReason: "Atendimento remoto combinado",
    });
    await startJob(pool, { ...id(f), jobId: job.jobId, expectedVersion: "2" });
  }
  const overview = await attentionOverview(pool, id(f));
  expect(overview.groups.find((g) => g.kind === "field")?.items).toHaveLength(
    3,
  );
  expect(overview.groups.find((g) => g.kind === "field")?.hasMore).toBe(true);
  const first = await attentionList(pool, { ...id(f), kind: "field" });
  expect(first.items).toHaveLength(25);
  if (!first.nextCursor) throw Error("CURSOR_MISSING");
  const second = await attentionList(pool, {
    ...id(f),
    kind: "field",
    cursor: first.nextCursor,
  });
  expect(second.items).toHaveLength(3);
  expect(second.hasMore).toBe(false);
  expect(new Set([...first.items, ...second.items].map((r) => r.id)).size).toBe(
    28,
  );
  await expect(
    attentionList(pool, { ...id(f), kind: "field", cursor: "not-a-cursor" }),
  ).rejects.toThrow("INVALID_ATTENTION_CURSOR");
  for (const at of [
    "2026-02-31T00:00:00.000000Z",
    "0000-01-01T00:00:00.000000Z",
  ]) {
    const cursor = Buffer.from(JSON.stringify({ at, id: f.jobId })).toString(
      "base64url",
    );
    await expect(
      attentionList(pool, { ...id(f), kind: "field", cursor }),
    ).rejects.toThrow("INVALID_ATTENTION_CURSOR");
  }
}, 60000);

test("EXP attention isolates tenant and rejects suspended/invalid organization authority on a reused connection", async () => {
  const a = await fieldFixture(pool),
    b = await fieldFixture(pool);
  await expect(
    attentionOverview(pool, { ...id(a), organizationId: b.organizationId }),
  ).rejects.toThrow("FORBIDDEN");
  await attentionOverview(pool, id(a));
  expect((await pool.query("SELECT id FROM app.jobs")).rowCount).toBe(0);
  expect(
    (await attentionOverview(pool, id(b))).groups.every(
      (g) => g.items.length === 0,
    ),
  ).toBe(true);
});
