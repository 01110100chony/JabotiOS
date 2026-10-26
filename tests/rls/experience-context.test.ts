import { prepareJob } from "../../src/server/execution/field-commands";
import { startJob } from "../../src/server/execution/field-lifecycle";
import {
  completeJob,
  createReturnJob,
} from "../../src/server/execution/field-completion";
import {
  createRecurrenceRule,
  generateOccurrences,
  convertOccurrence,
} from "../../src/server/customers-sales/recurrence-commands";
import {
  occurrenceById,
  pendingOccurrenceById,
} from "../../src/server/customers-sales/recurrence-queries";
import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  fieldFixture,
  fieldIdentity as id,
  fieldMember,
} from "../support/field";
import { publicFixture } from "../support/public-quotes";
import { manualObligation } from "../support/finance";
import { runTestSql } from "../support/postgres";
import {
  jobWorkContext,
  orderWorkContext,
  quoteWorkContext,
  receivableWorkContext,
} from "../../src/server/execution/work-context";
import { acceptQuoteManual } from "../../src/server/customers-sales/quote-commands";
import {
  acceptedExecution,
  presentedQuote,
} from "../../src/server/customers-sales/quote-queries";
import { convertAcceptedQuoteToField } from "../../src/server/execution/field-lifecycle";
import { issueReceivable } from "../../src/server/finance/receivables";
import { receivables } from "../../src/server/finance/receivable-queries";
import {
  createServiceRequest,
  qualifyRequest,
} from "../../src/server/customers-sales/intake-commands";
import { convertRequestToTextile } from "../../src/server/execution/textile-conversion";
import {
  serviceRequestById,
  openIntake,
} from "../../src/server/customers-sales/intake-queries";
import { textileDraft, textileFixture } from "../support/textile";
const pool = runtimePool("user", 1),
  system = runtimePool("system", 2);
