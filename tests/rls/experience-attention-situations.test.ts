import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { publicFixture } from "../support/public-quotes";
import {
  textileFixture,
  textileDraft,
  textileIdentity as id,
  textileMember,
} from "../support/textile";
import { runTestSql } from "../support/postgres";
import { attentionList } from "../../src/server/execution/attention-queries";
import { acceptQuoteManual } from "../../src/server/customers-sales/quote-commands";
import {
  presentedQuote,
  acceptedExecution,
} from "../../src/server/customers-sales/quote-queries";
import { convertAcceptedQuoteToField } from "../../src/server/execution/field-lifecycle";
import {
  createRecurrenceRule,
  generateOccurrences,
  disableRecurrenceRule,
  snoozeOccurrence,
  dismissOccurrence,
} from "../../src/server/customers-sales/recurrence-commands";
import { recurrenceRules } from "../../src/server/customers-sales/recurrence-queries";
import { addCivilDays } from "../../src/server/customers-sales/recurrence-calendar";
import {
  createProductionOrder,
  releaseProductionOrder,
  assignOperation,
} from "../../src/server/execution/textile-commands";
import {
  assignedOperations,
  productionItems,
  operationDetail,
} from "../../src/server/execution/textile-queries";
import {
  startProductionOrder,
  startOperation,
  completeOperation,
} from "../../src/server/execution/textile-lifecycle";
import {
  recordGood,
  openRework,
} from "../../src/server/execution/textile-quantity";
import {
  recordDelivery,
  compensateQuantity,
} from "../../src/server/execution/textile-delivery";
const pool = runtimePool("user", 4),
  system = runtimePool("system", 4);
afterAll(() => Promise.all([pool.end(), system.end()]));

test("EXP accepted quote enters once and leaves after the existing unique conversion, including retry", async () => {
  const f = await publicFixture(pool, system);
  const q = await presentedQuote(pool, { ...f.identity(), quoteId: f.quoteId });
  if (!q) throw Error("QUOTE_FIXTURE_MISSING");
  await acceptQuoteManual(pool, {
    ...f.identity(),
    quoteId: f.quoteId,
    expectedVersion: q.version,
    acceptorName: "Cliente autorizado",
  });
  const list = await attentionList(pool, {
    ...f.identity(),
    kind: "acceptance",
  });
  expect(list.items).toHaveLength(1);
  expect(list.items[0]?.aggregate_id).toBe(f.quoteId);
  const execution = await acceptedExecution(pool, {
    ...f.identity(),
    quoteId: f.quoteId,
  });
  if (!execution) throw Error("ACCEPTANCE_FIXTURE_MISSING");
  const converted = await convertAcceptedQuoteToField(pool, {
    ...f.identity(),
    acceptanceId: execution.acceptanceId,
    expectedVersion: execution.version,
  });
  const retry = await convertAcceptedQuoteToField(pool, {
    ...f.identity(),
    acceptanceId: execution.acceptanceId,
    expectedVersion: execution.version,
  });
  expect(retry.jobId).toBe(converted.jobId);
  expect(
    (await attentionList(pool, { ...f.identity(), kind: "acceptance" })).items,
  ).toEqual([]);
}, 60000);

test("EXP recurrence eligibility follows occurrence timezone, future snooze and disabled rule without waiting for cron", async () => {
  const f = await textileFixture(pool);
  runTestSql(
    `UPDATE app.organizations SET timezone='Pacific/Kiritimati',version=version+1 WHERE id='${f.organizationId}'`,
  );
  const today = runTestSql(
    "SELECT (transaction_timestamp() AT TIME ZONE 'Pacific/Kiritimati')::date::text",
  );
  const rule = await createRecurrenceRule(pool, {
    ...id(f),
    customerId: f.customerId,
    description: "Data no fuso capturado",
    intervalUnit: "DAY",
    intervalCount: 1,
    anchorDate: today,
    effectiveFrom: today,
  });
  const generated = await generateOccurrences(pool, {
    ...id(f),
    ruleId: rule.entityId,
    throughDate: addCivilDays(today, 1),
  });
  const occurrenceId = generated.resultIds[1];
  if (!occurrenceId) throw Error("OCCURRENCE_FIXTURE_MISSING");
  runTestSql(
    `UPDATE app.organizations SET timezone='Pacific/Honolulu',version=version+1 WHERE id='${f.organizationId}'`,
  );
  const initial = await attentionList(pool, { ...id(f), kind: "recurrence" });
  expect(initial.items).toHaveLength(1);
  expect(initial.items[0]?.id).toBe(occurrenceId);
  expect(initial.items[0]?.display_date).toContain("Pacific/Kiritimati");
  const currentRule = (await recurrenceRules(pool, id(f))).find(
    (r) => r.id === rule.entityId,
  );
  if (!currentRule) throw Error("RULE_FIXTURE_MISSING");
  await disableRecurrenceRule(pool, {
    ...id(f),
    ruleId: rule.entityId,
    expectedVersion: currentRule.version,
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "recurrence" })).items,
  ).toHaveLength(1);
  await snoozeOccurrence(pool, {
    ...id(f),
    occurrenceId,
    expectedVersion: "1",
    snoozedUntil: addCivilDays(today, 1),
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "recurrence" })).items,
  ).toEqual([]);
  await snoozeOccurrence(pool, {
    ...id(f),
    occurrenceId,
    expectedVersion: "2",
    snoozedUntil: today,
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "recurrence" })).items,
  ).toHaveLength(1);
  await dismissOccurrence(pool, {
    ...id(f),
    occurrenceId,
    expectedVersion: "3",
    reason: "Ocorrência tratada",
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "recurrence" })).items,
  ).toEqual([]);
}, 60000);

