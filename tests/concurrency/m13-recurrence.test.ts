import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { runtimePool, makeDue } from "../support/outbox";
import { runTestSql } from "../support/postgres";
import {
  recurrenceFixture,
  recurrenceIdentity as identity,
} from "../support/recurrence";
import {
  generateOccurrences,
  editFutureRecurrenceRule,
  snoozeOccurrence,
  disableRecurrenceRule,
  convertOccurrence,
  dismissOccurrence,
} from "../../src/server/customers-sales/recurrence-commands";
import {
  occurrenceLineage,
  dueRecurrences,
} from "../../src/server/customers-sales/recurrence-queries";
import { issueReceivable } from "../../src/server/finance/receivables";
import { claimOutbox, finalizeOutbox } from "../../src/server/platform/outbox";
import { processRecurrenceGeneration } from "../../src/server/customers-sales/recurrence-delivery";
import { qualifyRequest } from "../../src/server/customers-sales/intake-commands";
import { addServiceLocation } from "../../src/server/customers-sales/crm-commands";
import { createRecurrenceRule } from "../../src/server/customers-sales/recurrence-commands";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { convertRequestToField } from "../../src/server/execution/field-lifecycle";
import { convertAcceptedQuoteToField } from "../../src/server/execution/field-lifecycle";
import {
  convertRequest,
  addQuoteItem,
  sendQuote,
  acceptQuoteManual,
} from "../../src/server/customers-sales/quote-commands";
import { readClaimedOutbox } from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
const user = runtimePool("user", 3),
  system = runtimePool("system", 3);