afterAll(() => Promise.all([pool.end(), system.end()]));
test("EXP work context follows one accepted commitment through execution and exact financial balances", async () => {
  const f = await publicFixture(pool, system),
    quote = await presentedQuote(pool, { ...f.identity(), quoteId: f.quoteId });
  if (!quote) throw Error("FIXTURE");
  await acceptQuoteManual(pool, {
    ...f.identity(),
    quoteId: f.quoteId,
    expectedVersion: quote.version,
    acceptorName: "Pessoa autorizada",
  });
  const a = await acceptedExecution(pool, {
    ...f.identity(),
    quoteId: f.quoteId,
  });
  if (!a) throw Error("FIXTURE");
  const job = await convertAcceptedQuoteToField(pool, {
    ...f.identity(),
    acceptanceId: a.acceptanceId,
    expectedVersion: a.version,
  });
  const obligation = await issueReceivable(pool, {
    ...manualObligation({
      ...f,
      customerId: runTestSql(
        `SELECT customer_id FROM app.quote_series WHERE id='${quote.series_id}'`,
      ),
    }),
    source: { kind: "JOB", id: job.jobId },
  });
  const context = await jobWorkContext(pool, {
    ...f.identity(),
    jobId: job.jobId,
  });
  expect(context?.origin).toEqual({ kind: "QUOTE", id: f.quoteId });
  expect(context?.relations.map((r) => r.kind)).toEqual([
    "customer",
    "quote",
    "job",
  ]);
  expect(context?.receivables).toEqual([
    {
      id: obligation.entityId,
      label: expect.any(String),
      outstanding_minor: "10000",
      status: "OPEN",
    },
  ]);
  const fromQuote = await quoteWorkContext(pool, {
    ...f.identity(),
    quoteId: f.quoteId,
  });
  const fromReceivable = await receivableWorkContext(pool, {
    ...f.identity(),
    receivableId: obligation.entityId,
  });
  expect(fromQuote?.receivables).toEqual(context?.receivables);
  expect(fromReceivable?.relations).toEqual(context?.relations);
  expect(
    (
      await receivables(pool, {
        ...f.identity(),
        origin: { kind: "QUOTE", id: f.quoteId },
      })
    ).map((r) => r.id),
  ).toEqual([obligation.entityId]);
  expect(
    await receivables(pool, {
      ...f.identity(),
      origin: { kind: "JOB", id: job.jobId },
    }),
  ).toEqual([]);
  await prepareJob(pool, {
    ...f.identity(),
    jobId: job.jobId,
    expectedVersion: "1",
    noVisitExceptionReason: "Atendimento remoto autorizado",
  });
  await startJob(pool, {
    ...f.identity(),
    jobId: job.jobId,
    expectedVersion: "2",
  });
  await completeJob(pool, {
    ...f.identity(),
    jobId: job.jobId,
    expectedVersion: "3",
    deliveryAcknowledged: true,
    deliveryNote: "Conferido com o cliente",
  });
  const returned = await createReturnJob(pool, {
    ...f.identity(),
    previousJobId: job.jobId,
    expectedVersion: "4",
    reason: "Revisar ajuste técnico",
  });
  const returnedContext = await jobWorkContext(pool, {
    ...f.identity(),
    jobId: returned.jobId,
  });
  expect(
    returnedContext?.relations.filter((r) => r.kind === "job").map((r) => r.id),
  ).toEqual([job.jobId, returned.jobId]);
  expect(returnedContext?.relations.some((r) => r.kind === "quote")).toBe(
    false,
  );
  expect(returnedContext?.receivables).toEqual([]);
}, 60000);
test("EXP direct work has no fictional quote and management context is denied to assigned WORKER and other tenants", async () => {
  const f = await fieldFixture(pool),
    b = await fieldFixture(pool),
    w = fieldMember(f.organizationId),
    m = fieldMember(f.organizationId, "MANAGER");
  expect(
    (await jobWorkContext(pool, { ...id(f), jobId: f.jobId }))?.relations.map(
      (r) => r.kind,
    ),
  ).toEqual(["customer", "job"]);
  expect(
    (
      await jobWorkContext(pool, {
        ...id({ ...f, userId: m.userId }),
        jobId: f.jobId,
      })
    )?.receivables,
  ).toEqual([]);
  await expect(
    jobWorkContext(pool, { ...id({ ...f, userId: w.userId }), jobId: f.jobId }),
  ).rejects.toThrow("FORBIDDEN");
  expect(await jobWorkContext(pool, { ...id(f), jobId: b.jobId })).toBeNull();
  await expect(
    jobWorkContext(pool, {
      ...id(f),
      organizationId: b.organizationId,
      jobId: b.jobId,
    }),
  ).rejects.toThrow("FORBIDDEN");
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${m.membershipId}'`,
  );
  await expect(
    jobWorkContext(pool, { ...id({ ...f, userId: m.userId }), jobId: f.jobId }),
  ).rejects.toThrow("FORBIDDEN");
  expect((await pool.query("SELECT id FROM app.jobs")).rows).toEqual([]);
});
test("EXP converted request outside open-list page retains its exact Textile destination", async () => {
  const f = await textileFixture(pool),
    request = await createServiceRequest(pool, {
      ...id(f),
      customerId: f.customerId,
      description: "Demanda original extensa",
      source: "PHONE",
    });
  await qualifyRequest(pool, {
    ...id(f),
    requestId: request.entityId,
    expectedVersion: "1",
  });
  const order = await convertRequestToTextile(pool, {
    ...id(f),
    ...textileDraft(f),
    requestId: request.entityId,
    expectedVersion: "2",
  });
  expect(await openIntake(pool, id(f))).toEqual([]);
  expect(
    await serviceRequestById(pool, { ...id(f), requestId: request.entityId }),
  ).toMatchObject({
    status: "CONVERTED",
    convertedOrderId: order.orderId,
    convertedQuoteId: null,
  });
  const c = await orderWorkContext(pool, { ...id(f), orderId: order.orderId });
  expect(c?.relations.map((r) => r.kind)).toEqual([
    "customer",
    "request",
    "order",
  ]);
  expect(c?.origin).toEqual({ kind: "PRODUCTION_ORDER", id: order.orderId });
});

test("EXP converted recurrence retains its exact historical origin without offering pending actions", async () => {
  const f = await textileFixture(pool),
    today = runTestSql("SELECT current_date::text");
  const rule = await createRecurrenceRule(pool, {
    ...id(f),
    customerId: f.customerId,
    description: "Manutenção prevista",
    intervalCount: 1,
    intervalUnit: "MONTH",
    anchorDate: today,
    effectiveFrom: today,
  });
  const generated = await generateOccurrences(pool, {
      ...id(f),
      ruleId: rule.entityId,
      throughDate: today,
    }),
    occurrenceId = generated.resultIds[1];
  if (!occurrenceId) throw Error("FIXTURE");
  const converted = await convertOccurrence(pool, {
      ...id(f),
      occurrenceId,
      expectedVersion: "1",
      target: { kind: "REQUEST" },
    }),
    requestId = converted.resultIds[1];
  if (!requestId) throw Error("FIXTURE");
  expect(
    await pendingOccurrenceById(pool, { ...id(f), occurrenceId }),
  ).toBeNull();
  expect(await occurrenceById(pool, { ...id(f), occurrenceId })).toMatchObject({
    status: "CONVERTED",
    converted_request_id: requestId,
  });
  expect(await serviceRequestById(pool, { ...id(f), requestId })).toMatchObject(
    { occurrenceId, status: "OPEN" },
  );
});
