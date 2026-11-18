import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  textileFixture,
  textileIdentity as id,
  textileDraft,
} from "../support/textile";
import { fieldMember } from "../support/field";
import { runTestSql } from "../support/postgres";
import { customerContext } from "../../src/server/customers-sales/customer-context";
import {
  createJob,
  prepareJob,
} from "../../src/server/execution/field-commands";
import { startJob } from "../../src/server/execution/field-lifecycle";
import {
  completeJob,
  createReturnJob,
  cancelJob,
} from "../../src/server/execution/field-completion";
import { issueReceivable } from "../../src/server/finance/receivables";
import { recordManualPayment } from "../../src/server/finance/payments";
import { manualObligation } from "../support/finance";
import {
  createRecurrenceRule,
  generateOccurrences,
  snoozeOccurrence,
  disableRecurrenceRule,
} from "../../src/server/customers-sales/recurrence-commands";
import {
  createProductionOrder,
  releaseProductionOrder,
} from "../../src/server/execution/textile-commands";
import {
  startProductionOrder,
  startOperation,
  completeOperation,
} from "../../src/server/execution/textile-lifecycle";
import { recordGood } from "../../src/server/execution/textile-quantity";
import {
  recordDelivery,
  markReadyForDelivery,
  deliverOrder,
} from "../../src/server/execution/textile-delivery";
import { withTransactionContext } from "../../src/server/db/transaction-context";
const pool = runtimePool("user", 1);
afterAll(() => pool.end());
type Fixture = Awaited<ReturnType<typeof textileFixture>>;
const q = (f: Fixture) => ({ ...id(f), customerId: f.customerId });
async function finish(f: Fixture, jobId: string) {
  await prepareJob(pool, {
    ...id(f),
    jobId,
    expectedVersion: "1",
    noVisitExceptionReason: "Conferência remota autorizada",
  });
  await startJob(pool, { ...id(f), jobId, expectedVersion: "2" });
  await completeJob(pool, {
    ...id(f),
    jobId,
    expectedVersion: "3",
    deliveryAcknowledged: true,
    deliveryNote: "Entrega operacional conferida",
  });
}
test("EXP customer memory distinguishes empty history and rejects worker, foreign tenant, suspension and reused context", async () => {
  const f = await textileFixture(pool),
    other = await textileFixture(pool);
  const empty = await customerContext(pool, q(f));
  expect(empty).toMatchObject({
    history: [],
    recent: [],
    activeField: [],
    outstanding: [],
    next: null,
    due: [],
  });
  expect(
    await customerContext(pool, { ...q(other), customerId: f.customerId }),
  ).toBeNull();
  const manager = fieldMember(f.organizationId, "MANAGER"),
    worker = fieldMember(f.organizationId);
  expect(
    (await customerContext(pool, { ...q(f), verifiedUserId: manager.userId }))
      ?.history,
  ).toEqual([]);
  await expect(
    customerContext(pool, { ...q(f), verifiedUserId: worker.userId }),
  ).rejects.toThrow("FORBIDDEN");
  runTestSql(
    `UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id='${manager.membershipId}'`,
  );
  await expect(
    customerContext(pool, { ...q(f), verifiedUserId: manager.userId }),
  ).rejects.toThrow("FORBIDDEN");
  const c = await pool.connect();
  try {
    expect((await c.query("SELECT id FROM app.receivables")).rows).toEqual([]);
    expect((await c.query("SELECT id FROM app.customers")).rows).toEqual([]);
  } finally {
    c.release();
  }
  expect(() => customerContext(pool, { ...q(f), filter: "invented" })).toThrow(
    "INVALID_CUSTOMER_HISTORY_FILTER",
  );
  expect(() => customerContext(pool, { ...q(f), cursor: "bad" })).toThrow(
    "INVALID_CUSTOMER_HISTORY_CURSOR",
  );
}, 60000);
test("EXP customer history pages all28 jobs while six-row previews and actual conclusions remain independent", async () => {
  const f = await textileFixture(pool),
    jobs: string[] = [];
  for (let n = 0; n < 28; n++)
    jobs.push(
      (
        await createJob(pool, {
          ...id(f),
          customerId: f.customerId,
          title: `Trabalho ${n}`,
          evidenceRequiredCount: 0,
        })
      ).jobId,
    );
  const first = jobs[0],
    cancelled = jobs[27];
  if (!first || !cancelled) throw Error("FIXTURE");
  await finish(f, first);
  await cancelJob(pool, {
    ...id(f),
    jobId: cancelled,
    expectedVersion: "1",
    reason: "Demanda cancelada",
  });
  const returnJob = await createReturnJob(pool, {
    ...id(f),
    previousJobId: first,
    expectedVersion: "4",
    reason: "Retorno técnico solicitado",
  });
  const initial = await customerContext(pool, { ...q(f), filter: "field" });
  expect(initial?.activeField).toHaveLength(6);
  expect(initial?.recent.map((r) => r.id)).toEqual([first]);
  expect(initial?.returns[0]).toMatchObject({
    id: returnJob.jobId,
    previous_job_id: first,
  });
  expect(initial?.history).toHaveLength(25);
  if (!initial?.nextCursor) throw Error("FIXTURE");
  const next = await customerContext(pool, {
    ...q(f),
    filter: "field",
    cursor: initial.nextCursor,
  });
  expect(next?.history).toHaveLength(4);
  expect(
    new Set([...initial.history, ...(next?.history ?? [])].map((r) => r.id))
      .size,
  ).toBe(29);
  expect(next?.recent.map((r) => r.id)).toEqual([first]);
  await finish(f, returnJob.jobId);
  const final = await customerContext(pool, q(f));
  expect(final?.recent.map((r) => r.id)).toEqual([returnJob.jobId, first]);
  expect(final?.outstanding).toEqual([]);
}, 120000);
test("EXP customer finances preserve exact minor units and allocation changes without creating a service conclusion", async () => {
  const f = await textileFixture(pool),
    obligation = await issueReceivable(pool, {
      ...manualObligation(f),
      principalMinor: "9000000000000000",
    });
  let context = await customerContext(pool, q(f));
  expect(context?.outstanding[0]).toMatchObject({
    id: obligation.entityId,
    amount_minor: "9000000000000000",
    origin_kind: "MANUAL",
    origin_id: null,
    overdue: true,
  });
  await recordManualPayment(pool, {
    ...id(f),
    customerId: f.customerId,
    currency: "BRL",
    grossMinor: "12345",
    confirmedAt: new Date().toISOString(),
    method: "PIX",
    payerName: "Cliente",
    allocations: [{ receivableId: obligation.entityId, amountMinor: "12345" }],
  });
  context = await customerContext(pool, q(f));
  expect(context?.outstanding[0]?.amount_minor).toBe("8999999999987655");
  expect(context?.recent).toEqual([]);
  expect(context?.history.filter((r) => r.kind === "receivable")).toHaveLength(
    1,
  );
}, 60000);
test("EXP customer recurrence reads only persisted pending dates using occurrence timezone, snooze and UUID ties", async () => {
  const f = await textileFixture(pool);
  const day = runTestSql(
      "SELECT (transaction_timestamp() AT TIME ZONE 'Pacific/Kiritimati')::date::text",
    ),
    future = runTestSql(
      "SELECT ((transaction_timestamp() AT TIME ZONE 'Pacific/Kiritimati')::date+10)::text",
    );
  // Fixture-only organization setting. Actual commands capture the timezone.
  runTestSql(
    `UPDATE app.organizations SET timezone='Pacific/Kiritimati',version=version+1 WHERE id='${f.organizationId}'`,
  );
  const rule = await createRecurrenceRule(pool, {
    ...id(f),
    customerId: f.customerId,
    description: "Revisão existente",
    intervalUnit: "MONTH",
    intervalCount: 1,
    anchorDate: day,
    effectiveFrom: day,
  });
  expect((await customerContext(pool, q(f)))?.next).toBeNull();
  const generated = await generateOccurrences(pool, {
    ...id(f),
    ruleId: rule.entityId,
    throughDate: day,
  });
  const occurrenceId = generated.resultIds[1];
  if (!occurrenceId) throw Error("FIXTURE");
  let context = await customerContext(pool, q(f));
  expect(context?.due[0]).toMatchObject({
    id: occurrenceId,
    civil_date: day,
    timezone: "Pacific/Kiritimati",
    overdue: false,
  });
  await snoozeOccurrence(pool, {
    ...id(f),
    occurrenceId,
    expectedVersion: "1",
    snoozedUntil: future,
  });
  context = await customerContext(pool, q(f));
  expect(context?.due).toEqual([]);
  expect(context?.next).toMatchObject({
    id: occurrenceId,
    civil_date: future,
    timezone: "Pacific/Kiritimati",
    status: "SNOOZED",
  });
  const version = runTestSql(
    `SELECT version FROM app.recurrence_rules WHERE id='${rule.entityId}'`,
  );
  await disableRecurrenceRule(pool, {
    ...id(f),
    ruleId: rule.entityId,
    expectedVersion: version,
  });
  expect((await customerContext(pool, q(f)))?.next?.id).toBe(occurrenceId);
  runTestSql(
    `UPDATE app.organizations SET timezone='UTC',version=version+1 WHERE id='${f.organizationId}'`,
  );
  const second = await createRecurrenceRule(pool, {
    ...id(f),
    customerId: f.customerId,
    description: "Outra ocorrência no mesmo dia",
    intervalUnit: "MONTH",
    intervalCount: 1,
    anchorDate: future,
    effectiveFrom: future,
  });
  const secondGenerated = await generateOccurrences(pool, {
    ...id(f),
    ruleId: second.entityId,
    throughDate: future,
  });
  const secondId = secondGenerated.resultIds[1];
  if (!secondId) throw Error("FIXTURE");
  expect((await customerContext(pool, q(f)))?.next?.id).toBe(
    [occurrenceId, secondId].sort()[0],
  );
  expect(
    runTestSql(
      `SELECT count(*) FROM app.recurrence_occurrences WHERE rule_id='${rule.entityId}'`,
    ),
  ).toBe("1");
}, 60000);
test("EXP customer last conclusion excludes partial Textile delivery until its authoritative closure", async () => {
  const f = await textileFixture(pool),
    draft = textileDraft(f),
    one = draft.operations.slice(0, 1);
  const order = await createProductionOrder(pool, {
    ...draft,
    operations: one,
  });
  await releaseProductionOrder(pool, {
    ...id(f),
    orderId: order.entityId,
    expectedVersion: "1",
  });
  await startProductionOrder(pool, {
    ...id(f),
    orderId: order.entityId,
    expectedVersion: "2",
  });
  const v = () =>
    withTransactionContext(
      pool,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "ItemOperationBalances",
      },
      async (c) => {
        const op = (
          await c.query<{ id: string; version: string }>(
            "SELECT id,version FROM app.production_operations WHERE order_id=$1",
            [order.entityId],
          )
        ).rows[0];
        const item = (
          await c.query<{ id: string }>(
            "SELECT id FROM app.production_items WHERE order_id=$1",
            [order.entityId],
          )
        ).rows[0];
        if (!op || !item) throw Error("FIXTURE");
        return { op, item };
      },
    );
  let state = await v();
  await startOperation(pool, {
    ...id(f),
    operationId: state.op.id,
    expectedVersion: state.op.version,
  });
  state = await v();
  await recordGood(pool, {
    ...id(f),
    operationId: state.op.id,
    itemId: state.item.id,
    quantity: "10",
    expectedVersion: state.op.version,
  });
  state = await v();
  await completeOperation(pool, {
    ...id(f),
    operationId: state.op.id,
    expectedVersion: state.op.version,
  });
  state = await v();
  await recordDelivery(pool, {
    ...id(f),
    operationId: state.op.id,
    itemId: state.item.id,
    quantity: "4",
    expectedVersion: state.op.version,
    reason: "Entrega parcial",
  });
  const partial = await customerContext(pool, q(f));
  expect(partial?.recent).toEqual([]);
  expect(partial?.activeTextile[0]?.id).toBe(order.entityId);
  await markReadyForDelivery(pool, {
    ...id(f),
    orderId: order.entityId,
    expectedVersion: "3",
  });
  state = await v();
  await recordDelivery(pool, {
    ...id(f),
    operationId: state.op.id,
    itemId: state.item.id,
    quantity: "6",
    expectedVersion: state.op.version,
    reason: "Entrega restante",
  });
  await deliverOrder(pool, {
    ...id(f),
    orderId: order.entityId,
    expectedVersion: "4",
  });
  const closed = await customerContext(pool, q(f));
  expect(closed?.recent[0]).toMatchObject({
    id: order.entityId,
    kind: "order",
    date_label: "Entrega encerrada",
  });
  expect(closed?.activeTextile).toEqual([]);
  expect(closed?.outstanding).toEqual([]);
}, 90000);

