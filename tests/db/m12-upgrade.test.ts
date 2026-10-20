import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { Pool } from "pg";
import { expect, test } from "vitest";
import { testDatabaseUrl } from "../support/postgres";
import { createOrganization } from "../../src/server/access/organization-commands";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  createJob,
  scheduleVisit,
} from "../../src/server/execution/field-commands";
import { createProductionOrder } from "../../src/server/execution/textile-commands";
import { issueReceivable } from "../../src/server/finance/receivables";
import { recordManualPayment } from "../../src/server/finance/payments";
import {
  recordEffectiveReversal,
  restorePayment,
} from "../../src/server/finance/payment-effects";
import { releaseAllocation } from "../../src/server/finance/corrections";
import { creditAdjustment } from "../../src/server/finance/adjustments";

const cutoff = "202610190001";

async function migrationFiles() {
  return (await readdir("supabase/migrations"))
    .filter((name) => name.endsWith(".sql") && name < "202610190010")
    .sort();
}
async function apply(admin: Pool, files: string[]) {
  for (const file of files)
    await admin.query(await readFile(`supabase/migrations/${file}`, "utf8"));
}
async function temporaryDatabase(
  work: (admin: Pool, user: Pool) => Promise<void>,
) {
  const root = new Pool({ connectionString: testDatabaseUrl("jabotios_test") });
  const name = `jabotios_m12_upgrade_${randomUUID().replaceAll("-", "")}`;
  if (!/^jabotios_m12_upgrade_[a-f0-9]{32}$/u.test(name))
    throw Error("INVALID_TEST_DATABASE_NAME");
  let created = false;
  let admin: Pool | undefined;
  let user: Pool | undefined;
  try {
    await root.query(`CREATE DATABASE ${name}`);
    created = true;
    admin = new Pool({
      connectionString: testDatabaseUrl("jabotios_test", name),
    });
    user = new Pool({
      connectionString: testDatabaseUrl("app_user_runtime", name),
      max: 1,
    });
    await admin.query(
      "CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,email text UNIQUE);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$;REVOKE ALL ON SCHEMA auth FROM PUBLIC;REVOKE ALL ON auth.users FROM PUBLIC;",
    );
    await work(admin, user);
  } finally {
    await Promise.all([admin?.end(), user?.end()]);
    try {
      if (created) await root.query(`DROP DATABASE ${name}`);
    } finally {
      await root.end();
    }
  }
}
async function roles(admin: Pool) {
  return (
    await admin.query<{
      rolname: string;
      rolcanlogin: boolean;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
      rolreplication: boolean;
      rolinherit: boolean;
    }>(
      "SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit FROM pg_roles WHERE rolname IN ('app_migrator','app_user_runtime','app_public_runtime','app_system_runtime','app_authz_reader','app_bootstrap','app_row_locker','app_queue_claim','app_storage_reader') ORDER BY rolname",
    )
  ).rows;
}
async function memberships(admin: Pool) {
  return (
    await admin.query<{ role_name: string; member_name: string }>(
      "SELECT r.rolname role_name,m.rolname member_name FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.roleid JOIN pg_roles m ON m.oid=a.member WHERE m.rolname IN ('app_user_runtime','app_public_runtime','app_system_runtime') ORDER BY role_name,member_name",
    )
  ).rows;
}
async function finalCatalog(admin: Pool) {
  const catalog = (
    await admin.query<{
      tables: number;
      forced: number;
      disabled_triggers: number;
      public_relations: number;
    }>(
      `SELECT
      (SELECT count(*)::int FROM pg_tables WHERE schemaname='app') tables,
      (SELECT count(*)::int FROM pg_class WHERE relnamespace='app'::regnamespace AND relkind='r' AND relrowsecurity AND relforcerowsecurity AND relowner='app_migrator'::regrole) forced,
      (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='app'::regnamespace AND t.tgenabled='D') disabled_triggers,
      (SELECT count(*)::int FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v','m','S','f')) public_relations`,
    )
  ).rows[0];
  expect(catalog).toEqual({
    tables: 48,
    forced: 48,
    disabled_triggers: 0,
    public_relations: 0,
  });
  const currentRoles = await roles(admin);
  expect(currentRoles).toHaveLength(9);
  for (const role of currentRoles) {
    expect(
      role.rolsuper ||
        role.rolbypassrls ||
        role.rolcreatedb ||
        role.rolcreaterole ||
        role.rolreplication ||
        role.rolinherit,
      role.rolname,
    ).toBe(false);
    expect(role.rolcanlogin, role.rolname).toBe(
      ["app_user_runtime", "app_public_runtime", "app_system_runtime"].includes(
        role.rolname,
      ),
    );
  }
  expect(await memberships(admin)).toEqual([]);
  const facts = [
    "payments",
    "payment_allocations",
    "payment_reversals",
    "payment_restorations",
    "allocation_reversals",
    "financial_corrections",
    "receivable_adjustments",
    "payment_observations",
    "external_references",
  ];
  for (const fact of facts)
    for (const runtime of ["app_user_runtime", "app_system_runtime"])
      expect(
        (
          await admin.query<{ writable: boolean }>(
            "SELECT has_table_privilege($1,$2,'UPDATE') OR has_table_privilege($1,$2,'DELETE') writable",
            [runtime, `app.${fact}`],
          )
        ).rows[0]?.writable,
        `${runtime}/${fact}`,
      ).toBe(false);
}

