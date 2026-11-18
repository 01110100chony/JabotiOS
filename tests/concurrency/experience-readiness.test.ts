import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { fieldFixture, fieldIdentity } from "../support/field";
import {
  createJob,
  instantiateChecklist,
  prepareJob,
} from "../../src/server/execution/field-commands";
import { startJob } from "../../src/server/execution/field-lifecycle";
import {
  completeChecklistItem,
  undoChecklistItem,
  completeJob,
} from "../../src/server/execution/field-completion";
import { jobChecklist } from "../../src/server/execution/field-queries";
import {
  fieldReadiness,
  readFieldReadiness,
} from "../../src/server/execution/field-readiness";
import { withTransactionContext } from "../../src/server/db/transaction-context";

const pool = runtimePool("user", 4);
afterAll(() => pool.end());
test("EXP an advisory repeatable-read snapshot cannot authorize completion after another connection reopens checklist", async () => {
  const f = await fieldFixture(pool);
  const job = await createJob(pool, {
    ...fieldIdentity(f),
    customerId: f.customerId,
    title: "Conferência remota",
    evidenceRequiredCount: 0,
  });
  await instantiateChecklist(pool, {
    ...fieldIdentity(f),
    jobId: job.jobId,
    expectedVersion: "1",
    templateVersion: "exp-1",
    items: [{ position: 1, label: "Conferir entrega", required: true }],
  });
  const [item] = await jobChecklist(pool, {
    ...fieldIdentity(f),
    jobId: job.jobId,
  });
  if (!item) throw Error("CHECKLIST_FIXTURE_MISSING");
  await prepareJob(pool, {
    ...fieldIdentity(f),
    jobId: job.jobId,
    expectedVersion: "1",
    noVisitExceptionReason: "Atendimento remoto reconhecido",
  });
  await startJob(pool, {
    ...fieldIdentity(f),
    jobId: job.jobId,
    expectedVersion: "2",
  });
  await completeChecklistItem(pool, {
    ...fieldIdentity(f),
    checklistItemId: item.id,
    expectedVersion: "1",
  });
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: f.userId,
      commandName: "JobCompletionPrerequisites",
    },
    async (c) => {
      expect((await readFieldReadiness(c, job.jobId))?.pending_checklist).toBe(
        "0",
      );
      const first = (
        await c.query<{ pid: number }>("SELECT pg_backend_pid() pid")
      ).rows[0]?.pid;
      const second = (
        await pool.query<{ pid: number }>("SELECT pg_backend_pid() pid")
      ).rows[0]?.pid;
      expect(first).not.toBe(second);
      await undoChecklistItem(pool, {
        ...fieldIdentity(f),
        checklistItemId: item.id,
        expectedVersion: "2",
        note: "Conferência refeita por outra sessão",
      });
      expect((await readFieldReadiness(c, job.jobId))?.pending_checklist).toBe(
        "0",
      );
    },
    "REPEATABLE_READ_READ_ONLY",
  );
  expect(
    (await fieldReadiness(pool, { ...fieldIdentity(f), jobId: job.jobId }))
      ?.pending_checklist,
  ).toBe("1");
  await expect(
    completeJob(pool, {
      ...fieldIdentity(f),
      jobId: job.jobId,
      expectedVersion: "3",
      deliveryAcknowledged: true,
      deliveryNote: "Entrega",
    }),
  ).rejects.toThrow("REQUIRED_CHECKLIST_PENDING");
  expect(
    (await fieldReadiness(pool, { ...fieldIdentity(f), jobId: job.jobId }))
      ?.status,
  ).toBe("IN_PROGRESS");
});
