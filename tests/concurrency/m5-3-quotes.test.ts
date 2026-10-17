import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool, outboxFixture } from "../support/outbox";
import { runTestSql } from "../support/postgres";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  createQuoteSeries,
  addQuoteItem,
  sendQuote,
  acceptQuoteManual,
  createQuoteRevision,
  cancelQuote,
  rejectQuote,
  editDraftQuote,
} from "../../src/server/customers-sales/quote-commands";
import { quoteSeriesHistory } from "../../src/server/customers-sales/quote-queries";
import {
  claimOutbox,
  readClaimedOutbox,
  finalizeOutbox,
  type OutboxClaim,
} from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
import type { QuotePdfStore } from "../../src/server/files/quote-pdf-store";
const user = runtimePool("user", 8),
  system = runtimePool("system", 8);
let f: Awaited<ReturnType<typeof outboxFixture>>, customerId: string;
const identity = () => ({
  organizationId: f.organizationId,
  verifiedUserId: f.userId,
  clientOperationId: randomUUID(),
  correlationId: randomUUID(),
});
const until = () => new Date(Date.now() + 86400000).toISOString();
const objects = new Map<string, Buffer>();
const store: QuotePdfStore = {
  async put(o, bytes) {
    const old = objects.get(o.id);
    if (old && !old.equals(bytes)) throw Error("OVERWRITE_ATTEMPT");
    objects.set(o.id, Buffer.from(bytes));
  },
};
beforeAll(async () => {
  f = await outboxFixture(user);
  customerId = (
    await createCustomer(user, {
      ...identity(),
      displayName: "Cliente selado",
      kind: "PERSON",
    })
  ).entityId;
});
afterAll(async () => {
  await Promise.all([user.end(), system.end()]);
});
async function draft() {
  const q = await createQuoteSeries(user, {
    ...identity(),
    customerId,
    templateVersion: "quote-v1",
    terms: "Condição original",
  });
  await addQuoteItem(user, {
    ...identity(),
    quoteId: q.quoteId,
    expectedVersion: "1",
    position: 1,
    description: "Serviço preservado",
    unit: "M",
    quantityScale: 3,
    quantity: "0.125",
    unitPriceMinor: "100",
    discountMinor: "1",
  });
  return q;
}
async function issue() {
  const q = await draft();
  await sendQuote(user, {
    ...identity(),
    quoteId: q.quoteId,
    expectedVersion: "2",
    validUntil: until(),
  });
  return q;
}
async function claim(quoteId: string): Promise<OutboxClaim> {
  const id = runTestSql(
    `SELECT id FROM app.outbox_messages WHERE organization_id='${f.organizationId}' AND message_type='QUOTE_PDF' AND payload->>'quoteId'='${quoteId}'`,
  );
  for (let attempt = 0; attempt < 20; attempt++) {
    const claims = await claimOutbox(system, 20);
    let found: OutboxClaim | undefined;
    for (const c of claims) {
      if (c.id === id) {
        found = c;
        continue;
      }
      const m = await readClaimedOutbox(system, c);
      if (m.message_type === "QUOTE_PDF")
        await processQuotePdf(system, c, Date.now() + 30000, store);
      else await finalizeOutbox(system, c, { kind: "DONE" });
    }
    if (found) return found;
    if (!claims.length) break;
  }
  throw Error("CLAIM_MISSING");
}
async function pdf(quoteId: string) {
  const c = await claim(quoteId);
  await processQuotePdf(system, c, Date.now() + 30000, store);
  return c;
}
test("SendQuote seals exact half-up snapshot, queues once, rejects edits and accepts only after READY PDF; manual replay returns one acceptance", async () => {
  const q = await draft(),
    input = {
      ...identity(),
      quoteId: q.quoteId,
      expectedVersion: "2",
      validUntil: until(),
    };
  const first = await sendQuote(user, input);
  expect(await sendQuote(user, input)).toEqual({ ...first, replayed: true });
  await expect(
    editDraftQuote(user, {
      ...identity(),
      quoteId: q.quoteId,
      expectedVersion: "3",
      terms: "Rewrite",
      customerNameSnapshot: "Cliente selado",
      templateVersion: "quote-v1",
    }),
  ).rejects.toThrow("QUOTE_NOT_DRAFT");
  const acceptance = {
    ...identity(),
    quoteId: q.quoteId,
    expectedVersion: "3",
    acceptorName: "Cliente",
  };
  await expect(acceptQuoteManual(user, acceptance)).rejects.toThrow(
    "QUOTE_PDF_NOT_READY",
  );
  await pdf(q.quoteId);
  const results = await Promise.all([
    acceptQuoteManual(user, acceptance),
    acceptQuoteManual(user, acceptance),
  ]);
  expect(results[0]?.entityId).toBe(results[1]?.entityId);
  const history = await quoteSeriesHistory(user, {
    ...identity(),
    seriesId: q.seriesId,
  });
  expect(history[0]?.status).toBe("ACCEPTED");
  expect(
    runTestSql(
      `SELECT total_minor::text||'|'||(presented_snapshot->'items'->0->>'quantity')||'|'||(presented_snapshot->'items'->0->>'lineTotalMinor') FROM app.quotes WHERE id='${q.quoteId}'`,
    ),
  ).toBe("12|0.125|12");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_acceptances WHERE series_id='${q.seriesId}'`,
    ),
  ).toBe("1");
  await expect(
    acceptQuoteManual(user, { ...acceptance, acceptorName: "Different" }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
  expect(
    (
      await acceptQuoteManual(user, {
        ...acceptance,
        clientOperationId: randomUUID(),
      })
    ).entityId,
  ).toBe(results[0]?.entityId);
});
test("PDF metadata/audit/receipt and outbox DONE share one transaction; generic finalization cannot bypass READY", async () => {
  const q = await issue(),
    c = await claim(q.quoteId);
  await expect(finalizeOutbox(system, c, { kind: "DONE" })).rejects.toThrow(
    "QUOTE_PDF_NOT_READY",
  );
  await processQuotePdf(system, c, Date.now() + 30000, store);
  expect(
    runTestSql(`SELECT status FROM app.outbox_messages WHERE id='${c.id}'`),
  ).toBe("DONE");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${c.token}' AND command_name='FinalizeQuotePdf'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${c.token}' AND command_name IN ('FinalizeQuotePdf','FinalizeOutbox')`,
    ),
  ).toBe("2");
});
test("stale claim after external write exposes no READY/final audit/receipt/DONE; new claim reuses same immutable key and bytes", async () => {
  const q = await issue(),
    c = await claim(q.quoteId);
  const stale: QuotePdfStore = {
    async put(o, b, h, s) {
      await store.put(o, b, h, s);
      runTestSql(
        `ALTER TABLE app.outbox_messages DISABLE TRIGGER outbox_guard;UPDATE app.outbox_messages SET lease_until=now()-interval '1 second' WHERE id='${c.id}';ALTER TABLE app.outbox_messages ENABLE TRIGGER outbox_guard;`,
      );
    },
  };
  await expect(
    processQuotePdf(system, c, Date.now() + 30000, stale),
  ).rejects.toThrow();
  expect(
    runTestSql(
      `SELECT count(*) FROM app.stored_objects o JOIN app.quote_attachments a ON a.stored_object_id=o.id WHERE a.quote_id='${q.quoteId}' AND o.status='READY'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${c.token}' AND command_name='FinalizeQuotePdf'`,
    ),
  ).toBe("0");
  const next = await claim(q.quoteId);
  expect(next.token).not.toBe(c.token);
  await processQuotePdf(system, next, Date.now() + 30000, store);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_attachments WHERE quote_id='${q.quoteId}' AND purpose='PDF'`,
    ),
  ).toBe("1");
});
test("new revision supersedes previous eligibility and accepting a series prevents later sending, including send-vs-accept race", async () => {
  const q = await issue();
  await pdf(q.quoteId);
  const revision = await createQuoteRevision(user, {
    ...identity(),
    seriesId: q.seriesId,
    expectedVersion: "2",
  });
  const results = await Promise.allSettled([
    sendQuote(user, {
      ...identity(),
      quoteId: revision.quoteId,
      expectedVersion: "1",
      validUntil: until(),
    }),
    acceptQuoteManual(user, {
      ...identity(),
      quoteId: q.quoteId,
      expectedVersion: "3",
      acceptorName: "Cliente",
    }),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const history = await quoteSeriesHistory(user, {
    ...identity(),
    seriesId: q.seriesId,
  });
  if (history.some((x) => x.status === "ACCEPTED")) {
    expect(history.find((x) => x.id === revision.quoteId)?.status).toBe(
      "DRAFT",
    );
  } else {
    expect(history.find((x) => x.id === q.quoteId)?.status).toBe("SUPERSEDED");
    await expect(
      acceptQuoteManual(user, {
        ...identity(),
        quoteId: q.quoteId,
        expectedVersion: "4",
        acceptorName: "Cliente",
      }),
    ).rejects.toThrow("QUOTE_INELIGIBLE");
    await pdf(revision.quoteId);
  }
});
test("expiry prevents acceptance; Reject/Cancel are named terminal transitions preserving sealed snapshots", async () => {
  for (const command of [rejectQuote, cancelQuote]) {
    const q = await issue();
    await pdf(q.quoteId);
    const before = runTestSql(
      `SELECT encode(snapshot_sha256,'hex') FROM app.quotes WHERE id='${q.quoteId}'`,
    );
    await command(user, {
      ...identity(),
      quoteId: q.quoteId,
      expectedVersion: "3",
      reason: "Motivo autorizado",
    });
    expect(
      runTestSql(
        `SELECT encode(snapshot_sha256,'hex') FROM app.quotes WHERE id='${q.quoteId}'`,
      ),
    ).toBe(before);
    await expect(
      acceptQuoteManual(user, {
        ...identity(),
        quoteId: q.quoteId,
        expectedVersion: "4",
        acceptorName: "Cliente",
      }),
    ).rejects.toThrow("QUOTE_INELIGIBLE");
  }
  const q = await issue();
  await pdf(q.quoteId);
  runTestSql(
    `ALTER TABLE app.quotes DISABLE TRIGGER quotes_guard;UPDATE app.quotes SET valid_until=sent_at+interval '1 millisecond' WHERE id='${q.quoteId}';ALTER TABLE app.quotes ENABLE TRIGGER quotes_guard;`,
  );
  await expect(
    acceptQuoteManual(user, {
      ...identity(),
      quoteId: q.quoteId,
      expectedVersion: "3",
      acceptorName: "Cliente",
    }),
  ).rejects.toThrow("QUOTE_INELIGIBLE");
});
test("expired PDF reservation is rejected and replaced under a new claim without overwriting original bytes", async () => {
  const q = await issue(),
    first = await claim(q.quoteId);
  let originalId = "";
  await expect(
    processQuotePdf(system, first, Date.now() + 30000, {
      async put(o, b, h, s) {
        originalId = o.id;
        await store.put(o, b, h, s);
        throw Error("UNKNOWN_STORAGE_RESULT");
      },
    }),
  ).rejects.toThrow("UNKNOWN_STORAGE_RESULT");
  runTestSql(
    `ALTER TABLE app.stored_objects DISABLE TRIGGER object_guard;UPDATE app.stored_objects SET expires_at=now()-interval '1 second' WHERE id='${originalId}';ALTER TABLE app.stored_objects ENABLE TRIGGER object_guard;ALTER TABLE app.outbox_messages DISABLE TRIGGER outbox_guard;UPDATE app.outbox_messages SET lease_until=now()-interval '1 second' WHERE id='${first.id}';ALTER TABLE app.outbox_messages ENABLE TRIGGER outbox_guard;`,
  );
  const next = await claim(q.quoteId);
  await processQuotePdf(system, next, Date.now() + 30000, store);
  expect(
    runTestSql(
      `SELECT string_agg(o.status,',' ORDER BY o.status) FROM app.stored_objects o JOIN app.quote_attachments a ON a.stored_object_id=o.id AND a.organization_id=o.organization_id WHERE a.quote_id='${q.quoteId}' AND a.purpose='PDF'`,
    ),
  ).toBe("READY,REJECTED");
  expect(objects.has(originalId)).toBe(true);
});
test("SendQuote audit failure rolls back new seal, supersession, outbox and receipt together", async () => {
  const old = await issue(),
    revision = await createQuoteRevision(user, {
      ...identity(),
      seriesId: old.seriesId,
      expectedVersion: "2",
    }),
    operation = randomUUID();
  runTestSql(
    `CREATE FUNCTION app_private.test_m5_send_failure()RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.client_operation_id='${operation}'::uuid THEN RAISE EXCEPTION 'TEST_SEND_AUDIT_ROLLBACK';END IF;RETURN NEW;END $f$;CREATE TRIGGER test_m5_send_failure BEFORE INSERT ON app.audit_events FOR EACH ROW EXECUTE FUNCTION app_private.test_m5_send_failure();`,
  );
  try {
    await expect(
      sendQuote(user, {
        ...identity(),
        clientOperationId: operation,
        quoteId: revision.quoteId,
        expectedVersion: "1",
        validUntil: until(),
      }),
    ).rejects.toThrow("TEST_SEND_AUDIT_ROLLBACK");
  } finally {
    runTestSql(
      "DROP TRIGGER test_m5_send_failure ON app.audit_events;DROP FUNCTION app_private.test_m5_send_failure();",
    );
  }
  expect(
    runTestSql(`SELECT status FROM app.quotes WHERE id='${old.quoteId}'`),
  ).toBe("SENT");
  expect(
    runTestSql(`SELECT status FROM app.quotes WHERE id='${revision.quoteId}'`),
  ).toBe("DRAFT");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.outbox_messages WHERE payload->>'quoteId'='${revision.quoteId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${operation}'`,
    ),
  ).toBe("0");
  await pdf(old.quoteId);
});
test("failure at final queue write rolls back READY, final PDF audit and both final receipts; exact retry recovers", async () => {
  const q = await issue(),
    c = await claim(q.quoteId);
  runTestSql(
    `CREATE FUNCTION app_private.test_m5_done_failure()RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.id='${c.id}'::uuid AND NEW.status='DONE' THEN RAISE EXCEPTION 'TEST_PDF_FINALIZATION_ROLLBACK';END IF;RETURN NEW;END $f$;CREATE TRIGGER zzz_test_m5_done_failure BEFORE UPDATE ON app.outbox_messages FOR EACH ROW EXECUTE FUNCTION app_private.test_m5_done_failure();`,
  );
  try {
    await expect(
      processQuotePdf(system, c, Date.now() + 30000, store),
    ).rejects.toThrow("TEST_PDF_FINALIZATION_ROLLBACK");
  } finally {
    runTestSql(
      "DROP TRIGGER zzz_test_m5_done_failure ON app.outbox_messages;DROP FUNCTION app_private.test_m5_done_failure();",
    );
  }
  expect(
    runTestSql(
      `SELECT count(*) FROM app.stored_objects o JOIN app.quote_attachments a ON a.stored_object_id=o.id AND a.organization_id=o.organization_id WHERE a.quote_id='${q.quoteId}' AND o.status='READY'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${c.token}' AND command_name='FinalizeQuotePdf'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${c.token}' AND command_name IN ('FinalizeQuotePdf','FinalizeOutbox')`,
    ),
  ).toBe("0");
  expect(
    runTestSql(`SELECT status FROM app.outbox_messages WHERE id='${c.id}'`),
  ).toBe("CLAIMED");
  await processQuotePdf(system, c, Date.now() + 30000, store);
  expect(
    runTestSql(`SELECT status FROM app.outbox_messages WHERE id='${c.id}'`),
  ).toBe("DONE");
});
