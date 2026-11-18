import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { createClient } from "@supabase/supabase-js";

import { runTestSql } from "../support/postgres";

const supabaseCli = "node_modules/supabase/dist/supabase.js";
const supabaseScope = process.env.JABOTIOS_TEST_SUPABASE_WORKDIR
  ? ["--workdir", process.env.JABOTIOS_TEST_SUPABASE_WORKDIR]
  : [];
const password = "JabotiOS-test-2026";
const users = [
  "zero@example.test",
  "one@example.test",
  "multi@example.test",
  "suspended@example.test",
  "suspended-owner@example.test",
  "worker@example.test",
] as const;

function runScript(script: string): void {
  const result = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    stdio: "inherit",
  });
  if (result.status !== 0) throw new Error(`${script} failed`);
}

export default async function globalSetup(): Promise<void> {
  if (process.env.JABOTIOS_E2E_AUTH !== "1") return;
  const provider = process.env.JABOTIOS_E2E_PROVIDER_CONTAINER;
  if (provider && !/^supabase_db_jabotios[-a-z0-9]+$/u.test(provider))
    throw Error("UNEXPECTED_E2E_DATABASE_CONTAINER");
  if (!provider) {
    runScript("scripts/db/reset-test-db.mjs");
    runScript("scripts/db/migrate-test-db.mjs");
  }

  const status = JSON.parse(
    execFileSync(
      process.execPath,
      [supabaseCli, ...supabaseScope, "status", "--output", "json"],
      { encoding: "utf8" },
    ),
  ) as { API_URL: string; SECRET_KEY: string };
  if (provider) {
    const api = new URL(status.API_URL),
      config = readFileSync(
        join(
          process.env.JABOTIOS_TEST_SUPABASE_WORKDIR ?? process.cwd(),
          "supabase/config.toml",
        ),
        "utf8",
      ),
      project = /^project_id\s*=\s*"(jabotios[-a-z0-9]+)"/mu.exec(config)?.[1];
    if (
      api.hostname !== "127.0.0.1" ||
      !project ||
      provider !== `supabase_db_${project}`
    )
      throw Error("UNEXPECTED_E2E_PROVIDER_PROJECT");
  }
  const admin = createClient(status.API_URL, status.SECRET_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (provider) {
    // Only the validated disposable jabotios provider container is reachable through this path.
    const old = await admin.storage.getBucket("jabotios-private");
    if (old.data) {
      const empty = await admin.storage.emptyBucket("jabotios-private");
      if (empty.error) throw Error("E2E_STORAGE_RESET_FAILED");
      const removed = await admin.storage.deleteBucket("jabotios-private");
      if (removed.error) throw Error("E2E_STORAGE_RESET_FAILED");
    }
    runTestSql(`
      DROP POLICY IF EXISTS jabotios_object_insert ON storage.objects;
      DROP POLICY IF EXISTS jabotios_object_select ON storage.objects;
      DROP POLICY IF EXISTS jabotios_object_update ON storage.objects;
      DROP POLICY IF EXISTS jabotios_object_delete ON storage.objects;
      DROP SCHEMA IF EXISTS app,app_private,app_read CASCADE;
    `);
    for (const file of readdirSync("supabase/migrations")
      .filter((f) => f.endsWith(".sql"))
      .sort())
      runTestSql(readFileSync(join("supabase/migrations", file), "utf8"));
    runTestSql(
      "ALTER ROLE app_user_runtime PASSWORD 'jabotios_test';ALTER ROLE app_public_runtime PASSWORD 'jabotios_test';ALTER ROLE app_system_runtime PASSWORD 'jabotios_test';",
    );
  }
  const bucket = provider
    ? await admin.storage.getBucket("jabotios-private")
    : await admin.storage.createBucket("jabotios-private", {
        public: false,
        fileSizeLimit: 15728640,
        allowedMimeTypes: [
          "application/pdf",
          "image/jpeg",
          "image/png",
          "image/webp",
        ],
      });
  if (bucket.error) throw Error("E2E_STORAGE_BUCKET_FAILED");

  const existing = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (existing.error) throw existing.error;
  for (const user of existing.data.users) {
    if (user.email && users.includes(user.email as (typeof users)[number])) {
      const deleted = await admin.auth.admin.deleteUser(user.id);
      if (deleted.error) throw deleted.error;
    }
  }

  const ids = new Map<string, string>();
  for (const email of users) {
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (created.error) throw created.error;
    ids.set(email, created.data.user.id);
  }

  const userId = (email: (typeof users)[number]): string => {
    const id = ids.get(email);
    if (!id) throw new Error(`missing fixture identity for ${email}`);
    return id;
  };
  const organizations = {
    one: randomUUID(),
    multiAlpha: randomUUID(),
    multiBeta: randomUUID(),
    suspended: randomUUID(),
  };
  const membership = () => randomUUID();
  const correlation = () => randomUUID();
  const operation = () => randomUUID();

  if (!provider)
    runTestSql(`
    INSERT INTO auth.users(id, email) VALUES
      ('${userId("zero@example.test")}', 'zero@example.test'),
      ('${userId("one@example.test")}', 'one@example.test'),
      ('${userId("multi@example.test")}', 'multi@example.test'),
      ('${userId("suspended@example.test")}', 'suspended@example.test'),
      ('${userId("suspended-owner@example.test")}', 'suspended-owner@example.test'),
      ('${userId("worker@example.test")}', 'worker@example.test');
  `);
  runTestSql(`
    INSERT INTO app.organizations (
      id, organization_id, provenance_source, correlation_id,
      client_operation_id, name, slug, timezone, currency, status,
      field_enabled, textile_enabled, plan_label, access_state, member_limit,
      object_quota_bytes
    ) VALUES
      ('${organizations.one}', '${organizations.one}', 'SYSTEM', '${correlation()}', '${operation()}',
       'Equipe Única', 'equipe-unica', 'America/Sao_Paulo', 'BRL', 'ACTIVE', true, false,
       'MANUAL', 'ENABLED', 5, 1073741824),
      ('${organizations.multiAlpha}', '${organizations.multiAlpha}', 'SYSTEM', '${correlation()}', '${operation()}',
       'Equipe Alfa', 'equipe-alfa', 'America/Sao_Paulo', 'BRL', 'ACTIVE', true, false,
       'MANUAL', 'ENABLED', 5, 1073741824),
      ('${organizations.multiBeta}', '${organizations.multiBeta}', 'SYSTEM', '${correlation()}', '${operation()}',
       'Equipe Beta', 'equipe-beta', 'America/Sao_Paulo', 'BRL', 'ACTIVE', false, true,
       'MANUAL', 'ENABLED', 5, 1073741824),
      ('${organizations.suspended}', '${organizations.suspended}', 'SYSTEM', '${correlation()}', '${operation()}',
       'Equipe Suspensa', 'equipe-suspensa', 'America/Sao_Paulo', 'BRL', 'ACTIVE', true, false,
       'MANUAL', 'ENABLED', 5, 1073741824);

    INSERT INTO app.retention_policies (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      data_class, policy_version, status
    )
    SELECT
      gen_random_uuid(), org.id, 'SYSTEM', '${correlation()}', '${operation()}',
      cls, 1, 'DRAFT'
    FROM app.organizations org
    CROSS JOIN unnest(ARRAY[
      'FINANCIAL', 'AUDIT', 'OPERATIONAL_FILE', 'ISSUED_DOCUMENT',
      'RAW_PROVIDER', 'TEMPORARY', 'EXPORT', 'BACKUP'
    ]) AS cls;

    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id,
      client_operation_id, user_id, role, status, display_name, activated_at,
      suspended_at
    ) VALUES
      ('${membership()}', '${organizations.one}', 'SYSTEM', '${correlation()}', '${operation()}',
       '${userId("one@example.test")}', 'OWNER', 'ACTIVE', 'One Owner', transaction_timestamp(), NULL),
      ('${membership()}', '${organizations.one}', 'SYSTEM', '${correlation()}', '${operation()}',
       '${userId("worker@example.test")}', 'WORKER', 'ACTIVE', 'One Worker', transaction_timestamp(), NULL),
      ('${membership()}', '${organizations.multiAlpha}', 'SYSTEM', '${correlation()}', '${operation()}',
       '${userId("multi@example.test")}', 'OWNER', 'ACTIVE', 'Multi Owner', transaction_timestamp(), NULL),
      ('${membership()}', '${organizations.multiBeta}', 'SYSTEM', '${correlation()}', '${operation()}',
       '${userId("multi@example.test")}', 'MANAGER', 'ACTIVE', 'Multi Manager', transaction_timestamp(), NULL),
      ('${membership()}', '${organizations.suspended}', 'SYSTEM', '${correlation()}', '${operation()}',
       '${userId("suspended-owner@example.test")}', 'OWNER', 'ACTIVE', 'Suspended Org Owner', transaction_timestamp(), NULL),
      ('${membership()}', '${organizations.suspended}', 'SYSTEM', '${correlation()}', '${operation()}',
       '${userId("suspended@example.test")}', 'WORKER', 'SUSPENDED', 'Suspended Worker', transaction_timestamp(), transaction_timestamp());
  `);
}
