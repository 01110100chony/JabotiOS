import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization } from "../../src/server/access/organization-commands";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  createJob,
  scheduleVisit,
  assignVisit,
  revokeVisitAssignment,
} from "../../src/server/execution/field-commands";
import {
  reserveFieldUpload,
  finalizeFieldUpload,
  fieldObjectMetadata,
} from "../../src/server/execution/field-files";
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
  });
const runtimeUrl = new URL(env("JABOTIOS_STORAGE_TEST_DATABASE_URL"));
runtimeUrl.username = "app_user_runtime";
runtimeUrl.password = "jabotios_storage_test";
const pool = new Pool({ connectionString: runtimeUrl.toString(), max: 4 }),
  auth = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  storage = supabaseStorageProvider({
    url,
    publishableKey: key,
    inspectionKey: service,
  });
type Person = { userId: string; client: SupabaseClient; token: string };
let owner: Person,
  worker: Person,
  other: Person,
  organizationId: string,
  jobId: string,
  visitId: string,
  sibling: string,
  assignmentId: string,
  png: Buffer;
async function person(): Promise<Person> {
  const email = `${randomUUID()}@field-storage.example.test`,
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
    client,
    token: signed.data.session.access_token,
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
  worker = await person();
  other = await person();
  const org = await createOrganization(pool, {
    verifiedUserId: owner.userId,
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
    name: "Field storage",
    slug: `fs-${randomUUID()}`,
    timezone: "America/Sao_Paulo",
    fieldEnabled: true,
    textileEnabled: false,
    ownerDisplayName: "Owner",
  });
  organizationId = org.organizationId;
  const customer = await createCustomer(pool, {
      ...id(),
      displayName: "Field Customer",
      kind: "PERSON",
    }),
    job = await createJob(pool, {
      ...id(),
      customerId: customer.entityId,
      title: "Field Storage",
      addressSnapshot: "Rua 1",
    });
  jobId = job.jobId;
  const v = await scheduleVisit(pool, {
      ...id(),
      jobId,
      expectedVersion: "1",
      scheduledStart: "2026-10-19T10:00:00Z",
      scheduledEnd: "2026-10-19T11:00:00Z",
    }),
    s = await scheduleVisit(pool, {
      ...id(),
      jobId,
      expectedVersion: "1",
      scheduledStart: "2026-10-20T10:00:00Z",
      scheduledEnd: "2026-10-20T11:00:00Z",
    });
  visitId = v.entityId;
  sibling = s.entityId;
  for (const p of [worker, other]) {
    const member = randomUUID();
    await admin.query(
      "INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at) VALUES($1,$2,'SYSTEM',$3,$4,$5,'WORKER','ACTIVE','Worker',now())",
      [member, organizationId, randomUUID(), randomUUID(), p.userId],
    );
    const assigned = await assignVisit(pool, {
      ...id(),
      visitId: p === worker ? visitId : sibling,
      membershipId: member,
      expectedVersion: "1",
    });
    if (p === worker) assignmentId = assigned.entityId;
  }
  png = await sharp({
    create: { width: 16, height: 16, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
});
afterAll(async () => {
  await Promise.all([pool.end(), admin.end()]);
});
async function reserve(
  p: Person,
  purpose: "EVIDENCE" | "REFERENCE" = "EVIDENCE",
) {
  const r = await reserveFieldUpload(pool, {
    ...id(p),
    jobId,
    visitId: p === worker ? visitId : sibling,
    expectedVersion: "1",
    declaredMime: "image/png",
    reservedBytes: String(png.length),
    purpose,
  });
  return fieldObjectMetadata(pool, { ...id(p), objectId: r.entityId });
}
test("actual worker JWT upload/read follows exact visit attachment and READY bytes are sealed", async () => {
  const o = await reserve(worker);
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
  await finalizeFieldUpload(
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
  await worker.client.storage.from(o.bucket).remove([o.object_key]);
  expect(
    (await worker.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeNull();
});
test("REFERENCE uploads use same independent assignment boundary, revocation blocks new reads", async () => {
  const o = await reserve(worker, "REFERENCE");
  await storage.upload(o, png, "image/png", worker.token);
  await finalizeFieldUpload(
    pool,
    { ...id(worker), objectId: o.id, expectedVersion: "1" },
    storage,
  );
  expect(
    (await worker.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeNull();
  await revokeVisitAssignment(pool, {
    ...id(),
    assignmentId,
    expectedVersion: "1",
  });
  expect(
    (await worker.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeTruthy();
  await expect(
    fieldObjectMetadata(pool, { ...id(worker), objectId: o.id }),
  ).rejects.toThrow("OBJECT_NOT_FOUND");
  expect(
    (await owner.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeNull();
});
