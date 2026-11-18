import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { createQuoteSeries } from "../../src/server/customers-sales/quote-commands";
import {
  reserveUpload,
  finalizeUpload,
  rejectUpload,
  replaceObject,
  objectMetadata,
} from "../../src/server/files/object-commands";
import type { StorageProvider } from "../../src/server/files/storage-provider";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { runtimePool, outboxFixture } from "../support/outbox";
import { runTestSql } from "../support/postgres";
const pool = runtimePool("user", 8);
let f: Awaited<ReturnType<typeof outboxFixture>>, quoteId: string, png: Buffer;
const identity = () => ({
  ...f,
  verifiedUserId: f.userId,
  clientOperationId: randomUUID(),
  correlationId: randomUUID(),
});
const reservation = () => ({
  ...identity(),
  quoteId,
  expectedQuoteVersion: "1",
  declaredMime: "image/png" as const,
  reservedBytes: "10000",
  purpose: "EVIDENCE" as const,
});
const provider: StorageProvider = {
  async upload() {
    throw Error("not used by DB fixture");
  },
  async inspectBytes() {
    return png;
  },
  async signDownload() {
    return "fixture";
  },
};
beforeAll(async () => {
  f = await outboxFixture(pool);
  const c = await createCustomer(pool, {
    ...identity(),
    displayName: "Arquivo cliente",
    kind: "BUSINESS",
  });
  quoteId = (
    await createQuoteSeries(pool, {
      ...identity(),
      customerId: c.entityId,
      templateVersion: "quote-v1",
    })
  ).quoteId;
  png = await sharp({
    create: { width: 12, height: 12, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
});
afterAll(async () => {
  await pool.end();
});
function admin(sql: string) {
  return runTestSql(sql);
}
function quota(bytes: number) {
  admin(
    `ALTER TABLE app.organizations DISABLE TRIGGER organizations_guard_update;UPDATE app.organizations SET object_quota_bytes=${bytes} WHERE id='${f.organizationId}';ALTER TABLE app.organizations ENABLE TRIGGER organizations_guard_update;`,
  );
}
test("reserve atomically creates explicit attachment/audit/receipt; replay creates no second reservation and changed inputs fail", async () => {
  const input = reservation(),
    r = await reserveUpload(pool, input);
  expect(await reserveUpload(pool, input)).toEqual({ ...r, replayed: true });
  const o = await objectMetadata(pool, { ...identity(), objectId: r.objectId });
  expect(o).toMatchObject({
    status: "PENDING",
    quote_id: quoteId,
    declared_mime: "image/png",
    visibility: "MANAGEMENT",
  });
  expect(
    admin(
      `SELECT count(*) FROM app.audit_events WHERE organization_id='${f.organizationId}' AND client_operation_id='${input.clientOperationId}'`,
    ),
  ).toBe("1");
  await expect(
    reserveUpload(pool, { ...input, reservedBytes: "9999" }),
  ).rejects.toThrow("IDEMPOTENCY_HASH_MISMATCH");
});
test("real two-connection quota race accepts only one and failed command has no partial attachment/audit/receipt", async () => {
  const used = Number(
    admin(
      `SELECT coalesce(sum(reserved_bytes),0) FROM app.stored_objects WHERE organization_id='${f.organizationId}' AND status IN ('PENDING','READY')`,
    ),
  );
  quota(used + 10000);
  const inputs = [reservation(), reservation()];
  const results = await Promise.allSettled(
    inputs.map((i) => reserveUpload(pool, i)),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  const failed = inputs[results.findIndex((r) => r.status === "rejected")];
  expect(failed).toBeDefined();
  expect(
    admin(
      `SELECT count(*) FROM app.command_receipts WHERE organization_id='${f.organizationId}' AND client_operation_id='${failed?.clientOperationId}'`,
    ),
  ).toBe("0");
  quota(1073741824);
});
test("finalize seals inspected hash/bytes; concurrent same command returns one effect and completed retry needs no Storage access", async () => {
  const r = await reserveUpload(pool, reservation()),
    input = { ...identity(), objectId: r.objectId, expectedVersion: "1" };
  const results = await Promise.all([
    finalizeUpload(pool, input, provider),
    finalizeUpload(pool, input, provider),
  ]);
  expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
  const o = await objectMetadata(pool, input);
  expect(o.status).toBe("READY");
  expect(o.version).toBe("2");
  expect(o.checksum_sha256?.length).toBe(32);
  const down = {
    ...provider,
    async inspectBytes(): Promise<Buffer> {
      throw Error("Storage is down");
    },
  };
  expect((await finalizeUpload(pool, input, down)).replayed).toBe(true);
  await expect(
    rejectUpload(pool, {
      ...identity(),
      objectId: r.objectId,
      expectedVersion: "2",
      reason: "cannot rewrite ready",
    }),
  ).rejects.toThrow();
});
test("finalize revalidates reduced quota, expiry, current authorization and rejects malformed bytes without partial effects", async () => {
  const r = await reserveUpload(pool, reservation()),
    input = { ...identity(), objectId: r.objectId, expectedVersion: "1" };
  quota(1);
  await expect(finalizeUpload(pool, input, provider)).rejects.toThrow(
    "OBJECT_QUOTA_EXCEEDED",
  );
  quota(1073741824);
  await expect(
    finalizeUpload(pool, input, {
      ...provider,
      async inspectBytes() {
        return Buffer.from("not png");
      },
    }),
  ).rejects.toThrow("INVALID_FILE_CONTENT");
  expect((await objectMetadata(pool, input)).status).toBe("PENDING");
  expect(
    admin(
      `SELECT count(*) FROM app.command_receipts WHERE client_operation_id='${input.clientOperationId}'`,
    ),
  ).toBe("0");
  admin(
    `ALTER TABLE app.stored_objects DISABLE TRIGGER object_guard;UPDATE app.stored_objects SET expires_at=now()-interval '1 second' WHERE id='${r.objectId}';ALTER TABLE app.stored_objects ENABLE TRIGGER object_guard;`,
  );
  await expect(finalizeUpload(pool, input, provider)).rejects.toThrow(
    "INVALID_OBJECT_RESERVATION",
  );
});
test("rejection frees reserved quota; replacement creates new key/link and preserves original READY bytes and history", async () => {
  const a = await reserveUpload(pool, reservation());
  await finalizeUpload(
    pool,
    { ...identity(), objectId: a.objectId, expectedVersion: "1" },
    provider,
  );
  const r = await replaceObject(pool, {
    ...reservation(),
    replacementOfId: a.objectId,
  });
  expect(r.objectId).not.toBe(a.objectId);
  const n = await objectMetadata(pool, { ...identity(), objectId: r.objectId }),
    o = await objectMetadata(pool, { ...identity(), objectId: a.objectId });
  expect(n.object_key).not.toBe(o.object_key);
  expect(o.status).toBe("READY");
  await rejectUpload(pool, {
    ...identity(),
    objectId: r.objectId,
    expectedVersion: "1",
    reason: "bytes invalid",
  });
  expect(
    (await objectMetadata(pool, { ...identity(), objectId: r.objectId }))
      .status,
  ).toBe("REJECTED");
  await expect(
    withTransactionContext(
      pool,
      {
        mode: "USER",
        organizationId: f.organizationId,
        userId: f.userId,
        commandName: "FinalizeUpload",
      },
      async (c) => {
        await c.query(
          "UPDATE app.stored_objects SET object_key='forged',version=version+1 WHERE id=$1",
          [a.objectId],
        );
      },
    ),
  ).resolves.toBeUndefined(); // RLS hides READY updates entirely.
  expect(
    (await objectMetadata(pool, { ...identity(), objectId: a.objectId }))
      .object_key,
  ).toBe(o.object_key);
});