afterAll(() => Promise.all([user.end(), system.end()]));
async function claimRule(ruleId: string) {
  const wanted = runTestSql(
    `SELECT id FROM app.outbox_messages WHERE payload->>'ruleId'='${ruleId}' AND status='READY' ORDER BY created_at LIMIT 1`,
  );
  for (let n = 0; n < 40; n++) {
    let found;
    for (const claim of await claimOutbox(system)) {
      if (claim.id === wanted) found = claim;
      else
        await finalizeOutbox(system, claim, {
          kind: "PERMANENT",
          errorCode: "TEST_DRAIN",
        });
    }
    if (found) return found;
  }
  throw Error("MISSING_RECURRENCE_CLAIM");
}
test("M13 parallel generation has one nominal identity, exact month-end dates and durable cursor", async () => {
  const f = await recurrenceFixture(user);
  await Promise.all(
    [1, 2].map(() =>
      generateOccurrences(user, {
        ...identity(f),
        ruleId: f.ruleId,
        throughDate: "2027-08-31",
      }),
    ),
  );
  expect(
    runTestSql(
      `SELECT string_agg(nominal_due_date::text,',' ORDER BY nominal_due_date) FROM app.recurrence_occurrences WHERE rule_id='${f.ruleId}'`,
    ),
  ).toBe(
    "2027-01-31,2027-02-28,2027-03-31,2027-04-30,2027-05-31,2027-06-30,2027-07-31,2027-08-31",
  );
  expect(
    runTestSql(
      `SELECT generated_through FROM app.recurrence_rules WHERE id='${f.ruleId}'`,
    ),
  ).toBe("2027-08-31");
  expect(
    (
      await dueRecurrences(user, { ...identity(f), throughDate: "2027-08-31" })
    ).map((o) => o.nominal_due_date),
  ).toEqual([
    "2027-01-31",
    "2027-02-28",
    "2027-03-31",
    "2027-04-30",
    "2027-05-31",
    "2027-06-30",
    "2027-07-31",
    "2027-08-31",
  ]);
});
test("M13 prospective edits preserve snapshots and advance through existing identities", async () => {
  const f = await recurrenceFixture(user);
  await expect(
    editFutureRecurrenceRule(user, {
      ...identity(f),
      ruleId: f.ruleId,
      expectedVersion: "1",
      description: "Stale edit",
      intervalUnit: "MONTH",
      intervalCount: 1,
      anchorDate: "2027-01-31",
      effectiveFrom: "2027-02-01",
    }),
  ).rejects.toThrow("STALE_VERSION");
  const before = runTestSql(
    `SELECT jsonb_agg(to_jsonb(o) ORDER BY nominal_due_date) FROM app.recurrence_occurrences o WHERE rule_id='${f.ruleId}'`,
  );
  await editFutureRecurrenceRule(user, {
    ...identity(f),
    ruleId: f.ruleId,
    expectedVersion: "2",
    description: "Nova revisão",
    intervalUnit: "MONTH",
    intervalCount: 1,
    anchorDate: "2027-01-31",
    effectiveFrom: "2027-02-01",
  });
  await generateOccurrences(user, {
    ...identity(f),
    ruleId: f.ruleId,
    throughDate: "2027-04-30",
  });
  expect(
    runTestSql(
      `SELECT jsonb_agg(to_jsonb(o) ORDER BY nominal_due_date) FROM app.recurrence_occurrences o WHERE rule_id='${f.ruleId}'`,
    ),
  ).toBe(before);
  expect(
    runTestSql(
      `SELECT generated_through FROM app.recurrence_rules WHERE id='${f.ruleId}'`,
    ),
  ).toBe("2027-04-30");
});
test("M13 snooze keeps nominal identity; disable preserves pending work and permits dismissal", async () => {
  const f = await recurrenceFixture(user);
  await snoozeOccurrence(user, {
    ...identity(f),
    occurrenceId: f.occurrenceId,
    expectedVersion: "1",
    snoozedUntil: "2027-05-01",
  });
  await expect(
    snoozeOccurrence(user, {
      ...identity(f),
      occurrenceId: f.occurrenceId,
      expectedVersion: "1",
      snoozedUntil: "2027-06-01",
    }),
  ).rejects.toThrow("STALE_VERSION");
  await disableRecurrenceRule(user, {
    ...identity(f),
    ruleId: f.ruleId,
    expectedVersion: "2",
  });
  await generateOccurrences(user, {
    ...identity(f),
    ruleId: f.ruleId,
    throughDate: "2027-12-31",
  });
  const due = await dueRecurrences(user, {
    ...identity(f),
    throughDate: "2027-04-30",
  });
  expect(due.some((x) => x.id === f.occurrenceId)).toBe(false);
  expect(
    runTestSql(
      `SELECT nominal_due_date||'|'||snoozed_until FROM app.recurrence_occurrences WHERE id='${f.occurrenceId}'`,
    ),
  ).toBe("2027-01-31|2027-05-01");
  await dismissOccurrence(user, {
    ...identity(f),
    occurrenceId: f.occurrenceId,
    expectedVersion: "2",
    reason: "Cliente dispensou",
  });
  expect(
    runTestSql(
      `SELECT count(*) FROM app.recurrence_occurrences WHERE rule_id='${f.ruleId}'`,
    ),
  ).toBe("4");
});
test("M13 competing conversion targets are exclusive and same-target retry returns existing work", async () => {
  const f = await recurrenceFixture(user);
  const results = await Promise.allSettled([
    convertOccurrence(user, {
      ...identity(f),
      occurrenceId: f.occurrenceId,
      expectedVersion: "1",
      target: { kind: "REQUEST" },
    }),
    convertOccurrence(user, {
      ...identity(f),
      occurrenceId: f.occurrenceId,
      expectedVersion: "1",
      target: { kind: "FIELD", addressSnapshot: "Rua 1" },
    }),
  ]);
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const lineage = await occurrenceLineage(user, {
    ...identity(f),
    occurrenceId: f.occurrenceId,
  });
  const target = lineage.converted_request_id
    ? { kind: "REQUEST" as const }
    : { kind: "FIELD" as const, addressSnapshot: "Rua 1" };
  const retry = await convertOccurrence(user, {
    ...identity(f),
    occurrenceId: f.occurrenceId,
    expectedVersion: "1",
    target,
  });
  expect(retry.resultIds[1]).toBe(
    lineage.converted_request_id ?? lineage.converted_job_id,
  );
  expect(
    runTestSql(
      `SELECT count(*) FROM app.receivables WHERE recurrence_occurrence_id='${f.occurrenceId}'`,
    ),
  ).toBe("0");
});
test("M13 request→Field→receivable carries one tenant-safe lineage; manual debt has none", async () => {
  const f = await recurrenceFixture(user);
  const r = await convertOccurrence(user, {
    ...identity(f),
    occurrenceId: f.occurrenceId,
    expectedVersion: "1",
    target: { kind: "REQUEST" },
  });
  const requestId = r.resultIds[1];
  if (!requestId) throw Error("MISSING_REQUEST");
  await qualifyRequest(user, {
    ...identity(f),
    requestId,
    expectedVersion: "1",
  });
  const j = await convertRequestToField(user, {
    ...identity(f),
    requestId,
    expectedVersion: "2",
    title: "Revisão",
    addressSnapshot: "Rua 1",
  });
  const debt = await issueReceivable(user, {
    ...identity(f),
    customerId: f.customerId,
    source: { kind: "JOB", id: j.jobId },
    principalMinor: "10000",
    currency: "BRL",
    dueDate: "2027-01-31",
    description: "Revisão",
    installmentNo: 1,
  });
  expect(
    runTestSql(
      `SELECT recurrence_occurrence_id FROM app.receivables WHERE id='${debt.entityId}'`,
    ),
  ).toBe(f.occurrenceId);
  expect(
    await occurrenceLineage(user, {
      ...identity(f),
      occurrenceId: f.occurrenceId,
    }),
  ).toMatchObject({
    request_ids: [requestId],
    job_ids: [j.jobId],
    receivable_ids: [debt.entityId],
  });
  const manual = await issueReceivable(user, {
    ...identity(f),
    customerId: f.customerId,
    source: { kind: "MANUAL", key: randomUUID() },
    principalMinor: "10000",
    currency: "BRL",
    dueDate: "2027-01-31",
    description: "Manual",
    installmentNo: 1,
  });
  expect(
    runTestSql(
      `SELECT recurrence_occurrence_id IS NULL FROM app.receivables WHERE id='${manual.entityId}'`,
    ),
  ).toBe("t");
});
test("M13 direct Textile conversion creates complete draft and lineage atomically", async () => {
  const f = await recurrenceFixture(user);
  const r = await convertOccurrence(user, {
    ...identity(f),
    occurrenceId: f.occurrenceId,
    expectedVersion: "1",
    target: {
      kind: "TEXTILE",
      dueDate: "2027-02-01",
      templateVersion: "v1",
      items: [
        {
          position: 1,
          description: "Peça",
          unit: "UN",
          quantityScale: 0,
          plannedQuantity: "10",
        },
      ],
      operations: [{ sequenceNo: 1, name: "Corte", required: true }],
    },
  });
  expect(
    runTestSql(
      `SELECT recurrence_occurrence_id FROM app.production_orders WHERE id='${r.resultIds[1]}'`,
    ),
  ).toBe(f.occurrenceId);
});
test("M13 failed conversion rolls back destination, occurrence, audit and receipt; same key retries safely", async () => {
  const f = await recurrenceFixture(user),
    id = identity(f);
  await expect(
    convertOccurrence(user, {
      ...id,
      occurrenceId: f.occurrenceId,
      expectedVersion: "1",
      target: {
        kind: "TEXTILE",
        dueDate: "2027-02-01",
        templateVersion: "v1",
        items: [],
        operations: [],
      },
    }),
  ).rejects.toThrow("ITEMS_OPERATIONS_REQUIRED");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${id.clientOperationId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT status FROM app.recurrence_occurrences WHERE id='${f.occurrenceId}'`,
    ),
  ).toBe("DUE");
  await convertOccurrence(user, {
    ...id,
    occurrenceId: f.occurrenceId,
    expectedVersion: "1",
    target: { kind: "REQUEST" },
  });
  await expect(
    convertOccurrence(user, {
      ...id,
      occurrenceId: f.occurrenceId,
      expectedVersion: "1",
      target: { kind: "FIELD" },
    }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
});
test("M13 durable claimed SYSTEM generation commits facts, audit, next wakeup and DONE together", async () => {
  const f = await recurrenceFixture(user);
  const wanted = runTestSql(
    `SELECT id FROM app.outbox_messages WHERE payload->>'ruleId'='${f.ruleId}' ORDER BY created_at LIMIT 1`,
  );
  let found;
  for (let i = 0; i < 30 && !found; i++) {
    for (const claim of await claimOutbox(system)) {
      if (claim.id === wanted) found = claim;
      else
        await finalizeOutbox(system, claim, {
          kind: "PERMANENT",
          errorCode: "TEST_DRAIN",
        });
    }
  }
  if (!found) throw Error("MISSING_RECURRENCE_CLAIM");
  await processRecurrenceGeneration(system, found, Date.now() + 20000);
  expect(
    runTestSql(`SELECT status FROM app.outbox_messages WHERE id='${wanted}'`),
  ).toBe("DONE");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.outbox_messages WHERE payload->>'ruleId'='${f.ruleId}' AND status='READY' AND available_at>clock_timestamp()`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${found.token}' AND command_name='GenerateOccurrences'`,
    ),
  ).toBe("1");
  // A previous claim cannot create another effect after completion.
  await expect(
    processRecurrenceGeneration(system, found, Date.now() + 20000),
  ).resolves.toBeUndefined();
});
test("M13 expired SYSTEM claim produces no facts and cannot advance cursor", async () => {
  const f = await recurrenceFixture(user),
    wanted = runTestSql(
      `SELECT id FROM app.outbox_messages WHERE payload->>'ruleId'='${f.ruleId}' LIMIT 1`,
    );
  let found;
  for (let i = 0; i < 30 && !found; i++) {
    for (const claim of await claimOutbox(system)) {
      if (claim.id === wanted) found = claim;
      else
        await finalizeOutbox(system, claim, {
          kind: "PERMANENT",
          errorCode: "TEST_DRAIN",
        });
    }
  }
  if (!found) throw Error("MISSING_RECURRENCE_CLAIM");
  makeDue(found.id, true);
  const before = runTestSql(
    `SELECT generated_through FROM app.recurrence_rules WHERE id='${f.ruleId}'`,
  );
  await expect(
    processRecurrenceGeneration(system, found, Date.now() + 20000),
  ).rejects.toThrow();
  expect(
    runTestSql(
      `SELECT generated_through FROM app.recurrence_rules WHERE id='${f.ruleId}'`,
    ),
  ).toBe(before);
});