async function production(worker = false) {
  const f = await textileFixture(pool),
    member = worker ? textileMember(f.organizationId) : null;
  const draft = textileDraft(f);
  const order = await createProductionOrder(pool, {
    ...draft,
    operations: [
      {
        sequenceNo: 1,
        name: "Acabamento",
        required: true,
        responsibleMembershipId: member?.membershipId ?? f.membershipId,
      },
    ],
  });
  await releaseProductionOrder(pool, {
    ...id(f),
    orderId: order.orderId,
    expectedVersion: "1",
  });
  await startProductionOrder(pool, {
    ...id(f),
    orderId: order.orderId,
    expectedVersion: "2",
  });
  const [op] = await assignedOperations(pool, {
      ...id(f),
      orderId: order.orderId,
    }),
    [item] = await productionItems(pool, { ...id(f), orderId: order.orderId });
  if (!op || !item) throw Error("TEXTILE_FIXTURE_MISSING");
  await startOperation(pool, {
    ...id(f),
    operationId: op.id,
    expectedVersion: op.version,
  });
  const version = async () => {
    const current = await operationDetail(pool, {
      ...id(f),
      operationId: op.id,
    });
    if (!current) throw Error("OPERATION_FIXTURE_MISSING");
    return current.version;
  };
  return { f, member, order, op, item, version };
}

test("EXP partial Textile delivery leaves and reenters the queue using net deliveries and their origins", async () => {
  const { f, order, op, item, version } = await production();
  await recordGood(pool, {
    ...id(f),
    operationId: op.id,
    itemId: item.id,
    expectedVersion: await version(),
    quantity: "10",
  });
  await completeOperation(pool, {
    ...id(f),
    operationId: op.id,
    expectedVersion: await version(),
  });
  const first = await recordDelivery(pool, {
    ...id(f),
    operationId: op.id,
    itemId: item.id,
    expectedVersion: await version(),
    quantity: "4",
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "partial" })).items.map(
      (r) => r.id,
    ),
  ).toEqual([order.orderId]);
  const second = await recordDelivery(pool, {
    ...id(f),
    operationId: op.id,
    itemId: item.id,
    expectedVersion: await version(),
    quantity: "6",
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "partial" })).items,
  ).toEqual([]);
  await compensateQuantity(pool, {
    ...id(f),
    orderId: order.orderId,
    compensations: [{ originalEventId: second.entityId, quantity: "6" }],
    operationVersions: { [op.id]: await version() },
    reason: "Erro no registro da entrega",
    deliveryCorrectionEvidence: "Conferência do registro, sem devolução física",
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "partial" })).items.map(
      (r) => r.id,
    ),
  ).toEqual([order.orderId]);
  await compensateQuantity(pool, {
    ...id(f),
    orderId: order.orderId,
    compensations: [{ originalEventId: first.entityId, quantity: "4" }],
    operationVersions: { [op.id]: await version() },
    reason: "Erro no registro inicial",
    deliveryCorrectionEvidence: "Conferência do registro, sem devolução física",
  });
  expect(
    (await attentionList(pool, { ...id(f), kind: "partial" })).items,
  ).toEqual([]);
}, 60000);

test("EXP worker rework attention uses assigned operation balances and disappears after reassignment", async () => {
  const { f, member, op, item, version } = await production(true);
  if (!member) throw Error("WORKER_FIXTURE_MISSING");
  await openRework(pool, {
    ...id(f),
    operationId: op.id,
    itemId: item.id,
    expectedVersion: await version(),
    quantity: "2",
  });
  const identity = id({ ...f, userId: member.userId });
  expect(
    (await attentionList(pool, { ...identity, kind: "rework" })).items.map(
      (r) => r.id,
    ),
  ).toEqual([op.id]);
  await assignOperation(pool, {
    ...id(f),
    operationId: op.id,
    membershipId: f.membershipId,
    expectedVersion: await version(),
  });
  expect(
    (await attentionList(pool, { ...identity, kind: "rework" })).items,
  ).toEqual([]);
});
