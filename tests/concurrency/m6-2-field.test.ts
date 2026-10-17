import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { fieldFixture, fieldIdentity, fieldMember } from "../support/field";
import { runTestSql } from "../support/postgres";
import {
  createJob,
  scheduleVisit,
  prepareJob,
  assignVisit,
} from "../../src/server/execution/field-commands";
import {
  startJob,
  holdJob,
  startVisit,
  completeVisit,
  markNoShow,
  cancelVisit,
  rescheduleVisit,
  convertRequestToField,
  convertAcceptedQuoteToField,
} from "../../src/server/execution/field-lifecycle";
import {
  jobDetail,
  visitHistory,
  calendar,
} from "../../src/server/execution/field-queries";
import {
  createServiceRequest,
  qualifyRequest,
} from "../../src/server/customers-sales/intake-commands";
import { convertRequest } from "../../src/server/customers-sales/quote-commands";
import {
  requestConversion,
  acceptedExecution,
} from "../../src/server/customers-sales/quote-queries";
import { serviceRequestById } from "../../src/server/customers-sales/intake-queries";
import { publicFixture } from "../support/public-quotes";
import { acceptQuoteManual } from "../../src/server/customers-sales/quote-commands";
import {
  createQuoteSeries,
  addQuoteItem,
  sendQuote,
} from "../../src/server/customers-sales/quote-commands";
import {
  claimOutbox,
  finalizeOutbox,
  readClaimedOutbox,
} from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
const pool = runtimePool("user", 8),
  system = runtimePool("system", 4);
