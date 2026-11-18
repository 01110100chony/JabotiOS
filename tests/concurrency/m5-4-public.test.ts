import { randomUUID } from "node:crypto";
import { test, expect, afterAll } from "vitest";
import { runtimePool } from "../support/outbox";
import { publicFixture } from "../support/public-quotes";
import {
  acceptQuotePublic,
  resolvePresentedQuoteCapability,
  publicAcceptanceReceipt,
} from "../../src/server/customers-sales/public-quote";
import { runTestSql } from "../support/postgres";
const user = runtimePool("user", 6),
  system = runtimePool("system", 6),
  pub = runtimePool("public", 6);
afterAll(async () => {
  await Promise.all([user.end(), system.end(), pub.end()]);
});
test("PUBLIC_LINK exact double submit consumes once with immutable snapshot, own receipt and no USER/SYSTEM actor", async () => {
  const f = await publicFixture(user, system),
    cap = await f.capability(),
    view = await f.capability("VIEW_QUOTE");
  expect(
    (await resolvePresentedQuoteCapability(pub, view.token)).canAccept,
  ).toBe(false);
  expect(
    (await resolvePresentedQuoteCapability(pub, cap.token)).canAccept,
  ).toBe(true);
  const input = {
    token: cap.token,
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
    acceptorName: "Maria aceita",
    acceptorReference: "Cliente",
  };
  const [a, b] = await Promise.all([
    acceptQuotePublic(pub, input),
    acceptQuotePublic(pub, input),
  ]);
  expect(b).toEqual(a);
  expect(
    await publicAcceptanceReceipt(pub, cap.token, input.clientOperationId),
  ).toBe(true);
  await expect(
    acceptQuotePublic(pub, { ...input, acceptorName: "Outro nome" }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
  await expect(
    acceptQuotePublic(pub, { ...input, clientOperationId: randomUUID() }),
  ).rejects.toThrow("CAPABILITY_UNAVAILABLE");
  await expect(resolvePresentedQuoteCapability(pub, cap.token)).rejects.toThrow(
    "CAPABILITY_UNAVAILABLE",
  );
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_acceptances WHERE quote_id='${f.quoteId}' AND channel='PUBLIC_LINK'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE capability_id='${cap.id}' AND principal_mode='PUBLIC_CAPABILITY' AND actor_user_id IS NULL AND system_operation IS NULL`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.public_capabilities WHERE id='${cap.id}' AND consumed_at IS NOT NULL AND revoked_at IS NULL`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_acceptances a JOIN app.quotes q ON q.organization_id=a.organization_id AND q.id=a.quote_id WHERE q.id='${f.quoteId}' AND q.status='ACCEPTED' AND a.snapshot_sha256=q.snapshot_sha256 AND a.presented_snapshot=q.presented_snapshot`,
    ),
  ).toBe("1");
}, 60000);
import {
  revokeCapability,
  createQuoteRevision,
  sendQuote,
  acceptQuoteManual,
} from "../../src/server/customers-sales/quote-commands";

test("accept versus revoke coordinates the same series and produces one valid winner", async () => {
  const f = await publicFixture(user, system),
    cap = await f.capability();
  const result = await Promise.allSettled([
    acceptQuotePublic(pub, {
      token: cap.token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      acceptorName: "Cliente",
    }),
    revokeCapability(user, {
      ...f.identity(),
      capabilityId: cap.id,
      expectedVersion: "1",
      reason: "Revogação concorrente",
    }),
  ]);
  expect(result.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(
    runTestSql(
      `SELECT ((consumed_at IS NOT NULL)::integer+(revoked_at IS NOT NULL)::integer)::text FROM app.public_capabilities WHERE id='${cap.id}'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_acceptances WHERE quote_id='${f.quoteId}'`,
    ),
  ).toBe(result[0]?.status === "fulfilled" ? "1" : "0");
}, 60000);
test("new SENT revision races public acceptance; capabilities of two revisions never accept a series twice", async () => {
  const f = await publicFixture(user, system),
    old = await f.capability(),
    revision = await createQuoteRevision(user, {
      ...f.identity(),
      seriesId: f.seriesId,
      expectedVersion: "2",
    });
  const result = await Promise.allSettled([
    acceptQuotePublic(pub, {
      token: old.token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      acceptorName: "Cliente antigo",
    }),
    sendQuote(user, {
      ...f.identity(),
      quoteId: revision.quoteId,
      expectedVersion: "1",
      validUntil: new Date(Date.now() + 86400000).toISOString(),
    }),
  ]);
  expect(result.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  if (result[0]?.status === "fulfilled")
    expect(
      runTestSql(
        `SELECT status FROM app.quotes WHERE id='${revision.quoteId}'`,
      ),
    ).toBe("DRAFT");
  else {
    expect(
      runTestSql(`SELECT status FROM app.quotes WHERE id='${f.quoteId}'`),
    ).toBe("SUPERSEDED");
    await expect(
      acceptQuotePublic(pub, {
        token: old.token,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        acceptorName: "Cliente antigo",
      }),
    ).rejects.toThrow("CAPABILITY_UNAVAILABLE");
  }
  expect(
    Number(
      runTestSql(
        `SELECT count(*) FROM app.quote_acceptances WHERE series_id='${f.seriesId}'`,
      ),
    ),
  ).toBeLessThanOrEqual(1);
}, 60000);
test("manual and public acceptance cannot create two facts or consume a losing public capability", async () => {
  const f = await publicFixture(user, system),
    cap = await f.capability();
  const result = await Promise.allSettled([
    acceptQuotePublic(pub, {
      token: cap.token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      acceptorName: "Nome público",
    }),
    acceptQuoteManual(user, {
      ...f.identity(),
      quoteId: f.quoteId,
      expectedVersion: "3",
      acceptorName: "Nome manual",
    }),
  ]);
  expect(result.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_acceptances WHERE series_id='${f.seriesId}'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT (consumed_at IS NOT NULL)::text FROM app.public_capabilities WHERE id='${cap.id}'`,
    ),
  ).toBe(result[0]?.status === "fulfilled" ? "true" : "false");
}, 60000);
test("public audit failure rolls back acceptance, quote, receipt and capability consumption; retry recovers", async () => {
  const f = await publicFixture(user, system),
    cap = await f.capability(),
    operation = randomUUID(),
    input = {
      token: cap.token,
      clientOperationId: operation,
      correlationId: randomUUID(),
      acceptorName: "Cliente rollback",
    };
  runTestSql(
    `CREATE FUNCTION app_private.test_public_audit_failure()RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.client_operation_id='${operation}'::uuid THEN RAISE EXCEPTION 'TEST_PUBLIC_ROLLBACK';END IF;RETURN NEW;END $f$;CREATE TRIGGER test_public_audit_failure BEFORE INSERT ON app.audit_events FOR EACH ROW EXECUTE FUNCTION app_private.test_public_audit_failure();`,
  );
  try {
    await expect(acceptQuotePublic(pub, input)).rejects.toThrow(
      "TEST_PUBLIC_ROLLBACK",
    );
  } finally {
    runTestSql(
      "DROP TRIGGER test_public_audit_failure ON app.audit_events;DROP FUNCTION app_private.test_public_audit_failure();",
    );
  }
  expect(
    runTestSql(`SELECT status FROM app.quotes WHERE id='${f.quoteId}'`),
  ).toBe("SENT");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_acceptances WHERE quote_id='${f.quoteId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${operation}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.public_capabilities WHERE id='${cap.id}' AND consumed_at IS NULL AND version=1`,
    ),
  ).toBe("1");
  await acceptQuotePublic(pub, input);
}, 60000);
test("two live acceptance tokens of one quote have one winner and cannot read each other receipt", async () => {
  const f = await publicFixture(user, system),
    a = await f.capability(),
    b = await f.capability(),
    opA = randomUUID(),
    opB = randomUUID();
  const result = await Promise.allSettled([
    acceptQuotePublic(pub, {
      token: a.token,
      clientOperationId: opA,
      correlationId: randomUUID(),
      acceptorName: "Cliente A",
    }),
    acceptQuotePublic(pub, {
      token: b.token,
      clientOperationId: opB,
      correlationId: randomUUID(),
      acceptorName: "Cliente B",
    }),
  ]);
  expect(result.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(await publicAcceptanceReceipt(pub, a.token, opB)).toBe(false);
  expect(await publicAcceptanceReceipt(pub, b.token, opA)).toBe(false);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.public_capabilities WHERE quote_id='${f.quoteId}' AND consumed_at IS NOT NULL`,
    ),
  ).toBe("1");
}, 60000);
test("deferred failure at COMMIT reverses already-consumed capability and every acceptance effect", async () => {
  const f = await publicFixture(user, system),
    cap = await f.capability(),
    operation = randomUUID(),
    input = {
      token: cap.token,
      clientOperationId: operation,
      correlationId: randomUUID(),
      acceptorName: "Cliente commit",
    };
  runTestSql(
    `CREATE FUNCTION app_private.test_public_commit_failure()RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.client_operation_id='${operation}'::uuid THEN RAISE EXCEPTION 'TEST_PUBLIC_COMMIT_ROLLBACK';END IF;RETURN NEW;END $f$;CREATE CONSTRAINT TRIGGER test_public_commit_failure AFTER INSERT ON app.audit_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.test_public_commit_failure();`,
  );
  try {
    await expect(acceptQuotePublic(pub, input)).rejects.toThrow(
      "TEST_PUBLIC_COMMIT_ROLLBACK",
    );
  } finally {
    runTestSql(
      "DROP TRIGGER test_public_commit_failure ON app.audit_events;DROP FUNCTION app_private.test_public_commit_failure();",
    );
  }
  expect(
    runTestSql(`SELECT status FROM app.quotes WHERE id='${f.quoteId}'`),
  ).toBe("SENT");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_acceptances WHERE quote_id='${f.quoteId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${operation}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${operation}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.public_capabilities WHERE id='${cap.id}' AND consumed_at IS NULL AND version=1`,
    ),
  ).toBe("1");
  await acceptQuotePublic(pub, input);
}, 60000);
import {
  issueQuoteCapability,
  generateQuoteCapabilityToken,
} from "../../src/server/customers-sales/quote-commands";
import { claimOutbox } from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
import { withTransactionContext } from "../../src/server/db/transaction-context";
test("capabilities for superseded and current revisions can produce only the current acceptance", async () => {
  const f = await publicFixture(user, system),
    old = await f.capability(),
    revision = await createQuoteRevision(user, {
      ...f.identity(),
      seriesId: f.seriesId,
      expectedVersion: "2",
    });
  await sendQuote(user, {
    ...f.identity(),
    quoteId: revision.quoteId,
    expectedVersion: "1",
    validUntil: new Date(Date.now() + 86400000).toISOString(),
  });
  for (const claim of await claimOutbox(system, 20))
    await processQuotePdf(system, claim, Date.now() + 30000, {
      async put() {},
    });
  const token = generateQuoteCapabilityToken();
  await issueQuoteCapability(user, {
    ...f.identity(),
    quoteId: revision.quoteId,
    action: "ACCEPT_QUOTE",
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    token,
  });
  const result = await Promise.allSettled([
    acceptQuotePublic(pub, {
      token: old.token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      acceptorName: "Cliente",
    }),
    acceptQuotePublic(pub, {
      token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      acceptorName: "Cliente",
    }),
  ]);
  expect(result[0]?.status).toBe("rejected");
  expect(result[1]?.status).toBe("fulfilled");
  expect(
    runTestSql(
      `SELECT quote_id FROM app.quote_acceptances WHERE series_id='${f.seriesId}'`,
    ),
  ).toBe(revision.quoteId);
}, 60000);
test("capability expiry while blocked on root is rechecked after lock wait; no partial effect", async () => {
  const f = await publicFixture(user, system),
    cap = await f.capability();
  let release = () => {},
    held = () => {};
  const unlocked = new Promise<void>((r) => {
      release = r;
    }),
    locked = new Promise<void>((r) => {
      held = r;
    });
  const blocker = withTransactionContext(
    user,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: f.userId,
      commandName: "SendQuote",
    },
    async (c) => {
      await c.query("SELECT app_private.lock_organization()");
      held();
      await unlocked;
    },
  );
  await locked;
  const accept = acceptQuotePublic(pub, {
    token: cap.token,
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
    acceptorName: "Cliente",
  });
  const observed = accept.catch((error) => error);
  try {
    let waiting = false;
    for (let n = 0; n < 10 && !waiting; n++) {
      waiting =
        runTestSql(
          "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='app_public_runtime' AND wait_event_type='Lock')",
        ) === "t";
      if (!waiting) await new Promise((r) => setTimeout(r, 25));
    }
    expect(waiting).toBe(true);
    runTestSql(
      `ALTER TABLE app.public_capabilities DISABLE TRIGGER capability_guard;UPDATE app.public_capabilities SET expires_at=now()-interval '1 second' WHERE id='${cap.id}';ALTER TABLE app.public_capabilities ENABLE TRIGGER capability_guard;`,
    );
  } finally {
    release();
    await blocker;
  }
  expect(await observed).toBeInstanceOf(Error);
  await expect(accept).rejects.toThrow("CAPABILITY_UNAVAILABLE");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_acceptances WHERE quote_id='${f.quoteId}'`,
    ),
  ).toBe("0");
  expect(
    runTestSql(
      `SELECT (consumed_at IS NULL)::text FROM app.public_capabilities WHERE id='${cap.id}'`,
    ),
  ).toBe("true");
}, 60000);