test("EXP customer quote context separates latest eligible send, current draft and accepted unconverted work", async () => {
  const { publicFixture } = await import("../support/public-quotes");
  const { createQuoteRevision, sendQuote, acceptQuoteManual } =
    await import("../../src/server/customers-sales/quote-commands");
  const { quoteOpportunity, presentedQuote, acceptedExecution } =
    await import("../../src/server/customers-sales/quote-queries");
  const { convertAcceptedQuoteToField } =
    await import("../../src/server/execution/field-lifecycle");
  const system = runtimePool("system", 2);
  try {
    const f = await publicFixture(pool, system);
    const customerId = runTestSql(
      `SELECT customer_id FROM app.quote_series WHERE id='${f.seriesId}'`,
    );
    const readContext = () =>
      customerContext(pool, { ...f.identity(), customerId });
    expect((await readContext())?.sent.map((r) => r.id)).toEqual([f.quoteId]);
    const series = await quoteOpportunity(pool, {
      ...f.identity(),
      seriesId: f.seriesId,
    });
    if (!series) throw Error("FIXTURE");
    const revision = await createQuoteRevision(pool, {
      ...f.identity(),
      seriesId: f.seriesId,
      expectedVersion: series.version,
    });
    const drafting = await readContext();
    expect(drafting?.sent.map((r) => r.id)).toEqual([f.quoteId]);
    expect(drafting?.drafts.map((r) => r.id)).toEqual([revision.quoteId]);
    await sendQuote(pool, {
      ...f.identity(),
      quoteId: revision.quoteId,
      expectedVersion: "1",
      validUntil: new Date(Date.now() + 86400000).toISOString(),
    });
    const sent = await readContext();
    expect(sent?.sent.map((r) => r.id)).toEqual([revision.quoteId]);
    expect(sent?.drafts).toEqual([]);
    expect(sent?.history.filter((r) => r.kind === "quote")).toHaveLength(2);
    const acceptedFixture = await publicFixture(pool, system),
      presented = await presentedQuote(pool, {
        ...acceptedFixture.identity(),
        quoteId: acceptedFixture.quoteId,
      });
    if (!presented) throw Error("FIXTURE");
    await acceptQuoteManual(pool, {
      ...acceptedFixture.identity(),
      quoteId: acceptedFixture.quoteId,
      expectedVersion: presented.version,
      acceptorName: "Cliente autorizado",
    });
    const acceptedCustomer = runTestSql(
      `SELECT customer_id FROM app.quote_series WHERE id='${acceptedFixture.seriesId}'`,
    );
    const acceptedContext = () =>
      customerContext(pool, {
        ...acceptedFixture.identity(),
        customerId: acceptedCustomer,
      });
    expect((await acceptedContext())?.accepted.map((r) => r.id)).toEqual([
      acceptedFixture.quoteId,
    ]);
    expect((await acceptedContext())?.sent).toEqual([]);
    const acceptance = await acceptedExecution(pool, {
      ...acceptedFixture.identity(),
      quoteId: acceptedFixture.quoteId,
    });
    if (!acceptance) throw Error("FIXTURE");
    const converted = await convertAcceptedQuoteToField(pool, {
      ...acceptedFixture.identity(),
      acceptanceId: acceptance.acceptanceId,
      expectedVersion: acceptance.version,
    });
    const final = await acceptedContext();
    expect(final?.accepted).toEqual([]);
    expect(final?.activeField[0]?.id).toBe(converted.jobId);
    expect(final?.outstanding).toEqual([]);
  } finally {
    await system.end();
  }
}, 120000);
