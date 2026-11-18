import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, expect, test } from "vitest";
import { runtimePool, makeDue } from "../support/outbox";
import { setAdministrativeAccess } from "../../src/server/access/organization-commands";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { fieldFixture, fieldIdentity, fieldMember } from "../support/field";
import { runTestSql } from "../support/postgres";
import {
  prepareJob,
  assignVisit,
  instantiateChecklist,
  createJob,
} from "../../src/server/execution/field-commands";
import {
  startJob,
  startVisit,
  completeVisit,
  markNoShow,
} from "../../src/server/execution/field-lifecycle";
import {
  completeChecklistItem,
  undoChecklistItem,
  recordMaterialUsage,
  voidMaterialUsage,
  completeJob,
  cancelJob,
  createReturnJob,
} from "../../src/server/execution/field-completion";
import {
  reserveFieldUpload,
  finalizeFieldUpload,
} from "../../src/server/execution/field-files";
import {
  jobMaterials,
  authorizedAggregateAttachments,
} from "../../src/server/execution/field-queries";
import { generateJobPdfRequest } from "../../src/server/execution/field-pdf";
import { processJobPdf } from "../../src/server/files/job-pdf-delivery";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
import {
  claimOutbox,
  readClaimedOutbox,
  finalizeOutbox,
  type OutboxClaim,
} from "../../src/server/platform/outbox";
const user = runtimePool("user", 8),
  system = runtimePool("system", 8);
