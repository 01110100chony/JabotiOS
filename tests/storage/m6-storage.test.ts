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
  assignJob,
  revokeJobAssignment,
} from "../../src/server/execution/field-commands";
import {
  reserveFieldUpload,
  finalizeFieldUpload,
  fieldObjectMetadata,
} from "../../src/server/execution/field-files";
import { supabaseStorageProvider } from "../../src/server/files/storage-provider";
import { generateJobPdfRequest } from "../../src/server/execution/field-pdf";
import { processJobPdf } from "../../src/server/files/job-pdf-delivery";
import {
  createJobPdfStore,
  createQuotePdfStore,
} from "../../src/server/files/quote-pdf-store";
import {
  claimOutbox,
  readClaimedOutbox,
  finalizeOutbox,
} from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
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
const systemUrl = new URL(runtimeUrl);
systemUrl.username = "app_system_runtime";
const system = new Pool({ connectionString: systemUrl.toString(), max: 4 });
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
  await Promise.all([pool.end(), admin.end(), system.end()]);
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
test("actual private JOB_PDF stores captured bytes, denies visit-only JWT and follows job assignment/revocation", async () => {
  const r = await generateJobPdfRequest(pool, {
    ...id(),
    jobId,
    expectedVersion: "1",
  });
  const o = await fieldObjectMetadata(pool, { ...id(), objectId: r.entityId });
  expect(
    (
      await owner.client.storage
        .from(o.bucket)
        .upload(o.object_key, png, { contentType: "image/png" })
    ).error,
  ).toBeTruthy();
  let done = false;
  for (let n = 0; n < 10 && !done; n++)
    for (const claim of await claimOutbox(system, 20)) {
      const m = await readClaimedOutbox(system, claim);
      if (m.message_type === "JOB_PDF") {
        await processJobPdf(
          system,
          claim,
          Date.now() + 30000,
          createJobPdfStore({ url, key: service }),
        );
        done = true;
      } else if (m.message_type === "QUOTE_PDF")
        await processQuotePdf(
          system,
          claim,
          Date.now() + 30000,
          createQuotePdfStore({ url, key: service }),
        );
      else await finalizeOutbox(system, claim, { kind: "DONE" });
    }
  expect(done).toBe(true);
  const downloaded = await owner.client.storage
    .from(o.bucket)
    .download(o.object_key);
  expect(downloaded.error).toBeNull();
  if (!downloaded.data) throw Error("PDF_DOWNLOAD_MISSING");
  const bytes = Buffer.from(await downloaded.data.arrayBuffer());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(
    (await other.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeTruthy();
  const membership = await admin.query<{ id: string }>(
    "SELECT id FROM app.memberships WHERE organization_id=$1 AND user_id=$2",
    [organizationId, other.userId],
  );
  if (!membership.rows[0]) throw Error("MEMBERSHIP_MISSING");
  const assignment = await assignJob(pool, {
    ...id(),
    jobId,
    membershipId: membership.rows[0].id,
    expectedVersion: "1",
  });
  expect(
    (await other.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeNull();
  await revokeJobAssignment(pool, {
    ...id(),
    assignmentId: assignment.entityId,
    expectedVersion: "1",
  });
  expect(
    (await other.client.storage.from(o.bucket).download(o.object_key)).error,
  ).toBeTruthy();
});
