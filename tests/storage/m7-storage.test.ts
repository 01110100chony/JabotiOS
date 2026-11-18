import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, afterAll, test, expect } from "vitest";
import { createOrganization } from "../../src/server/access/organization-commands";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  createProductionOrder,
  assignOperation,
} from "../../src/server/execution/textile-commands";
import { assignedOperations } from "../../src/server/execution/textile-queries";
import {
  reserveTextileUpload,
  textileObjectMetadata,
  finalizeTextileUpload,
} from "../../src/server/execution/textile-files";
import { supabaseStorageProvider } from "../../src/server/files/storage-provider";
function env(n: string) {
  const v = process.env[n];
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
  worker: Person,
  other: Person,
  organizationId: string,
  orderId: string,
  operationId: string,
  png: Buffer;
async function person(): Promise<Person> {
  const email = `${randomUUID()}@textile-storage.example.test`,
    password = `Aa9-${randomUUID()}`,
    created = await auth.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
  if (created.error || !created.data.user) throw Error("AUTH_FIXTURE_FAILED");
  const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    signed = await client.auth.signInWithPassword({ email, password });
  if (signed.error || !signed.data.session) throw Error("AUTH_LOGIN_FAILED");
  return {
    userId: created.data.user.id,
    memberId: randomUUID(),
    client,
    token: signed.data.session.access_token,
  };
}
function id(p = owner) {
  return {
    organizationId,
    verifiedUserId: p.userId,
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  };
}
beforeAll(async () => {
  owner = await person();
  worker = await person();
  other = await person();
  organizationId = (
    await createOrganization(pool, {
      verifiedUserId: owner.userId,
      name: "Textile Storage",
      slug: `ts-${randomUUID()}`,
      timezone: "America/Sao_Paulo",
      fieldEnabled: false,
      textileEnabled: true,
      ownerDisplayName: "Owner",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    })
  ).organizationId;
  for (const p of [worker, other])
    await admin.query(
      "INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at) VALUES($1,$2,'SYSTEM',$3,$4,$5,'WORKER','ACTIVE','Worker',now())",
      [p.memberId, organizationId, randomUUID(), randomUUID(), p.userId],
    );
  const customer = await createCustomer(pool, {
    ...id(),
    displayName: "Customer",
    kind: "PERSON",
  });
  orderId = (
    await createProductionOrder(pool, {
      ...id(),
      customerId: customer.entityId,
      title: "Uniformes",
      dueDate: "2026-11-01",
      templateVersion: "v1",
      items: [
        {
          position: 1,
          description: "Camisas",
          unit: "UN",
          quantityScale: 0,
          plannedQuantity: "10",
        },
      ],
      operations: [
        {
          sequenceNo: 1,
          name: "Corte",
          required: true,
          responsibleMembershipId: worker.memberId,
        },
        {
          sequenceNo: 2,
          name: "Costura",
          required: true,
          responsibleMembershipId: other.memberId,
        },
      ],
    })
  ).orderId;
  const ops = await assignedOperations(pool, { ...id(), orderId });
  if (!ops[0]) throw Error("OPERATION_FIXTURE");
  operationId = ops[0].id;
  png = await sharp({
    create: { width: 16, height: 16, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
});
afterAll(async () => {
  await Promise.all([pool.end(), admin.end()]);
});
test("actual Textile JWT upload and read require exact assigned operation; READY bytes seal independently", async () => {
  const r = await reserveTextileUpload(pool, {
      ...id(worker),
      orderId,
      operationId,
      expectedVersion: "1",
      declaredMime: "image/png",
      reservedBytes: String(png.length),
      purpose: "REFERENCE",
    }),
    o = await textileObjectMetadata(pool, {
      ...id(worker),
      objectId: r.entityId,
    });
  expect(
    (
      await other.client.storage
        .from(o.bucket)
        .upload(o.object_key, png, { contentType: "image/png" })
    ).error,
  ).toBeTruthy();
  await storage.upload(o, png, "image/png", worker.token);
  expect(
    (await worker.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeTruthy();
  await finalizeTextileUpload(
    pool,
    { ...id(worker), objectId: o.id, expectedVersion: "1" },
    storage,
  );
  const got = await worker.client.storage.from(o.bucket).download(o.object_key);
  expect(got.error).toBeNull();
  if (!got.data) throw Error("DOWNLOAD_MISSING");
  expect(Buffer.from(await got.data.arrayBuffer())).toEqual(png);
  expect(
    (await other.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeTruthy();
  expect(
    (
      await worker.client.storage
        .from(o.bucket)
        .update(o.object_key, png, { contentType: "image/png" })
    ).error,
  ).toBeTruthy();
  expect(
    (await worker.client.storage.from(o.bucket).remove([o.object_key])).data,
  ).toEqual([]);
  await assignOperation(pool, {
    ...id(),
    operationId,
    membershipId: other.memberId,
    expectedVersion: "1",
  });
  expect(
    (await worker.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeTruthy();
  expect(
    (await other.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeNull();
});