test("M13 SYSTEM generation with location needs no CRM grant and rejects forged rule, horizon and successor", async () => {
  const f = await recurrenceFixture(user);
  const loc = await addServiceLocation(user, {
    ...identity(f),
    customerId: f.customerId,
    label: "Matriz",
    addressLine: "Rua 1",
    city: "Apucarana",
    region: "PR",
  });
  const r = await createRecurrenceRule(user, {
    ...identity(f),
    customerId: f.customerId,
    serviceLocationId: loc.entityId,
    description: "Local selado",
    intervalUnit: "MONTH",
    intervalCount: 1,
    anchorDate: "2027-01-31",
    effectiveFrom: "2027-01-01",
  });
  const claim = await claimRule(r.entityId);
  const context = {
    mode: "SYSTEM" as const,
    systemOperation: "RECURRENCE" as const,
    organizationId: claim.organizationId,
    claimId: claim.id,
    claimToken: claim.token,
    claimGeneration: claim.generation,
    commandName: "GenerateOccurrences" as const,
  };
  await withTransactionContext(system, context, async (c) => {
    expect(
      (
        await c.query<{ n: string }>(
          "SELECT count(*) n FROM app.recurrence_rules WHERE id=$1",
          [f.ruleId],
        )
      ).rows[0]?.n,
    ).toBe("0");
  });
  await expect(
    withTransactionContext(system, context, (c) =>
      c.query(
        "UPDATE app.recurrence_rules SET generated_through='9999-12-31',version=version+1 WHERE id=$1",
        [r.entityId],
      ),
    ),
  ).rejects.toThrow("RECURRENCE_HORIZON_DENIED");
  await expect(
    withTransactionContext(system, context, (c) =>
      c.query(
        "INSERT INTO app.outbox_messages(id,organization_id,provenance_source,correlation_id,client_operation_id,scope,message_type,payload_version,payload,idempotency_key,available_at) VALUES($1,$2,'SYSTEM',$3,$4,'TENANT','RECURRENCE_GENERATE',1,$5::jsonb,'forged',clock_timestamp()+interval '1 day')",
        [
          randomUUID(),
          f.organizationId,
          claim.id,
          claim.token,
          JSON.stringify({
            ruleId: r.entityId,
            revisionNo: 1,
            throughDate: "9999-12-31",
          }),
        ],
      ),
    ),
  ).rejects.toMatchObject({ code: "42501" });
  await processRecurrenceGeneration(system, claim, Date.now() + 20000);
  expect(
    runTestSql(
      "SELECT count(*) FROM app.recurrence_occurrences WHERE rule_id='" +
        r.entityId +
        "'",
    ),
  ).toBe("3");
  expect(
    runTestSql(
      "SELECT has_table_privilege('app_system_runtime','app.service_locations','SELECT')",
    ),
  ).toBe("f");
});
test("M13 finalization failure rolls back generated facts, cursor, audit, receipt and successor", async () => {
  const original = await recurrenceFixture(user);
  const rule = await createRecurrenceRule(user, {
    ...identity(original),
    customerId: original.customerId,
    description: "Rollback completo",
    intervalUnit: "MONTH",
    intervalCount: 1,
    anchorDate: "2027-01-31",
    effectiveFrom: "2027-01-01",
  });
  const f = { ...original, ruleId: rule.entityId },
    claim = await claimRule(f.ruleId);
  const before = runTestSql(
    "SELECT generated_through FROM app.recurrence_rules WHERE id='" +
      f.ruleId +
      "'",
  );
  runTestSql(
    "ALTER TABLE app.command_receipts ADD CONSTRAINT m13_finalization_probe CHECK(client_operation_id<>'" +
      claim.token +
      "'::uuid OR command_name<>'FinalizeOutbox') NOT VALID",
  );
  try {
    await expect(
      processRecurrenceGeneration(system, claim, Date.now() + 20000),
    ).rejects.toThrow("m13_finalization_probe");
  } finally {
    runTestSql(
      "ALTER TABLE app.command_receipts DROP CONSTRAINT m13_finalization_probe",
    );
  }
  expect(
    runTestSql(
      "SELECT generated_through FROM app.recurrence_rules WHERE id='" +
        f.ruleId +
        "'",
    ),
  ).toBe(before);
  expect(
    runTestSql(
      "SELECT count(*) FROM app.command_receipts WHERE client_operation_id='" +
        claim.token +
        "' AND command_name IN ('GenerateOccurrences','FinalizeOutbox')",
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.recurrence_occurrences WHERE rule_id='${f.ruleId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      "SELECT count(*) FROM app.audit_events WHERE client_operation_id='" +
        claim.token +
        "' AND command_name='GenerateOccurrences'",
    ),
  ).toBe("0");
  expect(
    runTestSql(
      "SELECT count(*) FROM app.outbox_messages WHERE payload->>'ruleId'='" +
        f.ruleId +
        "' AND status='READY'",
    ),
  ).toBe("0");
  await processRecurrenceGeneration(system, claim, Date.now() + 20000);
});

