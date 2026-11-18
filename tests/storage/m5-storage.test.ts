import {
  addQuoteItem,
  sendQuote,
  acceptQuoteManual,
} from "../../src/server/customers-sales/quote-commands";
import { claimOutbox } from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
import { createQuotePdfStore } from "../../src/server/files/quote-pdf-store";
import { randomUUID, createHash } from "node:crypto";
import { Pool } from "pg";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createOrganization } from "../../src/server/access/organization-commands";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { createQuoteSeries } from "../../src/server/customers-sales/quote-commands";
import {
  reserveUpload,
  finalizeUpload,
  rejectUpload,
  objectMetadata,
  authorizedDownload,
} from "../../src/server/files/object-commands";
import { supabaseStorageProvider } from "../../src/server/files/storage-provider";
function env(name: string) {
  const value = process.env[name];
  if (!value) throw Error("STORAGE_TEST_CONFIG_MISSING");
  return value;
}
const url = env("JABOTIOS_STORAGE_TEST_URL"),
  key = env("JABOTIOS_STORAGE_TEST_PUBLISHABLE_KEY"),
  service = env("JABOTIOS_STORAGE_TEST_SERVICE_KEY");
const admin = new Pool({
  connectionString: env("JABOTIOS_STORAGE_TEST_DATABASE_URL"),
});
const dbUrl = new URL(env("JABOTIOS_STORAGE_TEST_DATABASE_URL"));
dbUrl.username = "app_user_runtime";
dbUrl.password = "jabotios_storage_test";
const runtime = new Pool({ connectionString: dbUrl.toString(), max: 4 });
const systemUrl = new URL(env("JABOTIOS_STORAGE_TEST_DATABASE_URL"));
systemUrl.username = "app_system_runtime";
systemUrl.password = "jabotios_storage_test";
const system = new Pool({ connectionString: systemUrl.toString(), max: 4 });
const auth = createClient(url, service, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const storage = supabaseStorageProvider({
  url,
  publishableKey: key,
  inspectionKey: service,
});
type Fixture = {
  userId: string;
  organizationId: string;
  quoteId: string;
  token: string;
  client: SupabaseClient;
};
let a: Fixture, b: Fixture, png: Buffer;
function id(f: Fixture) {
  return {
    organizationId: f.organizationId,
    verifiedUserId: f.userId,
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  };
}
async function fixture(): Promise<Fixture> {
  const email = `${randomUUID()}@storage.example.test`,
    password = `Aa9-${randomUUID()}`;
  const created = await auth.auth.admin.createUser({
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
  const userId = created.data.user.id,
    base = {
      verifiedUserId: userId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    };
  const org = await createOrganization(runtime, {
    ...base,
    name: "Storage Tenant",
    slug: `storage-${userId}`,
    timezone: "America/Sao_Paulo",
    fieldEnabled: true,
    textileEnabled: false,
    ownerDisplayName: "Owner",
  });
  const identity = {
    ...base,
    organizationId: org.organizationId,
    clientOperationId: randomUUID(),
  };
  const customer = await createCustomer(runtime, {
    ...identity,
    displayName: "Cliente teste",
    kind: "BUSINESS",
  });
  const quote = await createQuoteSeries(runtime, {
    ...identity,
    clientOperationId: randomUUID(),
    customerId: customer.entityId,
    templateVersion: "quote-v1",
  });
  return {
    userId,
    organizationId: org.organizationId,
    quoteId: quote.quoteId,
    token: signed.data.session.access_token,
    client,
  };
}
async function reserve(f = a) {
  const r = await reserveUpload(runtime, {
    ...id(f),
    quoteId: f.quoteId,
    expectedQuoteVersion: "1",
    declaredMime: "image/png",
    reservedBytes: String(png.length),
    purpose: "EVIDENCE",
  });
  return objectMetadata(runtime, { ...id(f), objectId: r.objectId });
}
beforeAll(async () => {
  a = await fixture();
  b = await fixture();
  png = await sharp({
    create: { width: 16, height: 16, channels: 3, background: "green" },
  })
    .png()
    .toBuffer();
});
afterAll(async () => {
  await runtime.end();
  await system.end();
  await admin.end();
});
test("actual Supabase private bucket has independent four-operation policies and helper/runtime roles never bypass RLS", async () => {
  const p = await admin.query(
    "SELECT policyname FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname LIKE 'jabotios_%' ORDER BY policyname",
  );
  expect(p.rows.map((r) => r.policyname)).toEqual([
    "jabotios_object_delete",
    "jabotios_object_insert",
    "jabotios_object_select",
    "jabotios_object_update",
  ]);
  const bucket = await admin.query(
    "SELECT public,file_size_limit FROM storage.buckets WHERE id='jabotios-private'",
  );
  expect(bucket.rows[0]).toMatchObject({
    public: false,
    file_size_limit: "15728640",
  });
  const roles = await admin.query(
    "SELECT rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname IN ('app_user_runtime','app_storage_reader')",
  );
  expect(roles.rows.every((r) => !r.rolsuper && !r.rolbypassrls)).toBe(true);
});
test("real JWT upload requires exact pending reservation; cross-tenant, arbitrary key, no JWT, wrong MIME/size denied; pending SELECT denied", async () => {
  const o = await reserve();
  const foreign = await b.client.storage
    .from(o.bucket)
    .upload(o.object_key, png, { contentType: "image/png" });
  expect(foreign.error).not.toBeNull();
  const arbitrary = await a.client.storage
    .from(o.bucket)
    .upload(`${a.organizationId}/${randomUUID()}`, png, {
      contentType: "image/png",
    });
  expect(arbitrary.error).not.toBeNull();
  const anon = createClient(url, key, { auth: { persistSession: false } });
  expect(
    (
      await anon.storage
        .from(o.bucket)
        .upload(o.object_key, png, { contentType: "image/png" })
    ).error,
  ).not.toBeNull();
  expect(
    (
      await a.client.storage
        .from(o.bucket)
        .upload(o.object_key, png, { contentType: "image/jpeg" })
    ).error,
  ).not.toBeNull();
  expect(
    (
      await a.client.storage
        .from(o.bucket)
        .upload(o.object_key, Buffer.concat([png, png]), {
          contentType: "image/png",
        })
    ).error,
  ).not.toBeNull();
  const upload = await a.client.storage
    .from(o.bucket)
    .upload(o.object_key, png, { contentType: "image/png" });
  expect(upload.error).toBeNull();
  expect(
    (await a.client.storage.from(o.bucket).download(o.object_key)).error,
  ).not.toBeNull();
  await finalizeUpload(
    runtime,
    { ...id(a), objectId: o.id, expectedVersion: "1" },
    storage,
  );
  const downloaded = await a.client.storage
    .from(o.bucket)
    .download(o.object_key);
  expect(downloaded.error).toBeNull();
  expect(downloaded.data).not.toBeNull();
  if (!downloaded.data) throw Error("DOWNLOAD_MISSING");
  expect(
    createHash("sha256")
      .update(Buffer.from(await downloaded.data.arrayBuffer()))
      .digest(),
  ).toEqual(
    (await objectMetadata(runtime, { ...id(a), objectId: o.id }))
      .checksum_sha256,
  );
  expect(
    (await b.client.storage.from(o.bucket).download(o.object_key)).error,
  ).not.toBeNull();
  const signed = await authorizedDownload(
      runtime,
      { ...id(a), objectId: o.id },
      storage,
    ),
    response = await fetch(signed);
  expect(response.ok).toBe(true);
  expect(response.headers.get("content-disposition")).toMatch(/attachment/iu);
});
test("READY byte overwrite/upsert/update/delete denied with user JWT; original bytes remain exact", async () => {
  const o = await reserve();
  await storage.upload(o, png, "image/png", a.token);
  await finalizeUpload(
    runtime,
    { ...id(a), objectId: o.id, expectedVersion: "1" },
    storage,
  );
  expect(
    (
      await a.client.storage
        .from(o.bucket)
        .upload(o.object_key, png, { upsert: true, contentType: "image/png" })
    ).error,
  ).not.toBeNull();
  expect(
    (
      await a.client.storage
        .from(o.bucket)
        .update(o.object_key, png, { contentType: "image/png" })
    ).error,
  ).not.toBeNull();
  const deletion = await a.client.storage.from(o.bucket).remove([o.object_key]);
  expect(deletion.data ?? []).toHaveLength(0); // RLS delete invisibility may return success with zero rows.
  const data = await a.client.storage.from(o.bucket).download(o.object_key);
  expect(data.error).toBeNull();
  if (!data.data) throw Error("SEALED_BYTES_MISSING");
  expect(Buffer.from(await data.data.arrayBuffer())).toEqual(png);
});
test("upload policies independently revalidate expiry, membership/role, explicit link and REJECTED state", async () => {
  const expired = await reserve();
  await admin.query(
    "ALTER TABLE app.stored_objects DISABLE TRIGGER object_guard",
  );
  await admin.query(
    "UPDATE app.stored_objects SET expires_at=now()-interval '1 second' WHERE id=$1",
    [expired.id],
  );
  await admin.query(
    "ALTER TABLE app.stored_objects ENABLE TRIGGER object_guard",
  );
  expect(
    (
      await a.client.storage
        .from(expired.bucket)
        .upload(expired.object_key, png, { contentType: "image/png" })
    ).error,
  ).not.toBeNull();
  const rejected = await reserve();
  await rejectUpload(runtime, {
    ...id(a),
    objectId: rejected.id,
    expectedVersion: "1",
    reason: "Invalid attachment",
  });
  expect(
    (
      await a.client.storage
        .from(rejected.bucket)
        .upload(rejected.object_key, png, { contentType: "image/png" })
    ).error,
  ).not.toBeNull();
  const noLink = await reserve();
  await admin.query(
    "ALTER TABLE app.quote_attachments DISABLE TRIGGER quote_attachment_no_change",
  );
  await admin.query(
    "DELETE FROM app.quote_attachments WHERE stored_object_id=$1",
    [noLink.id],
  );
  await admin.query(
    "ALTER TABLE app.quote_attachments ENABLE TRIGGER quote_attachment_no_change",
  );
  expect(
    (
      await a.client.storage
        .from(noLink.bucket)
        .upload(noLink.object_key, png, { contentType: "image/png" })
    ).error,
  ).not.toBeNull();
  await admin.query(
    "INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at)VALUES($1,$2,'SYSTEM',$3,$4,$5,'WORKER','ACTIVE','Storage worker',now())",
    [randomUUID(), a.organizationId, randomUUID(), randomUUID(), b.userId],
  );
  const workerObject = await reserve();
  expect(
    (
      await b.client.storage
        .from(workerObject.bucket)
        .upload(workerObject.object_key, png, { contentType: "image/png" })
    ).error,
  ).not.toBeNull();
  const sealed = await reserve();
  await storage.upload(sealed, png, "image/png", a.token);
  await finalizeUpload(
    runtime,
    { ...id(a), objectId: sealed.id, expectedVersion: "1" },
    storage,
  );
  expect(
    (await b.client.storage.from(sealed.bucket).download(sealed.object_key))
      .error,
  ).not.toBeNull();
  const member = await reserve();
  await admin.query(
    "ALTER TABLE app.memberships DISABLE TRIGGER memberships_guard_update",
  );
  await admin.query(
    "UPDATE app.memberships SET status='SUSPENDED',suspended_at=now(),version=version+1 WHERE organization_id=$1 AND user_id=$2",
    [a.organizationId, a.userId],
  );
  await admin.query(
    "ALTER TABLE app.memberships ENABLE TRIGGER memberships_guard_update",
  );
  expect(
    (
      await a.client.storage
        .from(member.bucket)
        .upload(member.object_key, png, { contentType: "image/png" })
    ).error,
  ).not.toBeNull();
  expect(
    (await a.client.storage.from(sealed.bucket).download(sealed.object_key))
      .error,
  ).not.toBeNull();
  await admin.query(
    "ALTER TABLE app.memberships DISABLE TRIGGER memberships_guard_update",
  );
  await admin.query(
    "UPDATE app.memberships SET status='ACTIVE',suspended_at=NULL,version=version+1 WHERE organization_id=$1 AND user_id=$2",
    [a.organizationId, a.userId],
  );
  await admin.query(
    "ALTER TABLE app.memberships ENABLE TRIGGER memberships_guard_update",
  );
});
test("SYSTEM PDF processor writes real private bytes from sealed origin; user cannot inject PDF, READY+queue DONE and manual acceptance preserve exact hash", async () => {
  await addQuoteItem(runtime, {
    ...id(a),
    quoteId: a.quoteId,
    expectedVersion: "1",
    position: 1,
    description: "Serviço emitido",
    unit: "UN",
    quantityScale: 0,
    quantity: "1",
    unitPriceMinor: "100",
    discountMinor: "0",
  });
  await sendQuote(runtime, {
    ...id(a),
    quoteId: a.quoteId,
    expectedVersion: "2",
    validUntil: new Date(Date.now() + 86400000).toISOString(),
  });
  const message = await admin.query<{ id: string }>(
    "SELECT id FROM app.outbox_messages WHERE organization_id=$1 AND message_type='QUOTE_PDF' AND payload->>'quoteId'=$2",
    [a.organizationId, a.quoteId],
  );
  const claim = (await claimOutbox(system, 20)).find(
    (c) => c.id === message.rows[0]?.id,
  );
  if (!claim) throw Error("PDF_CLAIM_MISSING");
  const actual = createQuotePdfStore({ url, key: service });
  await processQuotePdf(system, claim, Date.now() + 30000, {
    async put(o, bytes, hash, signal) {
      expect(
        (
          await a.client.storage
            .from(o.bucket)
            .upload(o.object_key, bytes.subarray(0, 32), {
              contentType: "application/pdf",
            })
        ).error,
      ).not.toBeNull();
      await actual.put(o, bytes, hash, signal);
    },
  });
  const metadata = await admin.query<{
    id: string;
    object_key: string;
    checksum_sha256: Buffer;
    actual_bytes: string;
  }>(
    "SELECT o.id,o.object_key,o.checksum_sha256,o.actual_bytes::text FROM app.stored_objects o JOIN app.quote_attachments l ON l.organization_id=o.organization_id AND l.stored_object_id=o.id WHERE l.quote_id=$1 AND l.purpose='PDF' AND o.status='READY'",
    [a.quoteId],
  );
  const object = metadata.rows[0];
  if (!object) throw Error("PDF_METADATA_MISSING");
  const bytes = await a.client.storage
    .from("jabotios-private")
    .download(object.object_key);
  expect(bytes.error).toBeNull();
  if (!bytes.data) throw Error("PDF_BYTES_MISSING");
  const buffer = Buffer.from(await bytes.data.arrayBuffer());
  expect(createHash("sha256").update(buffer).digest()).toEqual(
    object.checksum_sha256,
  );
  expect(String(buffer.length)).toBe(object.actual_bytes);
  expect(
    (
      await admin.query("SELECT status FROM app.outbox_messages WHERE id=$1", [
        claim.id,
      ])
    ).rows[0]?.status,
  ).toBe("DONE");
  await expect(
    processQuotePdf(system, claim, Date.now() + 10000, {
      async put() {
        throw Error("already completed must not use provider");
      },
    }),
  ).resolves.toBeUndefined();
  await acceptQuoteManual(runtime, {
    ...id(a),
    quoteId: a.quoteId,
    expectedVersion: "3",
    acceptorName: "Cliente aceitou",
  });
  expect(
    (
      await admin.query(
        "SELECT count(*)::text AS count FROM app.quote_acceptances WHERE quote_id=$1 AND channel='MANUAL'",
        [a.quoteId],
      )
    ).rows[0]?.count,
  ).toBe("1");
});
