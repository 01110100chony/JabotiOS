import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import { runTestSql } from "../support/postgres";
import {
  externalFinanceFixture,
  type ExternalFinanceFixture,
} from "../support/external-finance";
import { financeIdentity as identity, financeMember } from "../support/finance";
import { financeQuery } from "../../src/server/finance/receivable-queries";
import { reservePaymentUpload } from "../../src/server/finance/payment-files";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { DomainCommandError } from "../../src/server/access/organization-commands";
import {
  openReconciliationCase,
  rejectInvalidEvidence,
} from "../../src/server/finance/reconciliation";
import {
  applyWebhookFacts,
  claimInbox,
  finalizeInbox,
  persistVerifiedWebhook,
  purgeRawPayload,
  replayInbox,
  type InboxClaim,
} from "../../src/server/platform/inbox";
import { processInboxBatch } from "../../src/server/platform/inbox-processor";
import type {
  Confirmation,
  PaymentProvider,
  ProviderFact,
} from "../../src/server/finance/payment-provider";

const user = runtimePool("user", 3),
  system = runtimePool("system", 3);
afterAll(() => Promise.all([user.end(), system.end()]));
beforeAll(async () => {
  for (let batch = 0; batch < 30; batch++) {
    const claims = await claimInbox(system);
    if (!claims.length) return;
    for (const claim of claims)
      await finalizeInbox(system, claim, "PERMANENT", "TEST_QUEUE_DRAIN");
  }
  throw Error("FIXTURE_QUEUE_NOT_DRAINED");
});

function confirmation(f: ExternalFinanceFixture): Confirmation {
  return {
    kind: "CONFIRMATION",
    paymentResourceId: randomUUID(),
    customerId: f.customerId,
    currency: "BRL",
    grossMinor: "10000",
    confirmedAt: "2026-09-01T12:00:00Z",
    method: "PIX",
    payerName: "Cliente",
    evidenceReference: randomUUID(),
  };
}
async function persist(f: ExternalFinanceFixture, fact: ProviderFact) {
  const signed = f.provider.sign(fact);
  const inbox = await persistVerifiedWebhook(
    system,
    f.provider,
    signed.raw,
    signed.signature,
  );
  return { ...inbox, signed };
}
async function claimSpecific(id: string): Promise<InboxClaim> {
  for (let batch = 0; batch < 30; batch++) {
    const claims = await claimInbox(system);
    const target = claims.find((claim) => claim.id === id);
    for (const claim of claims)
      if (claim.id !== id)
        await finalizeInbox(system, claim, "PERMANENT", "TEST_QUEUE_DRAIN");
    if (target) return target;
    if (!claims.length) break;
  }
  throw Error("FIXTURE_INBOX_CLAIM_NOT_FOUND");
}
async function state(f: ExternalFinanceFixture, inboxId: string) {
  return financeQuery(user, identity(f), "InboxEvidence", async (c) => {
    const row = (
      await c.query<{
        id: string;
        version: string;
        integration_account_id: string;
        external_event_key: string;
        payload_sha256: string;
        minimal_evidence: unknown;
        status: string;
        attempts: number;
        retry_limit: number;
        claim_generation: string;
        claim_token: string | null;
        lease_until: string | null;
        available_ms: string;
        has_raw: boolean;
        raw_purged_at: string | null;
      }>(
        "SELECT id,version::text,integration_account_id,external_event_key,encode(payload_sha256,'hex') payload_sha256,minimal_evidence,status,attempts,retry_limit,claim_generation::text,claim_token::text,lease_until::text,(extract(epoch FROM available_at)*1000)::text available_ms,raw_payload IS NOT NULL has_raw,raw_purged_at::text FROM app.webhook_inbox WHERE id=$1",
        [inboxId],
      )
    ).rows[0];
    if (!row) throw Error("FIXTURE_INBOX_NOT_FOUND");
    return row;
  });
}
async function serverMilliseconds() {
  const row = (
    await system.query<{ ms: string }>(
      "SELECT (extract(epoch FROM clock_timestamp())*1000)::text ms",
    )
  ).rows[0];
  if (!row) throw Error("FIXTURE_CLOCK_UNAVAILABLE");
  return Number(row.ms);
}
function clockFixture(
  id: string,
  columns: "available_at" | "raw_times" | "raw_ttl",
) {
  if (!/^[0-9a-f-]{36}$/u.test(id)) throw Error("INVALID_FIXTURE_UUID");
  const change =
    columns === "available_at"
      ? "available_at=now()-interval '1 second'"
      : columns === "raw_times"
        ? "received_at=now()-interval '40 days',raw_purge_after=now()-interval '10 days'"
        : "raw_purge_after=now()+interval '1 day'";
  // Fake time only. Domain states, attempt counters and generation use commands.
  runTestSql(`BEGIN;ALTER TABLE app.webhook_inbox DISABLE TRIGGER inbox_guard;
    UPDATE app.webhook_inbox SET ${change} WHERE id='${id}';
    ALTER TABLE app.webhook_inbox ENABLE TRIGGER inbox_guard;COMMIT;`);
}
function receiptHoldFixture(
  f: ExternalFinanceFixture,
  objectId: string,
  held: boolean,
) {
  if (!/^[0-9a-f-]{36}$/u.test(objectId)) throw Error("INVALID_FIXTURE_UUID");
  // M16 owns hold administration. Only this synthetic receipt metadata changes.
  runTestSql(`BEGIN;ALTER TABLE app.stored_objects DISABLE TRIGGER object_guard;
    UPDATE app.stored_objects SET legal_hold=${held ? "true" : "false"},version=version+1,updated_at=now()
    WHERE organization_id='${f.organizationId}' AND id='${objectId}';
    ALTER TABLE app.stored_objects ENABLE TRIGGER object_guard;COMMIT;`);
}
function durableIdentity(row: Awaited<ReturnType<typeof state>>) {
  return {
    id: row.id,
    account: row.integration_account_id,
    eventKey: row.external_event_key,
    hash: row.payload_sha256,
    evidence: row.minimal_evidence,
  };
}

