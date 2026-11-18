import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import {
  createInvitation,
  generateInvitationToken,
  revokeInvitation,
} from "../../src/server/access/team-commands";
import { runOutboxBatch } from "../../src/server/platform/outbox-runner";
import { DeliveryError } from "../../src/server/platform/invitation-protection";
import {
  claimOutbox,
  finalizeOutbox,
  readClaimedOutbox,
} from "../../src/server/platform/outbox";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import {
  runtimePool,
  outboxFixture,
  makeDue,
  seedEffect,
} from "../support/outbox";
import { runTestSql } from "../support/postgres";
const user = runtimePool("user"),
  system = runtimePool("system");
let f: Awaited<ReturnType<typeof outboxFixture>>;
beforeAll(async () => {
  for (let i = 0; i < 10; i++) {
    const pending = await claimOutbox(system);
    if (pending.length === 0) break;
    for (const c of pending) await finalizeOutbox(system, c, { kind: "DONE" });
  }
  f = await outboxFixture(user);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await Promise.all([user.end(), system.end()]);
});
function invitation() {
  return {
    organizationId: f.organizationId,
    verifiedUserId: f.userId,
    recipientEmail: `${randomUUID()}@example.test`,
    role: "WORKER" as const,
    token: generateInvitationToken(),
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  };
}
function messageId(invitationId: string) {
  return runTestSql(
    `SELECT id FROM app.outbox_messages WHERE organization_id='${f.organizationId}' AND idempotency_key='${invitationId}'`,
  );
}
test("invitation+encrypted outbox+audit+receipt commit once, delivery outside locks and retry uses same identity", async () => {
  const input = invitation();
  const result = await createInvitation(user, input);
  expect((await createInvitation(user, input)).entityId).toBe(result.entityId);
  const id = messageId(result.entityId);
  expect(id).toMatch(/^[0-9a-f-]{36}$/u);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.outbox_messages WHERE idempotency_key='${result.entityId}'`,
    ),
  ).toBe("1");
  const payload = runTestSql(
    `SELECT payload::text FROM app.outbox_messages WHERE id='${id}'`,
  );
  expect(payload).not.toContain(input.token);
  expect(payload).not.toContain(input.recipientEmail);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${input.clientOperationId}'`,
    ),
  ).toBe("1");
  const keys: string[] = [];
  const first = await runOutboxBatch(system, async (message) => {
    keys.push(message.idempotencyKey);
    expect(message.token).toBe(input.token);
    expect(message.to).toBe(input.recipientEmail);
    expect(
      (
        await system.query(
          "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE usename=current_user AND state='idle in transaction'",
        )
      ).rows[0]?.count,
    ).toBe(0);
    throw new DeliveryError("SMTP_UNAVAILABLE");
  });
  expect(first.retried).toBe(1);
  makeDue(id);
  const second = await runOutboxBatch(system, async (message) => {
    keys.push(message.idempotencyKey);
  });
  expect(second.done).toBe(1);
  expect(keys).toEqual([result.entityId, result.entityId]);
  expect(
    runTestSql(
      `SELECT status||'|'||attempts FROM app.outbox_messages WHERE id='${id}'`,
    ),
  ).toBe("DONE|2");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.command_receipts WHERE command_name='CreateInvitation' AND client_operation_id='${input.clientOperationId}'`,
    ),
  ).toBe("1");
  expect(JSON.stringify(first)).not.toContain(input.token);
});
test("missing encryption key rolls back invitation, audit, receipt and message", async () => {
  const input = invitation();
  vi.stubEnv("INVITATION_DELIVERY_KEYS", "{}");
  await expect(createInvitation(user, input)).rejects.toThrow(
    "INVITATION_KEY_UNAVAILABLE",
  );
  for (const table of [
    "invitations",
    "outbox_messages",
    "audit_events",
    "command_receipts",
  ])
    expect(
      runTestSql(
        `SELECT count(*) FROM app.${table} WHERE client_operation_id='${input.clientOperationId}'`,
      ),
    ).toBe("0");
});
test("revoked and expired invitations do not send; invalid payload terminates while independent message completes", async () => {
  const input = invitation();
  const result = await createInvitation(user, input);
  await revokeInvitation(user, {
    organizationId: f.organizationId,
    verifiedUserId: f.userId,
    invitationId: result.entityId,
    expectedVersion: "1",
    reason: "Replaced invitation",
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  });
  const input2 = invitation();
  const second = await createInvitation(user, input2);
  runTestSql(
    `ALTER TABLE app.invitations DISABLE TRIGGER invitations_guard_update;UPDATE app.invitations SET expires_at=now()-interval '1 second' WHERE id='${second.entityId}';ALTER TABLE app.invitations ENABLE TRIGGER invitations_guard_update;`,
  );
  const malformed = await seedEffect(user, f);
  const valid = await createInvitation(user, invitation());
  const calls: string[] = [];
  const summary = await runOutboxBatch(system, async (m) => {
    calls.push(m.idempotencyKey);
  });
  expect(calls).toEqual([valid.entityId]);
  expect(summary).toMatchObject({ done: 3, terminal: 1 });
  expect(
    runTestSql(
      `SELECT status FROM app.outbox_messages WHERE id='${malformed}'`,
    ),
  ).toBe("TERMINAL");
});
test("SMTP permanent failures terminate and current SYSTEM claim cannot mutate payload or read invitation directly", async () => {
  const result = await createInvitation(user, invitation());
  const id = messageId(result.entityId);
  const summary = await runOutboxBatch(system, async () => {
    throw new DeliveryError("SMTP_REJECTED", true);
  });
  expect(summary.terminal).toBe(1);
  const next = await createInvitation(user, invitation());
  const nextId = messageId(next.entityId);
  const claims = await claimOutbox(system);
  const claim = claims.find((c) => c.id === nextId);
  if (!claim) throw new Error("claim");
  await expect(
    withTransactionContext(
      system,
      {
        mode: "SYSTEM",
        organizationId: claim.organizationId,
        systemOperation: "OUTBOX_DELIVER",
        claimId: claim.id,
        claimToken: claim.token,
        claimGeneration: claim.generation,
        commandName: "FinalizeOutbox",
      },
      (c) =>
        c.query(
          "UPDATE app.outbox_messages SET payload='{}',version=version+1,status='DONE',claim_token=NULL,lease_until=NULL,completed_at=now() WHERE id=$1",
          [claim.id],
        ),
    ),
  ).rejects.toThrow("IMMUTABLE_OUTBOX_FIELD");
  await expect(
    system.query("SELECT recipient_email FROM app.invitations"),
  ).rejects.toThrow("permission denied");
  expect((await readClaimedOutbox(system, claim)).id).toBe(nextId);
  await finalizeOutbox(system, claim, { kind: "DONE" });
  expect(
    runTestSql(`SELECT status FROM app.outbox_messages WHERE id='${id}'`),
  ).toBe("TERMINAL");
});

test("temporarily suspended tenant retries instead of losing pending invitation", async () => {
  const input = invitation(),
    result = await createInvitation(user, input),
    id = messageId(result.entityId);
  runTestSql(
    `UPDATE app.organizations SET status='SUSPENDED',version=version+1 WHERE id='${f.organizationId}'`,
  );
  const calls: string[] = [];
  try {
    const summary = await runOutboxBatch(system, async (m) => {
      calls.push(m.idempotencyKey);
    });
    expect(summary.retried).toBe(1);
    expect(calls).toEqual([]);
  } finally {
    runTestSql(
      `UPDATE app.organizations SET status='ACTIVE',version=version+1 WHERE id='${f.organizationId}'`,
    );
  }
  makeDue(id);
  expect(
    (
      await runOutboxBatch(system, async (m) => {
        calls.push(m.idempotencyKey);
      })
    ).done,
  ).toBe(1);
  expect(calls).toEqual([result.entityId]);
});
test("shared transaction deadline cancels slow database work and clears the pooled connection", async () => {
  const input = invitation(),
    created = await createInvitation(user, input),
    id = messageId(created.entityId);
  const claims = await claimOutbox(system);
  const claim = claims.find((c) => c.id === id);
  if (!claim) throw new Error("claim");
  await expect(
    withTransactionContext(
      system,
      {
        mode: "SYSTEM",
        organizationId: claim.organizationId,
        systemOperation: "OUTBOX_DELIVER",
        claimId: claim.id,
        claimToken: claim.token,
        claimGeneration: claim.generation,
        commandName: "ReadClaimedOutbox",
        deadlineAt: Date.now() + 200,
      },
      (c) => c.query("SELECT pg_sleep(1)"),
    ),
  ).rejects.toThrow();
  expect(
    (await system.query("SELECT id FROM app.outbox_messages")).rowCount,
  ).toBe(0);
  await finalizeOutbox(system, claim, { kind: "DONE" });
});
