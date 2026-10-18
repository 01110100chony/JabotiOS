import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, afterAll, expect, test } from "vitest";
import { createOrganization } from "../../src/server/access/organization-commands";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { recordManualPayment } from "../../src/server/finance/payments";
import {
  reservePaymentUpload,
  finalizePaymentUpload,
  paymentObjectMetadata,
} from "../../src/server/finance/payment-files";
import { supabaseStorageProvider } from "../../src/server/files/storage-provider";
function env(name: string) {
  const v = process.env[name];
  if (!v) throw Error("STORAGE_TEST_CONFIG_MISSING");
  return v;
}
const url = env("JABOTIOS_STORAGE_TEST_URL"),
  key = env("JABOTIOS_STORAGE_TEST_PUBLISHABLE_KEY"),
  service = env("JABOTIOS_STORAGE_TEST_SERVICE_KEY"),
  admin = new Pool({
    connectionString: env("JABOTIOS_STORAGE_TEST_DATABASE_URL"),
  }),
  runtime = new URL(env("JABOTIOS_STORAGE_TEST_DATABASE_URL"));
runtime.username = "app_user_runtime";
runtime.password = "jabotios_storage_test";
const pool = new Pool({ connectionString: runtime.toString(), max: 4 }),
  auth = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  storage = supabaseStorageProvider({
    url,
    publishableKey: key,
    inspectionKey: service,
  });
type Person = {
  userId: string;
  memberId: string;
  client: SupabaseClient;
  token: string;
};
let owner: Person,
  manager: Person,
  worker: Person,
  other: Person,
  organizationId: string,
  paymentId: string,
  png: Buffer;
async function person(): Promise<Person> {
  const email = `${randomUUID()}@payment-storage.example.test`,
    password = `Aa9-${randomUUID()}`,
    r = await auth.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
  if (r.error || !r.data.user) throw Error("AUTH_FIXTURE_FAILED");
  const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    s = await client.auth.signInWithPassword({ email, password });
  if (s.error || !s.data.session) throw Error("AUTH_LOGIN_FAILED");
  return {
    userId: r.data.user.id,
    memberId: randomUUID(),
    client,
    token: s.data.session.access_token,
  };
}
const id = (p = owner) => ({
  organizationId,
  verifiedUserId: p.userId,
  clientOperationId: randomUUID(),
  correlationId: randomUUID(),
});
beforeAll(async () => {
  owner = await person();
  manager = await person();
  worker = await person();
  other = await person();
  organizationId = (
    await createOrganization(pool, {
      verifiedUserId: owner.userId,
      name: "Payment Storage",
      slug: `ps-${randomUUID()}`,
      timezone: "America/Sao_Paulo",
      fieldEnabled: true,
      textileEnabled: false,
      ownerDisplayName: "Owner",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    })
  ).organizationId;
  for (const [p, role] of [
    [manager, "MANAGER"],
    [worker, "WORKER"],
  ] as const)
    await admin.query(
      "INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at) VALUES($1,$2,'SYSTEM',$3,$4,$5,$6,'ACTIVE','Receipt member',now())",
      [p.memberId, organizationId, randomUUID(), randomUUID(), p.userId, role],
    );
  const c = await createCustomer(pool, {
    ...id(),
    displayName: "Pagador",
    kind: "PERSON",
  });
  paymentId = (
    await recordManualPayment(pool, {
      ...id(),
      customerId: c.entityId,
      currency: "BRL",
      grossMinor: "10000",
      confirmedAt: new Date().toISOString(),
      method: "CASH",
      payerName: "Pagador",
    })
  ).paymentId;
  png = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "#166534" },
  })
    .png()
    .toBuffer();
}, 120000);
afterAll(async () => {
  await Promise.all([pool.end(), admin.end()]);
});
test("financial receipt JWT INSERT/SELECT: management only, exact reservation/link; pending hidden and READY sealed", async () => {
  const r = await reservePaymentUpload(pool, {
      ...id(),
      paymentId,
      declaredMime: "image/png",
      reservedBytes: String(png.length),
    }),
    o = await paymentObjectMetadata(pool, { ...id(), objectId: r.entityId });
  for (const p of [worker, other])
    expect(
      (
        await p.client.storage.from(o.bucket).upload(o.object_key, png, {
          contentType: "image/png",
          upsert: false,
        })
      ).error,
    ).not.toBeNull();
  expect(
    (
      await owner.client.storage
        .from(o.bucket)
        .upload(`${organizationId}/${randomUUID()}`, png, {
          contentType: "image/png",
          upsert: false,
        })
    ).error,
  ).not.toBeNull();
  await storage.upload(o, png, "image/png", owner.token);
  expect(
    (await owner.client.storage.from(o.bucket).download(o.object_key)).error,
  ).not.toBeNull();
  const f = { ...id(), objectId: o.id, expectedVersion: "1" };
  await finalizePaymentUpload(pool, f, storage);
  expect((await finalizePaymentUpload(pool, f, storage)).replayed).toBe(true);
  expect(
    (await owner.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeNull();
  expect(
    (await manager.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeNull();
  for (const p of [worker, other])
    expect(
      (await p.client.storage.from(o.bucket).download(o.object_key)).error,
    ).not.toBeNull();
  expect(
    (
      await owner.client.storage
        .from(o.bucket)
        .upload(o.object_key, png, { contentType: "image/png", upsert: true })
    ).error,
  ).not.toBeNull();
  await owner.client.storage.from(o.bucket).remove([o.object_key]);
  expect(
    (await owner.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeNull();
  const result = await admin.query<{ visibility: string; links: number }>(
    "SELECT o.visibility,(SELECT count(*)::int FROM app.payment_attachments a WHERE a.stored_object_id=o.id) AS links FROM app.stored_objects o WHERE o.id=$1",
    [o.id],
  );
  expect(result.rows[0]).toEqual({ visibility: "MANAGEMENT", links: 1 });
});
test("replacement inserts a new sealed object and revoked management JWT immediately loses access", async () => {
  const first = await reservePaymentUpload(pool, {
      ...id(),
      paymentId,
      declaredMime: "image/png",
      reservedBytes: String(png.length),
    }),
    old = await paymentObjectMetadata(pool, {
      ...id(),
      objectId: first.entityId,
    });
  await storage.upload(old, png, "image/png", owner.token);
  await finalizePaymentUpload(
    pool,
    { ...id(), objectId: old.id, expectedVersion: "1" },
    storage,
  );
  const replacement = await reservePaymentUpload(pool, {
      ...id(manager),
      paymentId,
      declaredMime: "image/png",
      reservedBytes: String(png.length),
      replacementOfId: old.id,
    }),
    next = await paymentObjectMetadata(pool, {
      ...id(),
      objectId: replacement.entityId,
    });
  expect(next.id).not.toBe(old.id);
  await storage.upload(next, png, "image/png", manager.token);
  await finalizePaymentUpload(
    pool,
    { ...id(manager), objectId: next.id, expectedVersion: "1" },
    storage,
  );
  expect(
    (await owner.client.storage.from(old.bucket).download(old.object_key))
      .error,
  ).toBeNull();
  await admin.query(
    "UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE id=$1",
    [manager.memberId],
  );
  expect(
    (await manager.client.storage.from(next.bucket).download(next.object_key))
      .error,
  ).not.toBeNull();
});