test("eight transient attempts persist bounded jitter, stop at terminal, and OWNER replay preserves identity/counters", async () => {
  const f = await externalFinanceFixture(user),
    inbox = await persist(f, confirmation(f));
  const original = durableIdentity(await state(f, inbox.id));
  const bases = [15000, 30000, 60000, 120000, 240000, 480000, 900000];
  const tokens = new Set<string>();
  for (let attempt = 1; attempt <= 8; attempt++) {
    const claim = await claimSpecific(inbox.id);
    expect(claim.generation).toBe(String(attempt));
    expect(tokens.has(claim.token)).toBe(false);
    tokens.add(claim.token);
    const before = await serverMilliseconds();
    const result = await finalizeInbox(
      system,
      claim,
      "TRANSIENT",
      "PROVIDER_TIMEOUT",
    );
    const after = await serverMilliseconds(),
      row = await state(f, inbox.id);
    expect(row.attempts).toBe(attempt);
    expect(row.retry_limit).toBe(8);
    expect(row.claim_generation).toBe(String(attempt));
    expect(row.claim_token).toBeNull();
    expect(row.lease_until).toBeNull();
    expect(durableIdentity(row)).toEqual(original);
    if (attempt < 8) {
      const base = bases[attempt - 1];
      if (base === undefined) throw Error("MISSING_RETRY_ORACLE");
      expect(result.outcome).toBe("READY");
      expect(row.status).toBe("READY");
      expect(Number(row.available_ms) - before).toBeGreaterThanOrEqual(
        base - 2,
      );
      expect(Number(row.available_ms) - after).toBeLessThanOrEqual(
        base * 1.2 + 2,
      );
      clockFixture(inbox.id, "available_at");
    } else {
      expect(result.outcome).toBe("TERMINAL");
      expect(row.status).toBe("TERMINAL");
    }
  }
  expect(
    (await claimInbox(system)).some((claim) => claim.id === inbox.id),
  ).toBe(false);
  const terminal = await state(f, inbox.id),
    manager = financeMember(f.organizationId, "MANAGER");
  const replay = {
    ...identity(f),
    inboxId: inbox.id,
    expectedVersion: terminal.version,
    reason: "Falha transitória resolvida",
  };
  await expect(
    replayInbox(user, { ...replay, verifiedUserId: manager.userId }),
  ).rejects.toThrow();
  expect(await state(f, inbox.id)).toEqual(terminal);
  expect((await replayInbox(user, replay)).replayed).toBe(false);
  expect((await replayInbox(user, replay)).replayed).toBe(true);
  const ready = await state(f, inbox.id);
  expect(ready.status).toBe("READY");
  expect(ready.attempts).toBe(8);
  expect(ready.retry_limit).toBe(16);
  expect(ready.claim_generation).toBe("8");
  expect(durableIdentity(ready)).toEqual(original);
  const claim = await claimSpecific(inbox.id);
  expect(claim.generation).toBe("9");
  expect(tokens.has(claim.token)).toBe(false);
  await finalizeInbox(system, claim, "PERMANENT", "INVALID_PROVIDER_EVIDENCE");
  expect((await state(f, inbox.id)).attempts).toBe(9);
}, 60000);