let f: Awaited<ReturnType<typeof fieldFixture>>;
beforeAll(async () => {
  f = await fieldFixture(pool);
});
afterAll(async () => {
  await Promise.all([pool.end(), system.end()]);
});
test("worker cannot start job; visit requires IN_PROGRESS and no-show never starts or completes service", async () => {
  const w = fieldMember(f.organizationId);
  await assignVisit(pool, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    expectedVersion: "1",
    membershipId: w.membershipId,
  });
  const i = () => fieldIdentity({ ...f, userId: w.userId });
  await expect(
    startVisit(pool, { ...i(), visitId: f.visitId, expectedVersion: "1" }),
  ).rejects.toThrow("JOB_MUST_BE_IN_PROGRESS");
  await expect(
    startJob(pool, { ...i(), jobId: f.jobId, expectedVersion: "1" }),
  ).rejects.toThrow("FORBIDDEN");
  await prepareJob(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "1",
  });
  await markNoShow(pool, {
    ...fieldIdentity(f),
    visitId: f.visitId,
    expectedVersion: "1",
    reason: "Cliente ausente",
  });
  expect(
    (await jobDetail(pool, { ...fieldIdentity(f), jobId: f.jobId }))?.status,
  ).toBe("READY");
  const old = await visitHistory(pool, {
    ...fieldIdentity(f),
    visitId: f.visitId,
  });
  expect(old?.completed_at).toBeNull();
  expect(old?.started_at).toBeNull();
  const r = await scheduleVisit(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "2",
    scheduledStart: "2026-10-21T10:00:00Z",
    scheduledEnd: "2026-10-21T11:00:00Z",
  });
  expect(
    (await visitHistory(pool, { ...fieldIdentity(f), visitId: r.entityId }))
      ?.kind,
  ).toBe("FIRST");
  await assignVisit(pool, {
    ...fieldIdentity(f),
    visitId: r.entityId,
    expectedVersion: "1",
    membershipId: w.membershipId,
  });
  await startJob(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "2",
  });
  await startVisit(pool, {
    ...i(),
    visitId: r.entityId,
    expectedVersion: "1",
    operationalNote: "Cheguei",
  });
  const input = {
      ...i(),
      visitId: r.entityId,
      expectedVersion: "2",
      outcomeNote: "Serviço realizado",
    },
    done = await completeVisit(pool, input);
  expect(await completeVisit(pool, input)).toEqual({ ...done, replayed: true });
  expect(
    (await jobDetail(pool, { ...fieldIdentity(f), jobId: f.jobId }))?.status,
  ).toBe("IN_PROGRESS");
  const next = await scheduleVisit(pool, {
    ...fieldIdentity(f),
    jobId: f.jobId,
    expectedVersion: "3",
    scheduledStart: "2026-10-22T10:00:00Z",
    scheduledEnd: "2026-10-22T11:00:00Z",
  });
  expect(
    (await visitHistory(pool, { ...fieldIdentity(f), visitId: next.entityId }))
      ?.kind,
  ).toBe("RETURN");
});
test("zero-visit StartJob requires explicit audited exception; hold preserves original start", async () => {
  const j = await createJob(pool, {
    ...fieldIdentity(f),
    customerId: f.customerId,
    title: "Sem visita",
  });
  await prepareJob(pool, {
    ...fieldIdentity(f),
    jobId: j.jobId,
    expectedVersion: "1",
  });
  await expect(
    startJob(pool, {
      ...fieldIdentity(f),
      jobId: j.jobId,
      expectedVersion: "2",
    }),
  ).rejects.toThrow("VISIT_OR_EXCEPTION_REQUIRED");
  await startJob(pool, {
    ...fieldIdentity(f),
    jobId: j.jobId,
    expectedVersion: "2",
    noVisitExceptionReason: "Entrega remota acordada",
  });
  const before = runTestSql(
    `SELECT started_at FROM app.jobs WHERE id='${j.jobId}'`,
  );
  await holdJob(pool, {
    ...fieldIdentity(f),
    jobId: j.jobId,
    expectedVersion: "3",
    reason: "Aguardando cliente",
  });
  await startJob(pool, {
    ...fieldIdentity(f),
    jobId: j.jobId,
    expectedVersion: "4",
  });
  expect(
    runTestSql(`SELECT started_at FROM app.jobs WHERE id='${j.jobId}'`),
  ).toBe(before);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE target_id='${j.jobId}' AND reason='Entrega remota acordada'`,
    ),
  ).toBe("2");
});
test("reschedule records previous window and calendar uses half-open overlap; start/cancel race has one effect", async () => {
  const local = await fieldFixture(pool),
    input = {
      ...fieldIdentity(local),
      visitId: local.visitId,
      expectedVersion: "1",
      scheduledStart: "2026-10-23T10:00:00Z",
      scheduledEnd: "2026-10-23T11:00:00Z",
      addressSnapshot: "Novo endereço",
      reason: "Cliente solicitou",
    };
  await rescheduleVisit(pool, input);
  expect(
    await calendar(pool, {
      ...fieldIdentity(local),
      start: "2026-10-23T11:00:00Z",
      end: "2026-10-23T12:00:00Z",
    }),
  ).toEqual([]);
  expect(
    await calendar(pool, {
      ...fieldIdentity(local),
      start: "2026-10-23T10:30:00Z",
      end: "2026-10-23T12:00:00Z",
    }),
  ).toHaveLength(1);
  expect(
    JSON.parse(
      runTestSql(
        `SELECT before_summary::text FROM app.audit_events WHERE client_operation_id='${input.clientOperationId}'`,
      ),
    ),
  ).toMatchObject({
    scheduledStart: "2026-10-18T13:00:00.000Z",
    rescheduleCount: 0,
  });
  await prepareJob(pool, {
    ...fieldIdentity(local),
    jobId: local.jobId,
    expectedVersion: "1",
  });
  await startJob(pool, {
    ...fieldIdentity(local),
    jobId: local.jobId,
    expectedVersion: "2",
  });
  const outcomes = await Promise.allSettled([
    startVisit(pool, {
      ...fieldIdentity(local),
      visitId: local.visitId,
      expectedVersion: "2",
    }),
    cancelVisit(pool, {
      ...fieldIdentity(local),
      visitId: local.visitId,
      expectedVersion: "2",
      reason: "Cancelado",
    }),
  ]);
  expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});
async function request() {
  const r = await createServiceRequest(pool, {
    ...fieldIdentity(f),
    description: "Demanda convertida",
    source: "PHONE",
  });
  await qualifyRequest(pool, {
    ...fieldIdentity(f),
    requestId: r.entityId,
    expectedVersion: "1",
  });
  return r.entityId;
}
test("FIELD request conversion with supplied customer races to one destination, new-key retry and SERIES conflict preserve lineage", async () => {
  const requestId = await request(),
    base = {
      requestId,
      expectedVersion: "2",
      customerId: f.customerId,
      title: "Conversão Field",
      addressSnapshot: "Rua 30",
    };
  const results = await Promise.all([
    convertRequestToField(pool, { ...fieldIdentity(f), ...base }),
    convertRequestToField(pool, { ...fieldIdentity(f), ...base }),
  ]);
  expect(results[0].jobId).toBe(results[1].jobId);
  expect(
    (await convertRequestToField(pool, { ...fieldIdentity(f), ...base })).jobId,
  ).toBe(results[0].jobId);
  expect(
    (await requestConversion(pool, { ...fieldIdentity(f), requestId }))?.jobId,
  ).toBe(results[0].jobId);
  expect(
    (await serviceRequestById(pool, { ...fieldIdentity(f), requestId }))
      ?.convertedJobId,
  ).toBe(results[0].jobId);
  await expect(
    convertRequest(pool, {
      ...fieldIdentity(f),
      requestId,
      expectedVersion: "2",
      templateVersion: "quote-v1",
    }),
  ).rejects.toThrow("DESTINATION_ALREADY_CONVERTED");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.jobs WHERE source_request_id='${requestId}'`,
    ),
  ).toBe("1");
  const other = await request(),
    seriesInput = {
      ...fieldIdentity(f),
      requestId: other,
      expectedVersion: "2",
      customerId: f.customerId,
      templateVersion: "quote-v1",
    },
    series = await convertRequest(pool, seriesInput);
  expect((await convertRequest(pool, seriesInput)).seriesId).toBe(
    series.seriesId,
  );
  await expect(
    convertRequestToField(pool, {
      ...fieldIdentity(f),
      ...base,
      requestId: other,
    }),
  ).rejects.toThrow("DESTINATION_ALREADY_CONVERTED");
});
test("accepted sealed quote conversion is once across new operation IDs, leaves presented snapshot/PDF unchanged and worker job has no prices", async () => {
  const q = await publicFixture(pool, system),
    accepted = await acceptQuoteManual(pool, {
      organizationId: q.organizationId,
      verifiedUserId: q.userId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      quoteId: q.quoteId,
      expectedVersion: "3",
      acceptorName: "Cliente",
    });
  const before = runTestSql(
      `SELECT encode(snapshot_sha256,'hex')||':'||presented_snapshot::text FROM app.quote_acceptances WHERE id='${accepted.entityId}'`,
    ),
    base = {
      organizationId: q.organizationId,
      verifiedUserId: q.userId,
      acceptanceId: accepted.entityId,
      expectedVersion: "1",
    },
    identity = () => ({
      ...base,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
  const results = await Promise.all([
    convertAcceptedQuoteToField(pool, identity()),
    convertAcceptedQuoteToField(pool, identity()),
  ]);
  expect(results[0].jobId).toBe(results[1].jobId);
  expect(
    (await acceptedExecution(pool, { ...base, quoteId: q.quoteId }))?.jobId,
  ).toBe(results[0].jobId);
  expect(
    runTestSql(
      `SELECT encode(snapshot_sha256,'hex')||':'||presented_snapshot::text FROM app.quote_acceptances WHERE id='${accepted.entityId}'`,
    ),
  ).toBe(before);
  expect(
    (await jobDetail(pool, { ...base, jobId: results[0].jobId }))?.description,
  ).toContain("Serviço público");
  expect(
    (await jobDetail(pool, { ...base, jobId: results[0].jobId }))?.description,
  ).not.toContain("12345");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE target_kind='quote_acceptance' AND target_id='${accepted.entityId}' AND command_name='ConvertAcceptedQuote'`,
    ),
  ).toBe("2");
}, 60000);
test("parallel FIELD/SERIES conversion produces a single target and losing path leaves no partial job", async () => {
  const requestId = await request(),
    results = await Promise.allSettled([
      convertRequestToField(pool, {
        ...fieldIdentity(f),
        requestId,
        expectedVersion: "2",
        customerId: f.customerId,
        title: "Race",
      }),
      convertRequest(pool, {
        ...fieldIdentity(f),
        requestId,
        expectedVersion: "2",
        customerId: f.customerId,
        templateVersion: "quote-v1",
      }),
    ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    runTestSql(
      `SELECT num_nonnulls(converted_series_id,converted_job_id) FROM app.service_requests WHERE id='${requestId}'`,
    ),
  ).toBe("1");
});
test("valid maximum-length quote items convert with bounded operational summary and immutable full accepted scope", async () => {
  const q = await createQuoteSeries(pool, {
      ...fieldIdentity(f),
      customerId: f.customerId,
      templateVersion: "quote-v1",
    }),
    description = "A".repeat(10000);
  for (let i = 1; i <= 2; i++)
    await addQuoteItem(pool, {
      ...fieldIdentity(f),
      quoteId: q.quoteId,
      expectedVersion: String(i),
      position: i,
      description,
      unit: "UN",
      quantityScale: 0,
      quantity: "1",
      unitPriceMinor: "10",
      discountMinor: "0",
    });
  await sendQuote(pool, {
    ...fieldIdentity(f),
    quoteId: q.quoteId,
    expectedVersion: "3",
    validUntil: new Date(Date.now() + 86400000).toISOString(),
  });
  let done = false;
  for (let n = 0; n < 20 && !done; n++) {
    const claims = await claimOutbox(system, 20);
    if (!claims.length) break;
    for (const claim of claims) {
      const message = await readClaimedOutbox(system, claim);
      if (message.message_type === "QUOTE_PDF") {
        await processQuotePdf(system, claim, Date.now() + 30000, {
          async put() {},
        });
        if (
          typeof message.payload === "object" &&
          message.payload !== null &&
          "quoteId" in message.payload &&
          message.payload.quoteId === q.quoteId
        )
          done = true;
      } else await finalizeOutbox(system, claim, { kind: "DONE" });
    }
  }
  expect(done).toBe(true);
  const acceptance = await acceptQuoteManual(pool, {
    ...fieldIdentity(f),
    quoteId: q.quoteId,
    expectedVersion: "4",
    acceptorName: "Cliente",
  });
  const job = await convertAcceptedQuoteToField(pool, {
      ...fieldIdentity(f),
      acceptanceId: acceptance.entityId,
      expectedVersion: "1",
    }),
    detail = await jobDetail(pool, { ...fieldIdentity(f), jobId: job.jobId });
  expect(detail?.description.length).toBeLessThanOrEqual(10000);
  expect(detail?.description).toContain("Escopo aceito: 2 itens");
  expect(
    runTestSql(
      `SELECT length(presented_snapshot->'items'->0->>'description') FROM app.quote_acceptances WHERE id='${acceptance.entityId}'`,
    ),
  ).toBe("10000");
}, 60000);
