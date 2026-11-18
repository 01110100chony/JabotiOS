import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  claimOutbox,
  readClaimedOutbox,
  finalizeOutbox,
  replayOutbox,
  readyOutbox,
  outboxFailures,
  enqueueEffect,
} from "../../src/server/platform/outbox";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import {
  runtimePool,
  outboxFixture,
  seedEffect,
  makeDue,
} from "../support/outbox";
import { runTestSql } from "../support/postgres";
import { processJobPdf } from "../../src/server/files/job-pdf-delivery";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
const user = runtimePool("user"),
  system = runtimePool("system");
let f: Awaited<ReturnType<typeof outboxFixture>>;
beforeAll(async () => {
  for (let i = 0; i < 10; i++) {
    const pending = await claimOutbox(system);
    if (pending.length === 0) break;
    for (const c of pending) await settleFixture(c);
  }
  f = await outboxFixture(user);
});
afterAll(async () => {
  await Promise.all([user.end(), system.end()]);
});
async function claim(id: string) {
  for (let n = 0; n < 30; n++) {
    const claims = await claimOutbox(system);
    let target: (typeof claims)[number] | undefined;
    for (const c of claims) {
      if (c.id === id) target = c;
      else await settleFixture(c);
    }
    if (target) return target;
    if (!claims.length) break;
  }
  throw new Error("Expected claim");
}
async function settleFixture(
  claim: Awaited<ReturnType<typeof claimOutbox>>[number],
) {
  const message = await readClaimedOutbox(system, claim);
  if (message.message_type === "JOB_PDF")
    await processJobPdf(system, claim, Date.now() + 30000, { async put() {} });
  else if (message.message_type === "QUOTE_PDF")
    await processQuotePdf(system, claim, Date.now() + 30000, {
      async put() {},
    });
  else await finalizeOutbox(system, claim, { kind: "DONE" });
}
test("rollback includes enqueue; immutable identity dedupes and rejects mismatched payload", async () => {
  const key = randomUUID();
  await expect(
    withTransactionContext(
      user,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "EnqueueEffect",
      },
      async (client) => {
        await enqueueEffect(client, {
          organizationId: f.organizationId,
          messageType: "INVITATION_EMAIL",
          payloadVersion: 1,
          payload: { x: 1 },
          idempotencyKey: key,
          correlationId: randomUUID(),
          clientOperationId: randomUUID(),
        });
        throw new Error("ROLLBACK_TEST");
      },
    ),
  ).rejects.toThrow("ROLLBACK_TEST");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.outbox_messages WHERE idempotency_key='${key}'`,
    ),
  ).toBe("0");
  const id = await seedEffect(user, f, key);
  expect(await seedEffect(user, f, key)).toBe(id);
  await expect(
    withTransactionContext(
      user,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "EnqueueEffect",
      },
      (client) =>
        enqueueEffect(client, {
          organizationId: f.organizationId,
          messageType: "INVITATION_EMAIL",
          payloadVersion: 1,
          payload: { changed: true },
          idempotencyKey: key,
          correlationId: randomUUID(),
          clientOperationId: randomUUID(),
        }),
    ),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
  const c = await claim(id);
  await finalizeOutbox(system, c, { kind: "DONE" });
});
test("two simultaneous claimers take each row once and stale takeover cannot read/finalize", async () => {
  const ids = await Promise.all(
    Array.from({ length: 4 }, () => seedEffect(user, f)),
  );
  const batches = await Promise.all([
    claimOutbox(system, 2),
    claimOutbox(system, 2),
  ]);
  const claims = batches.flat();
  expect(new Set(claims.map((c) => c.id)).size).toBe(4);
  expect(new Set(claims.map((c) => c.id))).toEqual(new Set(ids));
  const old = claims[0];
  if (!old) throw new Error("Missing claim");
  makeDue(old.id, true);
  const next = await claim(old.id);
  expect(BigInt(next.generation)).toBe(BigInt(old.generation) + 1n);
  await expect(readClaimedOutbox(system, old)).rejects.toThrow(
    "STALE_OUTBOX_CLAIM",
  );
  await expect(finalizeOutbox(system, old, { kind: "DONE" })).rejects.toThrow(
    "STALE_OUTBOX_CLAIM",
  );
  for (const c of claims.slice(1))
    await finalizeOutbox(system, c, { kind: "DONE" });
  await finalizeOutbox(system, next, { kind: "DONE" });
  await finalizeOutbox(system, next, { kind: "DONE" });
  await expect(
    finalizeOutbox(system, next, {
      kind: "PERMANENT",
      errorCode: "INVALID_SCHEMA",
    }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
});
test("SKIP LOCKED permits independent work while one queue row is locked", async () => {
  const blocked = await seedEffect(user, f);
  const free = await seedEffect(user, f);
  const c = await system.connect();
  try {
    await c.query("BEGIN");
    const first = await c.query<{ id: string }>(
      "SELECT * FROM app_private.claim_outbox(1)",
    );
    expect(first.rows[0]?.id).toBe(blocked);
    const claims = await claimOutbox(system);
    expect(claims.map((x) => x.id)).toContain(free);
    expect(claims.map((x) => x.id)).not.toContain(blocked);
    for (const x of claims) await finalizeOutbox(system, x, { kind: "DONE" });
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
  await finalizeOutbox(system, await claim(blocked), { kind: "DONE" });
});
test("eight failures terminate; OWNER replay retains identity and cumulative attempts and is idempotent", async () => {
  const id = await seedEffect(user, f);
  for (let attempt = 1; attempt <= 8; attempt++) {
    const c = await claim(id);
    const row = await readClaimedOutbox(system, c);
    expect(row.attempts).toBe(attempt);
    await finalizeOutbox(system, c, {
      kind: "TRANSIENT",
      errorCode: "SMTP_UNAVAILABLE",
    });
    const status = runTestSql(
      `SELECT status FROM app.outbox_messages WHERE id='${id}'`,
    );
    expect(status).toBe(attempt === 8 ? "TERMINAL" : "READY");
    if (attempt < 8) {
      expect(
        runTestSql(
          `SELECT extract(epoch FROM available_at-updated_at)>=${[15, 30, 60, 120, 240, 480, 900][attempt - 1]} FROM app.outbox_messages WHERE id='${id}'`,
        ),
      ).toBe("t");
      makeDue(id);
    }
  }
  expect(
    (
      await outboxFailures(user, {
        organizationId: f.organizationId,
        verifiedUserId: f.userId,
      })
    ).some((r) => r.id === id),
  ).toBe(true);
  const version = runTestSql(
    `SELECT version FROM app.outbox_messages WHERE id='${id}'`,
  );
  const input = {
    organizationId: f.organizationId,
    verifiedUserId: f.userId,
    id,
    expectedVersion: version,
    reason: "Delivery configuration corrected",
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  };
  await replayOutbox(user, input);
  await replayOutbox(user, input);
  expect(
    runTestSql(
      `SELECT attempts||'|'||retry_limit FROM app.outbox_messages WHERE id='${id}'`,
    ),
  ).toBe("8|16");
  await expect(
    replayOutbox(user, { ...input, reason: "Changed" }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
  expect(
    (
      await readyOutbox(user, {
        organizationId: f.organizationId,
        verifiedUserId: f.userId,
      })
    ).find((r) => r.id === id),
  ).not.toHaveProperty("payload");
  await finalizeOutbox(system, await claim(id), { kind: "DONE" });
});
test("expired last attempt becomes terminal without a ninth effect; uncertain results reconcile", async () => {
  const id = await seedEffect(user, f);
  const old = await claim(id);
  runTestSql(
    `ALTER TABLE app.outbox_messages DISABLE TRIGGER outbox_guard; UPDATE app.outbox_messages SET attempts=8,lease_until=now()-interval '1 second' WHERE id='${id}'; ALTER TABLE app.outbox_messages ENABLE TRIGGER outbox_guard;`,
  );
  expect((await claimOutbox(system)).some((c) => c.id === id)).toBe(false);
  expect(
    runTestSql(
      `SELECT status||'|'||attempts FROM app.outbox_messages WHERE id='${id}'`,
    ),
  ).toBe("TERMINAL|8");
  await expect(finalizeOutbox(system, old, { kind: "DONE" })).rejects.toThrow(
    "STALE_OUTBOX_CLAIM",
  );
  const another = await seedEffect(user, f);
  await finalizeOutbox(system, await claim(another), {
    kind: "UNCERTAIN",
    errorCode: "EXTERNAL_OUTCOME_UNKNOWN",
  });
  expect(
    runTestSql(`SELECT status FROM app.outbox_messages WHERE id='${another}'`),
  ).toBe("RECONCILIATION");
});
test("SQL helper rejects null/out of range batch and USER cannot discover global queue", async () => {
  await expect(
    system.query("SELECT * FROM app_private.claim_outbox(NULL)"),
  ).rejects.toThrow("INVALID_QUEUE_CLAIM");
  await expect(
    system.query("SELECT * FROM app_private.claim_outbox(21)"),
  ).rejects.toThrow("INVALID_QUEUE_CLAIM");
  await expect(
    user.query("SELECT * FROM app_private.claim_outbox(1)"),
  ).rejects.toThrow("permission denied");
});

test("busy organization is skipped before queue locks; concurrent finalize is idempotent", async () => {
  const other = await outboxFixture(user);
  const blocked = await seedEffect(user, f),
    free = await seedEffect(user, other);
  const c = await user.connect();
  let freeClaim: Awaited<ReturnType<typeof claimOutbox>>[number] | undefined;
  try {
    await c.query("BEGIN");
    await c.query(
      "SELECT set_config('app.mode','USER',true),set_config('app.organization_id',$1,true),set_config('app.user_id',$2,true),set_config('app.command_name','EnqueueEffect',true)",
      [f.organizationId, f.userId],
    );
    await c.query("SELECT app_private.lock_organization()");
    const claims = await claimOutbox(system);
    expect(claims.map((c) => c.id)).not.toContain(blocked);
    expect(claims.map((c) => c.id)).toContain(free);
    freeClaim = claims.find((c) => c.id === free);
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
  if (!freeClaim) throw new Error("Missing free claim");
  await Promise.all([
    finalizeOutbox(system, freeClaim, { kind: "DONE" }),
    finalizeOutbox(system, freeClaim, { kind: "DONE" }),
  ]);
  await finalizeOutbox(system, await claim(blocked), { kind: "DONE" });
});