test("M12 complete SQL migration chain replays from an empty database with 48 forced-RLS tables", async () => {
  await temporaryDatabase(async (admin) => {
    await apply(admin, await migrationFiles());
    await finalCatalog(admin);
    expect(
      (
        await admin.query<{ n: number }>(
          "SELECT count(*)::int n FROM app.payments",
        )
      ).rows[0]?.n,
    ).toBe(0);
  });
}, 180000);

test("M11 populated upgrade preserves all 42 tables' old columns, facts, runtime roles and manual NULL attempts", async () => {
  await temporaryDatabase(async (admin, user) => {
    await apply(
      admin,
      (await migrationFiles()).filter((file) => file < cutoff),
    );
    const userId = randomUUID();
    await admin.query("INSERT INTO auth.users(id,email) VALUES($1,$2)", [
      userId,
      `${userId}@upgrade.example.test`,
    ]);
    const base = () => ({
      verifiedUserId: userId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    const organization = await createOrganization(user, {
      ...base(),
      name: "M12 preserved organization",
      slug: `upgrade-${randomUUID()}`,
      timezone: "America/Sao_Paulo",
      fieldEnabled: true,
      textileEnabled: true,
      ownerDisplayName: "Owner",
    });
    const identity = () => ({
      ...base(),
      organizationId: organization.organizationId,
    });
    const customer = await createCustomer(user, {
      ...identity(),
      displayName: "M12 preserved customer",
      kind: "PERSON",
    });
    const job = await createJob(user, {
      ...identity(),
      customerId: customer.entityId,
      title: "Preserved Field",
      addressSnapshot: "Rua 1",
    });
    await scheduleVisit(user, {
      ...identity(),
      jobId: job.jobId,
      expectedVersion: "1",
      scheduledStart: "2026-11-01T10:00:00Z",
      scheduledEnd: "2026-11-01T11:00:00Z",
    });
    await createProductionOrder(user, {
      ...identity(),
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
    const receivable = await issueReceivable(user, {
      ...identity(),
      customerId: customer.entityId,
      source: { kind: "MANUAL", key: randomUUID() },
      principalMinor: "10000",
      currency: "BRL",
      dueDate: "2026-11-01",
      description: "M12 preserved obligation",
      installmentNo: 1,
    });
    const payment = await recordManualPayment(user, {
      ...identity(),
      customerId: customer.entityId,
      currency: "BRL",
      grossMinor: "10000",
      confirmedAt: new Date().toISOString(),
      method: "CASH",
      payerName: "Preserved",
      allocations: [{ receivableId: receivable.entityId, amountMinor: "6000" }],
    });
    const allocationId = payment.allocationIds[0];
    if (!allocationId) throw Error("MISSING_UPGRADE_ALLOCATION");
    const proof = {
      currency: "BRL",
      reason: "Preserved M11 evidence",
      evidenceReference: "verified-upgrade-evidence",
    };
    const reversal = await recordEffectiveReversal(user, {
      ...identity(),
      ...proof,
      paymentId: payment.paymentId,
      amountMinor: "1000",
      kind: "REFUND",
      withdrawals: [{ allocationId, amountMinor: "500" }],
    });
    await restorePayment(user, {
      ...identity(),
      ...proof,
      paymentId: payment.paymentId,
      reversalId: reversal.entityId,
      amountMinor: "500",
    });
    await releaseAllocation(user, {
      ...identity(),
      ...proof,
      paymentId: payment.paymentId,
      amountMinor: "500",
      kind: "RELEASE_ALLOCATION",
      withdrawals: [{ allocationId, amountMinor: "500" }],
    });
    await creditAdjustment(user, {
      ...identity(),
      ...proof,
      receivableId: receivable.entityId,
      amountMinor: "500",
    });
    const columns = (
      await admin.query<{ table_name: string; column_name: string }>(
        "SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='app' ORDER BY table_name,ordinal_position",
      )
    ).rows;
    const prior = new Map<string, string[]>();
    for (const { table_name, column_name } of columns) {
      if (
        !/^[a-z_][a-z0-9_]*$/u.test(table_name) ||
        !/^[a-z_][a-z0-9_]*$/u.test(column_name)
      )
        throw Error("INVALID_SCHEMA_IDENTIFIER");
      const names = prior.get(table_name) ?? [];
      names.push(column_name);
      prior.set(table_name, names);
    }
    expect(prior.size).toBe(42);
    const snapshot = async (table: string, names: string[]) =>
      (
        await admin.query<{ content: string }>(
          `SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id)::text,'[]') content FROM (SELECT ${names.map((name) => `"${name}"`).join(",")} FROM app."${table}") t`,
        )
      ).rows[0]?.content;
    const before = new Map<string, string | undefined>();
    for (const [table, names] of prior)
      before.set(table, await snapshot(table, names));
    for (const table of [
      "payments",
      "payment_allocations",
      "payment_reversals",
      "payment_restorations",
      "financial_corrections",
      "allocation_reversals",
      "receivable_adjustments",
    ])
      expect(before.get(table), `populated ${table}`).not.toBe("[]");
    const priorRoles = await roles(admin),
      priorMemberships = await memberships(admin);
    // Discover the final forward set here, including bounded M12 fixes added after the initial migration.
    const forward = (await migrationFiles()).filter((file) => file >= cutoff);
    expect(forward.length).toBeGreaterThan(0);
    await apply(admin, forward);
    for (const [table, names] of prior)
      expect(await snapshot(table, names), `preserved ${table}`).toBe(
        before.get(table),
      );
    expect(await roles(admin)).toEqual(priorRoles);
    expect(await memberships(admin)).toEqual(priorMemberships);
    expect(
      (
        await admin.query<{ source: string; empty: boolean }>(
          "SELECT source,attempt_id IS NULL empty FROM app.payments WHERE id=$1",
          [payment.paymentId],
        )
      ).rows,
    ).toEqual([{ source: "MANUAL", empty: true }]);
    expect(
      (
        await admin.query<{
          gross: string;
          reversed: string;
          allocated: string;
          unallocated: string;
        }>(
          "SELECT gross_minor::text gross,reversed_minor::text reversed,allocated_minor::text allocated,unallocated_minor::text unallocated FROM app_read.payment_balances WHERE payment_id=$1",
          [payment.paymentId],
        )
      ).rows,
    ).toEqual([
      {
        gross: "10000",
        reversed: "500",
        allocated: "5000",
        unallocated: "4500",
      },
    ]);
    await finalCatalog(admin);
  });
}, 180000);