test("M13 recurrence→request→accepted quote requires work before debt and keeps one commercial lineage", async () => {
  const f = await recurrenceFixture(user);
  const occurrence = await convertOccurrence(user, {
      ...identity(f),
      occurrenceId: f.occurrenceId,
      expectedVersion: "1",
      target: { kind: "REQUEST" },
    }),
    requestId = occurrence.resultIds[1];
  if (!requestId) throw Error("MISSING_REQUEST");
  await qualifyRequest(user, {
    ...identity(f),
    requestId,
    expectedVersion: "1",
  });
  const q = await convertRequest(user, {
    ...identity(f),
    requestId,
    expectedVersion: "2",
    templateVersion: "quote-v1",
    terms: "Condições",
  });
  await addQuoteItem(user, {
    ...identity(f),
    quoteId: q.quoteId,
    expectedVersion: "1",
    position: 1,
    description: "Revisão",
    unit: "UN",
    quantityScale: 0,
    quantity: "1",
    unitPriceMinor: "10000",
    discountMinor: "0",
  });
  await sendQuote(user, {
    ...identity(f),
    quoteId: q.quoteId,
    expectedVersion: "2",
    validUntil: new Date(Date.now() + 86400000).toISOString(),
  });
  let ready = false;
  for (let n = 0; n < 40 && !ready; n++)
    for (const claim of await claimOutbox(system)) {
      const message = await readClaimedOutbox(system, claim);
      if (message.message_type === "QUOTE_PDF") {
        await processQuotePdf(system, claim, Date.now() + 30000, {
          async put() {},
        });
        if (claim.organizationId === f.organizationId) ready = true;
      } else
        await finalizeOutbox(system, claim, {
          kind: "PERMANENT",
          errorCode: "TEST_DRAIN",
        });
    }
  if (!ready) throw Error("MISSING_QUOTE_PDF");
  const accepted = await acceptQuoteManual(user, {
    ...identity(f),
    quoteId: q.quoteId,
    expectedVersion: "3",
    acceptorName: "Cliente",
  });
  const debt = {
    ...identity(f),
    customerId: f.customerId,
    source: { kind: "QUOTE" as const, id: q.quoteId },
    principalMinor: "10000",
    currency: "BRL" as const,
    dueDate: "2027-02-01",
    description: "Revisão",
    installmentNo: 1,
  };
  await expect(issueReceivable(user, debt)).rejects.toThrow(
    "RECURRENCE_WORK_REQUIRED",
  );
  const job = await convertAcceptedQuoteToField(user, {
    ...identity(f),
    acceptanceId: accepted.entityId,
    expectedVersion: "1",
    title: "Revisão",
  });
  const issued = await issueReceivable(user, { ...debt, ...identity(f) });
  expect(
    await occurrenceLineage(user, {
      ...identity(f),
      occurrenceId: f.occurrenceId,
    }),
  ).toMatchObject({
    request_ids: [requestId],
    series_ids: [q.seriesId],
    job_ids: [job.jobId],
    receivable_ids: [issued.entityId],
  });
  expect(
    runTestSql(
      "SELECT count(*) FROM app_read.quote_opportunities WHERE series_id='" +
        q.seriesId +
        "'",
    ),
  ).toBe("1");
});