test("raw purge requires approved policy, elapsed TTL, no pending reconciliation or held receipt, preserves dedupe and permits semantic replay", async () => {
  const f = await externalFinanceFixture(user),
    fact = confirmation(f),
    inbox = await persist(f, fact);
  await finalizeInbox(
    system,
    await claimSpecific(inbox.id),
    "PERMANENT",
    "INVALID_PROVIDER_EVIDENCE",
  );
  // A later delivery establishes the economic identity while the original inbox
  // remains terminal and eligible for controlled replay after its raw purge.
  const confirmed = await persist(f, fact);
  const applied = await applyWebhookFacts(
    system,
    await claimSpecific(confirmed.id),
    f.provider,
  );
  expect(applied.outcome).toBe("PROCESSED");
  const paymentId = applied.resultIds[0];
  if (!paymentId) throw Error("FIXTURE_CONFIRMED_PAYMENT_NOT_FOUND");
  const receipt = await reservePaymentUpload(user, {
    ...identity(f),
    paymentId,
    declaredMime: "image/png",
    reservedBytes: "200",
  });
  clockFixture(inbox.id, "raw_times");
  const original = durableIdentity(await state(f, inbox.id));
  const purge = async () =>
    purgeRawPayload(user, {
      ...identity(f),
      inboxId: inbox.id,
      expectedVersion: (await state(f, inbox.id)).version,
      reason: "Remoção de payload conforme política aprovada",
    });
  await expect(purge()).rejects.toThrow("RAW_PURGE_DENIED");
  // Policy approval is a synthetic prerequisite; M16 owns the approval command.
  runTestSql(`UPDATE app.retention_policies SET status='APPROVED',raw_days=30,
    basis_reference='synthetic-m12-retention-fixture',approved_at=now(),version=version+1
    WHERE organization_id='${f.organizationId}' AND data_class='RAW_PROVIDER' AND status='DRAFT'`);
  clockFixture(inbox.id, "raw_ttl");
  await expect(purge()).rejects.toThrow("RAW_PURGE_DENIED");
  clockFixture(inbox.id, "raw_times");
  const pending = await openReconciliationCase(user, {
    ...identity(f),
    integrationAccountId: f.accountId,
    resourceId: randomUUID(),
    reason: "PAYMENT_IDENTITY_UNRESOLVED",
    evidenceSummary: "Pendência operacional bloqueia descarte",
  });
  await expect(purge()).rejects.toThrow("RAW_PURGE_DENIED");
  expect((await state(f, inbox.id)).has_raw).toBe(true);
  await rejectInvalidEvidence(user, {
    ...identity(f),
    caseId: pending.entityId,
    expectedVersion: "1",
    evidenceReference: "verified-no-further-investigation",
    resolutionNote: "Pendência concluída sem vínculo financeiro",
  });
  receiptHoldFixture(f, receipt.entityId, true);
  const held = await state(f, inbox.id);
  await expect(purge()).rejects.toThrow("RAW_PURGE_DENIED");
  expect(await state(f, inbox.id)).toEqual(held);
  expect(held.has_raw).toBe(true);
  expect(durableIdentity(held)).toEqual(original);
  receiptHoldFixture(f, receipt.entityId, false);
  await purge();
  const purged = await state(f, inbox.id);
  expect(purged.has_raw).toBe(false);
  expect(purged.raw_purged_at).not.toBeNull();
  expect(durableIdentity(purged)).toEqual(original);
  const duplicate = await persistVerifiedWebhook(
    system,
    f.provider,
    inbox.signed.raw,
    inbox.signed.signature,
  );
  expect(duplicate.id).toBe(inbox.id);
  expect(duplicate.duplicate).toBe(true);
  expect(await state(f, inbox.id)).toEqual(purged);
  await expect(
    withTransactionContext(
      user,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "PurgeRawPayload",
      },
      (c) =>
        c.query(
          "UPDATE app.webhook_inbox SET raw_payload='{}',version=version+1 WHERE id=$1",
          [inbox.id],
        ),
    ),
  ).rejects.toThrow("RAW_PURGE_DENIED");
  await expect(
    withTransactionContext(
      user,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "PurgeRawPayload",
      },
      (c) => c.query("DELETE FROM app.webhook_inbox WHERE id=$1", [inbox.id]),
    ),
  ).rejects.toThrow("permission denied");
  await replayInbox(user, {
    ...identity(f),
    inboxId: inbox.id,
    expectedVersion: purged.version,
    reason: "Reprocessamento da evidência mínima preservada",
  });
  expect(
    (await applyWebhookFacts(system, await claimSpecific(inbox.id), f.provider))
      .outcome,
  ).toBe("PROCESSED");
  expect((await state(f, inbox.id)).has_raw).toBe(false);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payments WHERE organization_id='${f.organizationId}'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE organization_id='${f.organizationId}' AND source='RAW_PAYLOAD_PURGED'`,
    ),
  ).toBe("1");
}, 60000);

test("inbox processor maps authenticated accounts and processes at most twenty of twenty-two durable deliveries", async () => {
  const a = await externalFinanceFixture(user),
    b = await externalFinanceFixture(user);
  const providers = new Map<string, PaymentProvider>([
    [a.accountId, a.provider],
    [b.accountId, b.provider],
  ]);
  const ids: string[] = [];
  for (let index = 0; index < 22; index++) {
    const f = index % 2 === 0 ? a : b;
    ids.push((await persist(f, confirmation(f))).id);
  }
  const providerForAccount = async (accountId: string) => {
    const provider = providers.get(accountId);
    if (!provider) throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
    return provider;
  };
  const first = await processInboxBatch(system, providerForAccount);
  expect(first).toHaveLength(20);
  expect(first.every((result) => result.outcome === "PROCESSED")).toBe(true);
  expect(new Set(first.map((result) => result.id)).size).toBe(20);
  expect(first.every((result) => ids.includes(result.id))).toBe(true);
  expect(
    runTestSql(
      `SELECT status||':'||count(*) FROM app.webhook_inbox WHERE organization_id IN ('${a.organizationId}','${b.organizationId}') GROUP BY status ORDER BY status`,
    ),
  ).toBe("PROCESSED:20\nREADY:2");
  const second = await processInboxBatch(system, providerForAccount);
  expect(second).toHaveLength(2);
  expect(second.every((result) => result.outcome === "PROCESSED")).toBe(true);
  expect(new Set([...first, ...second].map((result) => result.id)).size).toBe(
    22,
  );
  expect(a.provider.authoritativeReads).toHaveLength(11);
  expect(b.provider.authoritativeReads).toHaveLength(11);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payments WHERE organization_id IN ('${a.organizationId}','${b.organizationId}')`,
    ),
  ).toBe("22");
  expect(await processInboxBatch(system, providerForAccount)).toEqual([]);
}, 60000);

