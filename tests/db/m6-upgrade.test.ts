import { readFile, readdir } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { Pool } from "pg";
import { expect, test } from "vitest";
import { createOrganization } from "../../src/server/access/organization-commands";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  createQuoteSeries,
  addQuoteItem,
  sendQuote,
  acceptQuoteManual,
} from "../../src/server/customers-sales/quote-commands";
import { claimOutbox } from "../../src/server/platform/outbox";
import { processQuotePdf } from "../../src/server/files/quote-pdf-delivery";
const tables = [
  "organizations",
  "memberships",
  "retention_policies",
  "audit_events",
  "command_receipts",
  "invitations",
  "customers",
  "contacts",
  "service_locations",
  "service_requests",
  "catalog_items",
  "outbox_messages",
  "quote_series",
  "quotes",
  "quote_items",
  "quote_acceptances",
  "public_capabilities",
  "stored_objects",
  "quote_attachments",
];
async function database(
  work: (admin: Pool, user: Pool, system: Pool) => Promise<void>,
) {
  const root = new Pool({
      connectionString:
        "postgresql://jabotios_test:jabotios_test@127.0.0.1:54331/jabotios_test",
    }),
    name = `jabotios_m6_upgrade_${randomUUID().replaceAll("-", "")}`;
  if (!/^jabotios_m6_upgrade_[a-f0-9]{32}$/u.test(name))
    throw Error("INVALID_TEST_DATABASE_NAME");
  await root.query(`CREATE DATABASE ${name}`);
  const admin = new Pool({
      connectionString: `postgresql://jabotios_test:jabotios_test@127.0.0.1:54331/${name}`,
    }),
    user = new Pool({
      connectionString: `postgresql://app_user_runtime:jabotios_test@127.0.0.1:54331/${name}`,
    }),
    system = new Pool({
      connectionString: `postgresql://app_system_runtime:jabotios_test@127.0.0.1:54331/${name}`,
    });
  try {
    await admin.query(
      "CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,email text UNIQUE);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$;REVOKE ALL ON SCHEMA auth FROM PUBLIC;REVOKE ALL ON auth.users FROM PUBLIC;",
    );
    await work(admin, user, system);
  } finally {
    await Promise.all([admin.end(), user.end(), system.end()]);
    await root.query(`DROP DATABASE ${name}`);
    await root.end();
  }
}
async function digest(admin: Pool) {
  const values: Record<string, string> = {};
  for (const table of tables) {
    const omit =
      table === "quote_acceptances"
        ? "ARRAY['converted_job_id','converted_at']"
        : table === "service_requests"
          ? "ARRAY['converted_job_id']"
          : "ARRAY[]::text[]";
    const r = await admin.query<{ content: string }>(
      `SELECT coalesce(jsonb_agg(to_jsonb(t)-${omit} ORDER BY id)::text,'[]') AS content FROM app.${table} t`,
    );
    values[table] = createHash("sha256")
      .update(r.rows[0]?.content ?? "")
      .digest("hex");
  }
  return values;
}
test("empty replay and populated M5-to-M6 upgrade preserve every prior row/column including accepted quote and issued PDF", async () => {
  const files = (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql") && !f.includes("_m7_"))
      .sort(),
    sources = await Promise.all(
      files.map((f) => readFile(`supabase/migrations/${f}`, "utf8")),
    );
  await database(async (admin) => {
    for (const source of sources) await admin.query(source);
    expect(
      (
        await admin.query(
          "SELECT count(*)::text AS n FROM pg_tables WHERE schemaname='app'",
        )
      ).rows[0]?.n,
    ).toBe("27");
  });
  await database(async (admin, user, system) => {
    for (let n = 0; n < files.length; n++)
      if (!files[n]?.startsWith("20261017"))
        await admin.query(sources[n] ?? "");
    const userId = randomUUID();
    await admin.query("INSERT INTO auth.users(id,email)VALUES($1,$2)", [
      userId,
      `${userId}@upgrade.example.test`,
    ]);
    const base = () => ({
        verifiedUserId: userId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
      }),
      org = await createOrganization(user, {
        ...base(),
        name: "Upgrade M6",
        slug: `upgrade-${randomUUID()}`,
        timezone: "America/Sao_Paulo",
        fieldEnabled: true,
        textileEnabled: false,
        ownerDisplayName: "Owner",
      }),
      id = () => ({ ...base(), organizationId: org.organizationId });
    const customer = await createCustomer(user, {
        ...id(),
        displayName: "Preserved customer",
        kind: "PERSON",
      }),
      quote = await createQuoteSeries(user, {
        ...id(),
        customerId: customer.entityId,
        templateVersion: "quote-v1",
      });
    await addQuoteItem(user, {
      ...id(),
      quoteId: quote.quoteId,
      expectedVersion: "1",
      position: 1,
      description: "Preserved",
      unit: "UN",
      quantityScale: 0,
      quantity: "1",
      unitPriceMinor: "12345",
      discountMinor: "0",
    });
    await sendQuote(user, {
      ...id(),
      quoteId: quote.quoteId,
      expectedVersion: "2",
      validUntil: new Date(Date.now() + 86400000).toISOString(),
    });
    const claims = await claimOutbox(system, 1);
    if (!claims[0]) throw Error("UPGRADE_CLAIM_MISSING");
    await processQuotePdf(system, claims[0], Date.now() + 30000, {
      async put() {},
    });
    await acceptQuoteManual(user, {
      ...id(),
      quoteId: quote.quoteId,
      expectedVersion: "3",
      acceptorName: "Cliente preservado",
    });
    const before = await digest(admin);
    for (let n = 0; n < files.length; n++)
      if (files[n]?.startsWith("20261017")) await admin.query(sources[n] ?? "");
    expect(await digest(admin)).toEqual(before);
    expect(
      (
        await admin.query(
          "SELECT count(*)::text AS n FROM app.quote_acceptances WHERE converted_job_id IS NULL AND converted_at IS NULL",
        )
      ).rows[0]?.n,
    ).toBe("1");
    expect(
      (
        await admin.query(
          "SELECT count(*)::text AS n FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='app'::regnamespace AND t.tgenabled='D'",
        )
      ).rows[0]?.n,
    ).toBe("0");
  });
}, 180000);