afterAll(async () => {
  await Promise.all([user.end(), system.end()]);
});
async function running() {
  const f = await fieldFixture(user);
  await prepareJob(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "1",
  });
  await startJob(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "2",
  });
  return f;
}
async function delivered(f: Awaited<ReturnType<typeof running>>) {
  await startVisit(user, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    expectedVersion: "1",
  });
  await completeVisit(user, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    expectedVersion: "2",
    outcomeNote: "Real service",
  });
}
async function evidence(f: Awaited<ReturnType<typeof running>>) {
  const bytes = await sharp({
    create: { width: 10, height: 10, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const r = await reserveFieldUpload(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "3",
    declaredMime: "image/png",
    reservedBytes: String(bytes.length),
    purpose: "EVIDENCE",
  });
  await finalizeFieldUpload(
    user,
    { ...fieldIdentity(f), objectId: r.entityId, expectedVersion: "1" },
    {
      async inspectBytes() {
        return bytes;
      },
      async upload() {},
      async signDownload() {
        return "unused";
      },
    },
  );
}
const completion = (f: Awaited<ReturnType<typeof running>>) => ({
  ...fieldIdentity(f),
  jobId: f.jobId,
  expectedVersion: "3",
  deliveryAcknowledged: true,
  deliveryNote: "Cliente reconheceu entrega",
});
test("completion independently requires delivery acknowledgement, closed visits, checklist and READY evidence; no reopen and fresh return", async () => {
  const f = await fieldFixture(user),
    item = await instantiateChecklist(user, {
      ...fieldIdentity(f),
      jobId: f.jobId,
      expectedVersion: "1",
      templateVersion: "field-v1",
      items: [
        {
          position: 1,
          label: "Conferir entrega",
          required: true,
          visitId: f.visitId,
        },
      ],
    });
  await prepareJob(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "1",
  });
  await startJob(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "2",
  });
  await expect(
    completeJob(user, { ...completion(f), deliveryAcknowledged: false }),
  ).rejects.toThrow("DELIVERY_ACK_REQUIRED");
  await expect(completeJob(user, completion(f))).rejects.toThrow("OPEN_VISITS");
  await delivered(f);
  await expect(completeJob(user, completion(f))).rejects.toThrow(
    "REQUIRED_CHECKLIST_PENDING",
  );
  const id = runTestSql(
    `SELECT id FROM app.checklist_items WHERE job_id='${item.jobId}'`,
  );
  await completeChecklistItem(user, {
    ...fieldIdentity(f),
    checklistItemId: id,
    expectedVersion: "1",
  });
  await expect(completeJob(user, completion(f))).rejects.toThrow(
    "REQUIRED_EVIDENCE_PENDING",
  );
  await evidence(f);
  const input = completion(f),
    r = await completeJob(user, input);
  expect((await completeJob(user, input)).replayed).toBe(true);
  await expect(
    startJob(user, {
      ...fieldIdentity(f),
      jobId: f.jobId,
      expectedVersion: "4",
    }),
  ).rejects.toThrow("INVALID_JOB_TRANSITION");
  await expect(
    undoChecklistItem(user, {
      ...fieldIdentity(f),
      checklistItemId: id,
      expectedVersion: "2",
    }),
  ).rejects.toThrow("JOB_CLOSED");
  const returned = await createReturnJob(user, {
    ...fieldIdentity(f),
    previousJobId: r.jobId,
    expectedVersion: "4",
    reason: "Retorno técnico",
  });
  expect(returned.jobId).not.toBe(f.jobId);
  expect(
    runTestSql(
      `SELECT status||'/'||previous_job_id::text FROM app.jobs WHERE id='${returned.jobId}'`,
    ),
  ).toBe(`DRAFT/${f.jobId}`);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.receivables WHERE organization_id='${f.organizationId}'`,
    ),
  ).toBe("0");
});
test("NO_SHOW is not delivery and zero visits requires explicit audited exception", async () => {
  const f = await running();
  await markNoShow(user, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    expectedVersion: "1",
    reason: "Ausente",
  });
  await expect(completeJob(user, completion(f))).rejects.toThrow(
    "COMPLETED_VISIT_OR_EXCEPTION_REQUIRED",
  );
  const job = await createJob(user, {
    ...fieldIdentity(f),
    customerId: f.customerId,
    title: "Atendimento remoto",
  });
  await prepareJob(user, {
    ...fieldIdentity(f),
    jobId: job.jobId,
    expectedVersion: "1",
    noVisitExceptionReason: "Entrega remota autorizada",
  });
  await startJob(user, {
    ...fieldIdentity(f),
    jobId: job.jobId,
    expectedVersion: "2",
  });
  await completeJob(user, { ...completion(f), jobId: job.jobId });
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE target_id='${job.jobId}' AND after_summary::text LIKE '%Entrega remota autorizada%'`,
    ),
  ).toBe("2");
});
test("visit-only worker completes only own checklist and never writes or receives cost; material correction is new append-only usage", async () => {
  const f = await fieldFixture(user),
    w = fieldMember(f.organizationId);
  await assignVisit(user, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    membershipId: w.membershipId,
    expectedVersion: "1",
  });
  await instantiateChecklist(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "1",
    templateVersion: "v1",
    items: [
      { position: 1, label: "Global", required: true },
      { position: 2, label: "Da visita", required: true, visitId: f.visitId },
    ],
  });
  const [global, local] = runTestSql(
      `SELECT string_agg(id::text,',' ORDER BY position) FROM app.checklist_items WHERE job_id='${f.jobId}'`,
    ).split(","),
    wi = { ...fieldIdentity(f), verifiedUserId: w.userId };
  if (!global || !local) throw Error("CHECKLIST_FIXTURE_MISSING");
  await expect(
    completeChecklistItem(user, {
      ...wi,
      checklistItemId: global,
      expectedVersion: "1",
    }),
  ).rejects.toThrow("CHECKLIST_ITEM_NOT_FOUND");
  await completeChecklistItem(user, {
    ...wi,
    checklistItemId: local,
    expectedVersion: "1",
  });
  const input = {
    ...wi,
    jobId: f.jobId,
    visitId: f.visitId,
    expectedVersion: "1",
    description: "Cabo",
    unit: "M",
    quantityScale: 3,
    quantity: "1.125",
  };
  await expect(
    recordMaterialUsage(user, { ...input, costMinor: "1" }),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    recordMaterialUsage(user, { ...input, quantity: "1.0001" }),
  ).rejects.toThrow("scale");
  await expect(
    recordMaterialUsage(user, { ...input, quantity: "1000000000000" }),
  ).rejects.toThrow("INVALID_MATERIAL_QUANTITY");
  const material = await recordMaterialUsage(user, input);
  const rows = await jobMaterials(user, {
    organizationId: f.organizationId,
    verifiedUserId: w.userId,
    jobId: f.jobId,
  });
  expect(rows[0]).not.toHaveProperty("cost_minor");
  await voidMaterialUsage(user, {
    ...wi,
    clientOperationId: randomUUID(),
    materialUsageId: material.entityId,
    expectedVersion: "1",
    reason: "Quantidade corrigida em novo registro",
  });
  await expect(
    voidMaterialUsage(user, {
      ...wi,
      clientOperationId: randomUUID(),
      materialUsageId: material.entityId,
      expectedVersion: "2",
      reason: "De novo",
    }),
  ).rejects.toThrow("MATERIAL_ALREADY_VOIDED");
  await recordMaterialUsage(user, {
    ...input,
    clientOperationId: randomUUID(),
    quantity: "1.250",
  });
  expect(
    runTestSql(
      `SELECT string_agg(quantity::text,',' ORDER BY quantity) FROM app.material_usages WHERE job_id='${f.jobId}'`,
    ),
  ).toBe("1.125000,1.250000");
});
test("cancel atomically closes scheduled visits, refuses fabricated running outcome and races start safely", async () => {
  const f = await running();
  const results = await Promise.allSettled([
    cancelJob(user, {
      ...fieldIdentity(f),
      jobId: f.jobId,
      expectedVersion: "3",
      reason: "Cancelamento solicitado",
    }),
    startVisit(user, {
      ...fieldIdentity(f),
      visitId: f.visitId,
      expectedVersion: "1",
    }),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const status = runTestSql(
    `SELECT status FROM app.jobs WHERE id='${f.jobId}'`,
  );
  if (status === "IN_PROGRESS") {
    await expect(
      cancelJob(user, {
        ...fieldIdentity(f),
        jobId: f.jobId,
        expectedVersion: "3",
        reason: "Cancelar",
      }),
    ).rejects.toThrow("RUNNING_VISIT_REQUIRES_OUTCOME");
    await completeVisit(user, {
      ...fieldIdentity(f),
      visitId: f.visitId,
      expectedVersion: "2",
      outcomeNote: "Intervenção encerrada sem entrega total",
    });
    await cancelJob(user, {
      ...fieldIdentity(f),
      jobId: f.jobId,
      expectedVersion: "3",
      reason: "Cancelar após encerramento",
    });
  } else
    expect(
      runTestSql(`SELECT status FROM app.visits WHERE id='${f.visitId}'`),
    ).toBe("CANCELLED");
});
async function pdfClaim(objectId: string): Promise<OutboxClaim> {
  for (let n = 0; n < 30; n++) {
    let found: OutboxClaim | undefined;
    const claims = await claimOutbox(system, 20);
    for (const claim of claims) {
      const message = await readClaimedOutbox(system, claim),
        p = message.payload;
      if (
        p &&
        typeof p === "object" &&
        "objectId" in p &&
        p.objectId === objectId
      ) {
        found = claim;
        continue;
      }
      if (message.message_type === "QUOTE_PDF")
        await processQuotePdf(system, claim, Date.now() + 30000, {
          async put() {},
        });
      else if (message.message_type === "JOB_PDF")
        await processJobPdf(system, claim, Date.now() + 30000, {
          async put() {},
        });
      else await finalizeOutbox(system, claim, { kind: "DONE" });
    }
    if (found) return found;
    if (!claims.length) break;
  }
  throw Error("JOB_PDF_CLAIM_MISSING");
}
test.each<{ label: string; templateVersion: "job-v2" | undefined }>([
  { label: "V1", templateVersion: undefined },
  { label: "V2", templateVersion: "job-v2" },
])(
  "on-demand JOB_PDF $label captures immutable operational snapshot and exact replay; generated bytes require claim; final queue failure rolls back READY",
  async (mode) => {
    const f = await running(),
      input = {
        ...fieldIdentity(f),
        jobId: f.jobId,
        expectedVersion: "3",
        ...(mode.templateVersion
          ? { templateVersion: mode.templateVersion }
          : {}),
      };
    const r = await generateJobPdfRequest(user, input);
    await delivered(f); // Child changes do not rewrite the already requested presentation.
    expect((await generateJobPdfRequest(user, input)).entityId).toBe(
      r.entityId,
    );
    await expect(
      finalizeFieldUpload(
        user,
        { ...fieldIdentity(f), objectId: r.entityId, expectedVersion: "1" },
        {
          async inspectBytes() {
            throw Error("UNEXPECTED_READ");
          },
          async upload() {},
          async signDownload() {
            return "unused";
          },
        },
      ),
    ).rejects.toThrow("GENERATED_PDF_REQUIRES_CLAIM");
    const claim = await pdfClaim(r.entityId),
      bytes = new Map<string, Buffer>();
    const store = {
      async put(o: { id: string }, b: Buffer) {
        const old = bytes.get(o.id);
        if (old) expect(b.equals(old)).toBe(true);
        bytes.set(o.id, Buffer.from(b));
      },
    };
    runTestSql(
      `CREATE FUNCTION app_private.test_m6_pdf_rollback() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.id='${claim.id}' AND NEW.status='DONE' THEN RAISE EXCEPTION 'TEST_PDF_ROLLBACK';END IF;RETURN NEW;END $f$;CREATE TRIGGER z_test_m6_pdf BEFORE UPDATE ON app.outbox_messages FOR EACH ROW EXECUTE FUNCTION app_private.test_m6_pdf_rollback();`,
    );
    try {
      await expect(
        processJobPdf(system, claim, Date.now() + 30000, store),
      ).rejects.toThrow("TEST_PDF_ROLLBACK");
    } finally {
      runTestSql(
        "DROP TRIGGER z_test_m6_pdf ON app.outbox_messages;DROP FUNCTION app_private.test_m6_pdf_rollback();",
      );
    }
    expect(
      runTestSql(
        `SELECT status FROM app.stored_objects WHERE id='${r.entityId}'`,
      ),
    ).toBe("PENDING");
    await processJobPdf(system, claim, Date.now() + 30000, store);
    await processJobPdf(system, claim, Date.now() + 30000, store);
    expect(
      runTestSql(
        `SELECT status FROM app.outbox_messages WHERE id='${claim.id}'`,
      ),
    ).toBe("DONE");
    expect(
      runTestSql(
        `SELECT status FROM app.stored_objects WHERE id='${r.entityId}'`,
      ),
    ).toBe("READY");
    const captured = runTestSql(
      `SELECT payload->'snapshot' FROM app.outbox_messages WHERE id='${claim.id}'`,
    );
    expect(captured).toContain(
      mode.templateVersion === "job-v2" ? "Agendada" : "SCHEDULED",
    );
    expect(captured).toContain(mode.templateVersion ?? "job-v1");
  },
);
test("management sees terminal PDF status and can discard expired reservation before regenerating; worker/cross-tenant get no document metadata", async () => {
  const f = await running(),
    other = await running(),
    r = await generateJobPdfRequest(user, {
      ...fieldIdentity(f),
      jobId: f.jobId,
      expectedVersion: "3",
    }),
    claim = await pdfClaim(r.entityId);
  const query = {
    organizationId: f.organizationId,
    verifiedUserId: f.userId,
    jobId: f.jobId,
  };
  expect(
    (await authorizedAggregateAttachments(user, query))[0]?.document_status,
  ).toBe("CLAIMED");
  await finalizeOutbox(system, claim, {
    kind: "PERMANENT",
    errorCode: "TEST_STORAGE_UNAVAILABLE",
  });
  expect(
    (await authorizedAggregateAttachments(user, query))[0]?.document_status,
  ).toBe("TERMINAL");
  expect(
    await authorizedAggregateAttachments(user, {
      organizationId: other.organizationId,
      verifiedUserId: other.userId,
      jobId: f.jobId,
    }),
  ).toEqual([]);
  const { rejectFieldUpload } =
    await import("../../src/server/execution/field-files");
  await rejectFieldUpload(user, {
    ...fieldIdentity(f),
    objectId: r.entityId,
    expectedVersion: "1",
    reason: "Reparar emissão interrompida",
  });
  const next = await generateJobPdfRequest(user, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "3",
  });
  expect(next.entityId).not.toBe(r.entityId);
  await processJobPdf(
    system,
    await pdfClaim(next.entityId),
    Date.now() + 30000,
    { async put() {} },
  );
  expect(
    (await authorizedAggregateAttachments(user, query))
      .map((a) => a.status)
      .sort(),
  ).toEqual(["READY", "REJECTED"]);
});
test.each<{ label: string; templateVersion: "job-v2" | undefined }>([
  { label: "V1", templateVersion: undefined },
  { label: "V2", templateVersion: "job-v2" },
])(
  "stale JOB_PDF $label claimant writes no bytes/facts; current claim cannot finish before READY and rechecks lowered quota",
  async (mode) => {
    const f = await running(),
      r = await generateJobPdfRequest(user, {
        ...fieldIdentity(f),
        jobId: f.jobId,
        expectedVersion: "3",
        ...(mode.templateVersion
          ? { templateVersion: mode.templateVersion }
          : {}),
      }),
      first = await pdfClaim(r.entityId);
    await expect(
      finalizeOutbox(system, first, { kind: "DONE" }),
    ).rejects.toThrow("JOB_PDF_NOT_READY");
    makeDue(first.id, true);
    const current = await pdfClaim(r.entityId);
    expect(current.generation).not.toBe(first.generation);
    const scope = {
      mode: "SYSTEM" as const,
      systemOperation: "PDF" as const,
      organizationId: f.organizationId,
      commandName: "ReadJobPdf" as const,
      claimId: current.id,
      claimToken: current.token,
      claimGeneration: current.generation,
    };
    expect(
      await withTransactionContext(
        system,
        scope,
        async (c) =>
          (await c.query("SELECT id FROM app.stored_objects")).rowCount,
      ),
    ).toBe(1);
    expect(
      await withTransactionContext(
        system,
        { ...scope, organizationId: randomUUID() },
        async (c) =>
          (await c.query("SELECT id FROM app.stored_objects")).rowCount,
      ),
    ).toBe(0);
    expect(
      await withTransactionContext(
        system,
        { ...scope, claimToken: randomUUID() },
        async (c) =>
          (await c.query("SELECT id FROM app.stored_objects")).rowCount,
      ),
    ).toBe(0);
    expect(
      await withTransactionContext(
        system,
        { ...scope, commandName: "ReadQuotePdf" },
        async (c) =>
          (await c.query("SELECT id FROM app.stored_objects")).rowCount,
      ),
    ).toBe(0);
    await expect(
      processJobPdf(system, first, Date.now() + 30000, {
        async put() {
          throw Error("STALE_WRITE");
        },
      }),
    ).rejects.toThrow("STALE_OUTBOX_CLAIM");
    const quota = runTestSql(
      `SELECT object_quota_bytes FROM app.organizations WHERE id='${f.organizationId}'`,
    );
    const administrative = (
      expectedVersion: string,
      objectQuotaBytes: string,
    ) =>
      setAdministrativeAccess(system, {
        organizationId: f.organizationId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        expectedVersion,
        planLabel: "TEST",
        accessState: "ENABLED",
        memberLimit: 10,
        objectQuotaBytes,
        reason: "Quota race fixture",
      });
    await administrative("1", "1");
    await expect(
      generateJobPdfRequest(user, {
        ...fieldIdentity(f),
        jobId: f.jobId,
        expectedVersion: "3",
      }),
    ).rejects.toThrow("OBJECT_QUOTA_EXCEEDED");
    await expect(
      processJobPdf(system, current, Date.now() + 30000, { async put() {} }),
    ).rejects.toThrow("OBJECT_QUOTA_EXCEEDED");
    expect(
      runTestSql(
        `SELECT status FROM app.stored_objects WHERE id='${r.entityId}'`,
      ),
    ).toBe("PENDING");
    await administrative("2", quota);
    await processJobPdf(system, current, Date.now() + 30000, {
      async put() {},
    });
  },
);

test("EXP V2 source revalidation rejects a real child command during rendering, leaves no partial document and preserves retry", async () => {
  const { vi } = await import("vitest"),
    renderer = await import("../../src/server/files/job-pdf");
  const f = await running(),
    input = {
      ...fieldIdentity(f),
      jobId: f.jobId,
      expectedVersion: "3",
      templateVersion: "job-v2" as const,
    };
  const captured = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>(),
    actual = renderer.generateJobPdf;
  const spy = vi
    .spyOn(renderer, "generateJobPdf")
    .mockImplementation(async (value, hash) => {
      const rendered = await actual(value, hash);
      captured.resolve();
      await release.promise;
      return rendered;
    });
  let pending: Promise<unknown> | undefined;
  try {
    pending = generateJobPdfRequest(user, input);
    const rejected = expect(pending).rejects.toThrow("JOB_DOCUMENT_CHANGED");
    await captured.promise;
    await recordMaterialUsage(user, {
      ...fieldIdentity(f),
      jobId: f.jobId,
      expectedVersion: "3",
      description: "Componente acrescentado durante a emissão",
      unit: "UN",
      quantityScale: 0,
      quantity: "10",
      costMinor: "99999",
    });
    release.resolve();
    await rejected;
  } finally {
    release.resolve();
    spy.mockRestore();
    await pending?.catch(() => undefined);
  }
  expect(
    runTestSql(
      `SELECT count(*) FROM app.command_receipts WHERE organization_id='${f.organizationId}' AND client_operation_id='${input.clientOperationId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.job_attachments WHERE job_id='${f.jobId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.outbox_messages WHERE organization_id='${f.organizationId}' AND client_operation_id='${input.clientOperationId}'`,
    ),
  ).toBe("0");
  const document = await generateJobPdfRequest(user, input),
    claim = await pdfClaim(document.entityId);
  const snapshot = runTestSql(
    `SELECT payload->'snapshot' FROM app.outbox_messages WHERE id='${claim.id}'`,
  );
  expect(snapshot).toContain("Componente acrescentado durante a emissão");
  expect(snapshot).toContain("10 UN");
  expect(snapshot).not.toContain("cost_minor");
  expect(snapshot).not.toContain("99999");
  await expect(
    generateJobPdfRequest(user, {
      ...fieldIdentity(f),
      clientOperationId: input.clientOperationId,
      jobId: f.jobId,
      expectedVersion: "3",
    }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
  await processJobPdf(system, claim, Date.now() + 30000, { async put() {} });
  expect(
    runTestSql(
      `SELECT status FROM app.stored_objects WHERE id='${document.entityId}'`,
    ),
  ).toBe("READY");
}, 30000);

test("EXP PDF helper keeps unknown models and forged tenant/job/object claims outside its scope", async () => {
  const { enqueueEffect } = await import("../../src/server/platform/outbox");
  const a = await running(),
    b = await running();
  const own = await generateJobPdfRequest(user, {
    ...fieldIdentity(a),
    jobId: a.jobId,
    expectedVersion: "3",
    templateVersion: "job-v2",
  });
  await finalizeOutbox(system, await pdfClaim(own.entityId), {
    kind: "PERMANENT",
    errorCode: "FIXTURE_SCOPE_ONLY",
  });
  const foreign = await generateJobPdfRequest(user, {
    ...fieldIdentity(b),
    jobId: b.jobId,
    expectedVersion: "3",
    templateVersion: "job-v2",
  });
  await finalizeOutbox(system, await pdfClaim(foreign.entityId), {
    kind: "PERMANENT",
    errorCode: "FIXTURE_SCOPE_ONLY",
  });
  for (const scenario of [
    { model: "job-v3", jobId: a.jobId, objectId: own.entityId },
    { model: "job-v2", jobId: b.jobId, objectId: own.entityId },
    { model: "job-v2", jobId: a.jobId, objectId: foreign.entityId },
  ]) {
    // Deliberately malformed durable fixture. Only claimed SYSTEM SQL is under
    // test here; the independent parser also rejects malformed snapshots.
    const identity = fieldIdentity(a);
    await withTransactionContext(
      user,
      {
        mode: "USER",
        organizationId: a.organizationId,
        userId: a.userId,
        commandName: "GenerateJobPdf",
      },
      (c) =>
        enqueueEffect(c, {
          organizationId: a.organizationId,
          messageType: "JOB_PDF",
          payloadVersion: 1,
          payload: {
            jobId: scenario.jobId,
            objectId: scenario.objectId,
            snapshotSha256: "0".repeat(64),
            snapshot: {
              templateVersion: scenario.model,
              jobId: scenario.jobId,
            },
          },
          idempotencyKey: identity.clientOperationId,
          correlationId: identity.correlationId,
          clientOperationId: identity.clientOperationId,
        }),
    );
    const claim = await pdfClaim(scenario.objectId);
    try {
      await withTransactionContext(
        system,
        {
          mode: "SYSTEM",
          systemOperation: "PDF",
          organizationId: a.organizationId,
          claimId: claim.id,
          claimToken: claim.token,
          claimGeneration: claim.generation,
          commandName: "ReadJobPdf",
        },
        async (c) => {
          const guard = (
            await c.query<{ id: string | null; allowed: boolean | null }>(
              "SELECT app_private.job_pdf_object_id() id,app_private.job_pdf_scope($1) allowed",
              [scenario.objectId],
            )
          ).rows[0];
          if (scenario.model === "job-v3") expect(guard?.id).toBeNull();
          expect(guard?.allowed).not.toBe(true);
          expect(
            (
              await c.query("SELECT id FROM app.stored_objects WHERE id=$1", [
                scenario.objectId,
              ])
            ).rows,
          ).toEqual([]);
        },
      );
    } finally {
      await finalizeOutbox(system, claim, {
        kind: "PERMANENT",
        errorCode: "FIXTURE_REJECTED_SCOPE",
      });
    }
  }
}, 60000);