test("processor sends uncertain evidence to reconciliation and permanent invalid evidence to terminal without money effects", async () => {
  const f = await externalFinanceFixture(user),
    uncertain = confirmation(f),
    invalid = confirmation(f),
    invalidMoney = confirmation(f);
  const unknownInbox = await persist(f, uncertain),
    invalidInbox = await persist(f, invalid),
    invalidMoneyInbox = await persist(f, invalidMoney);
  const failing: PaymentProvider = {
    account: f.provider.account,
    verifyWebhook: (raw, signature) => f.provider.verifyWebhook(raw, signature),
    verifyReconciliationProof: (input) =>
      f.provider.verifyReconciliationProof(input),
    async readAuthoritativeFact(fact) {
      if (
        fact.kind === "CONFIRMATION" &&
        fact.paymentResourceId === invalidMoney.paymentResourceId
      )
        return { ...fact, grossMinor: "1e3" };
      throw new DomainCommandError(
        fact.paymentResourceId === uncertain.paymentResourceId
          ? "REMOTE_ECONOMIC_RESULT_UNKNOWN"
          : "INVALID_PROVIDER_EVIDENCE",
      );
    },
  };
  const results = await processInboxBatch(system, async (accountId) => {
    if (accountId !== f.accountId)
      throw new DomainCommandError("ACCOUNT_IDENTITY_MISMATCH");
    return failing;
  });
  expect(results).toHaveLength(3);
  expect(results.find((result) => result.id === unknownInbox.id)?.outcome).toBe(
    "RECONCILIATION",
  );
  expect(results.find((result) => result.id === invalidInbox.id)?.outcome).toBe(
    "TERMINAL",
  );
  expect((await state(f, unknownInbox.id)).attempts).toBe(1);
  expect((await state(f, invalidInbox.id)).attempts).toBe(1);
  expect((await state(f, invalidMoneyInbox.id)).status).toBe("TERMINAL");
  expect((await state(f, invalidMoneyInbox.id)).attempts).toBe(1);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payments WHERE organization_id='${f.organizationId}'`,
    ),
  ).toBe("0");
  expect(await processInboxBatch(system, async () => failing)).toEqual([]);
});
