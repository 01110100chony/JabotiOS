import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { test, expect } from "vitest";
import { createOrganization } from "../../src/server/access/organization-commands";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { issueReceivable } from "../../src/server/finance/receivables";
import { recordManualPayment } from "../../src/server/finance/payments";
import { manualObligation } from "../support/finance";
import { createProductionOrder } from "../../src/server/execution/textile-commands";
import {
  createJob,
  scheduleVisit,
} from "../../src/server/execution/field-commands";
test("M11 empty replay and populated M10 upgrade preserve every previous row and sealed obligation", async () => {
  const root = new Pool({
      connectionString:
        "postgresql://jabotios_test:jabotios_test@127.0.0.1:54331/jabotios_test",
    }),
    name = `jabotios_m11_upgrade_${randomUUID().replaceAll("-", "")}`;
  if (!/^jabotios_m11_upgrade_[a-f0-9]{32}$/u.test(name))
    throw Error("INVALID_TEST_DATABASE_NAME");
  await root.query(`CREATE DATABASE ${name}`);
  const admin = new Pool({
      connectionString: `postgresql://jabotios_test:jabotios_test@127.0.0.1:54331/${name}`,
    }),
    user = new Pool({
      connectionString: `postgresql://app_user_runtime:jabotios_test@127.0.0.1:54331/${name}`,
    });
  try {
    await admin.query(
      "CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,email text UNIQUE);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$;REVOKE ALL ON SCHEMA auth FROM PUBLIC;REVOKE ALL ON auth.users FROM PUBLIC;",
    );
    const files = (await readdir("supabase/migrations"))
      .filter((x) => x.endsWith(".sql") && x < "202610180007")
      .sort();
    for (const file of files.filter((x) => !x.includes("_m11_")))
      await admin.query(await readFile(`supabase/migrations/${file}`, "utf8"));
    const userId = randomUUID();
    await admin.query("INSERT INTO auth.users(id,email) VALUES($1,$2)", [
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
        name: "Upgrade",
        slug: `upgrade-${randomUUID()}`,
        timezone: "America/Sao_Paulo",
        fieldEnabled: true,
        textileEnabled: true,
        ownerDisplayName: "Owner",
      }),
      id = () => ({ ...base(), organizationId: org.organizationId }),
      customer = await createCustomer(user, {
        ...id(),
        displayName: "Preserved",
        kind: "PERSON",
      }),
      job = await createJob(user, {
        ...id(),
        customerId: customer.entityId,
        title: "Preserved Field",
        addressSnapshot: "Rua 1",
      });
    await scheduleVisit(user, {
      ...id(),
      jobId: job.jobId,
      expectedVersion: "1",
      scheduledStart: "2026-11-01T10:00:00Z",
      scheduledEnd: "2026-11-01T11:00:00Z",
    });
    await createProductionOrder(user, {
      ...id(),
      customerId: customer.entityId,
      title: "Preserved Textile",
      dueDate: "2026-11-01",
      templateVersion: "v1",
      items: [
        {
          position: 1,
          description: "Preserved item",
          unit: "UN",
          quantityScale: 0,
          plannedQuantity: "10",
        },
      ],
      operations: [{ sequenceNo: 1, name: "Corte", required: true }],
    });
    const tables = (
      await admin.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname='app' ORDER BY tablename",
      )
    ).rows.map((x) => x.tablename);
    const issued = await issueReceivable(
      user,
      manualObligation({
        organizationId: org.organizationId,
        userId,
        customerId: customer.entityId,
      }),
    );
    const payment = await recordManualPayment(user, {
      ...id(),
      customerId: customer.entityId,
      currency: "BRL",
      grossMinor: "10000",
      confirmedAt: new Date().toISOString(),
      method: "CASH",
      payerName: "Preserved",
    });
    await admin.query(
      "INSERT INTO app.payment_allocations(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,receivable_id,currency,amount_minor,effective_at) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,$6,'BRL',1,statement_timestamp())",
      [
        randomUUID(),
        org.organizationId,
        randomUUID(),
        randomUUID(),
        payment.paymentId,
        issued.entityId,
      ],
    );
    const correctionId = randomUUID();
    await admin.query(
      "INSERT INTO app.financial_corrections(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,currency,amount_minor,effective_at,kind,reason,evidence_reference) VALUES($1,$2,'USER_ENTRY',$3,$4,$5,'BRL',1,statement_timestamp(),'RELEASE_ALLOCATION','Fixture','fixture-proof')",
      [
        correctionId,
        org.organizationId,
        randomUUID(),
        randomUUID(),
        payment.paymentId,
      ],
    );
    await admin.query(
      "INSERT INTO app.allocation_reversals(id,organization_id,provenance_source,correlation_id,client_operation_id,payment_id,allocation_id,currency,amount_minor,effective_at,correction_id) SELECT $1,$2,'USER_ENTRY',$3,$4,$5,id,'BRL',1,statement_timestamp(),$6 FROM app.payment_allocations WHERE payment_id=$5",
      [
        randomUUID(),
        org.organizationId,
        randomUUID(),
        randomUUID(),
        payment.paymentId,
        correctionId,
      ],
    );
    expect(tables).toHaveLength(40);
    const before: Record<string, string> = {};
    for (const table of tables) {
      if (!/^[a-z_]+$/u.test(table)) throw Error("INVALID_TABLE");
      before[table] =
        (
          await admin.query<{ v: string }>(
            `SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id)::text,'[]') AS v FROM app.${table} t`,
          )
        ).rows[0]?.v ?? "";
    }
    for (const file of files.filter((x) => x.includes("_m11_")))
      await admin.query(await readFile(`supabase/migrations/${file}`, "utf8"));
    for (const table of tables) {
      const omit =
        table === "allocation_reversals"
          ? "ARRAY['payment_reversal_id']::text[]"
          : "ARRAY[]::text[]";
      expect(
        (
          await admin.query<{ v: string }>(
            `SELECT coalesce(jsonb_agg(to_jsonb(t)-${omit} ORDER BY id)::text,'[]') AS v FROM app.${table} t`,
          )
        ).rows[0]?.v,
        table,
      ).toBe(before[table]);
    }
    expect(
      (
        await admin.query(
          "SELECT count(*)::int n FROM pg_tables WHERE schemaname='app'",
        )
      ).rows[0]?.n,
    ).toBe(42);
    expect(
      (
        await admin.query(
          "SELECT count(*)::int n FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='app'::regnamespace AND t.tgenabled='D'",
        )
      ).rows[0]?.n,
    ).toBe(0);
  } finally {
    await Promise.all([admin.end(), user.end()]);
    await root.query(`DROP DATABASE ${name}`);
    await root.end();
  }
}, 180000);
