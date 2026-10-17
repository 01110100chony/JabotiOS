import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Pool } from "pg";

import { withTransactionContext } from "../../src/server/db/transaction-context";
import { runTestSql } from "../support/postgres";

const organizationA = randomUUID();
const organizationB = randomUUID();
const ownerA = randomUUID();
const ownerB = randomUUID();
const managerA = randomUUID();
const suspendedOwner = randomUUID();
const correlationId = randomUUID();
const operationId = randomUUID();

const userPool = new Pool({
  connectionString:
    "postgresql://app_user_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
  max: 1,
});
const systemPool = new Pool({
  connectionString:
    "postgresql://app_system_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
  max: 1,
});
const publicPool = new Pool({
  connectionString:
    "postgresql://app_public_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
  max: 1,
});

beforeAll(() => {
  runTestSql(`
    INSERT INTO auth.users(id, email) VALUES
      ('${ownerA}', '${ownerA}@example.test'),
      ('${ownerB}', '${ownerB}@example.test'),
      ('${managerA}', '${managerA}@example.test'),
      ('${suspendedOwner}', '${suspendedOwner}@example.test');

    INSERT INTO app.organizations (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      name, slug, timezone, currency, status, field_enabled, textile_enabled,
      plan_label, access_state, member_limit, object_quota_bytes
    ) VALUES
      ('${organizationA}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}', 'Tenant A', 'tenant-a-${organizationA}', 'America/Sao_Paulo', 'BRL', 'ACTIVE', true, false, 'MANUAL', 'ENABLED', 10, 100000),
      ('${organizationB}', '${organizationB}', 'SYSTEM', '${correlationId}', '${operationId}', 'Tenant B', 'tenant-b-${organizationB}', 'America/Sao_Paulo', 'BRL', 'ACTIVE', false, true, 'MANUAL', 'ENABLED', 10, 100000);

    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      user_id, role, status, display_name, activated_at, suspended_at
    ) VALUES
      ('${randomUUID()}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}', '${ownerA}', 'OWNER', 'ACTIVE', 'Owner A', transaction_timestamp(), NULL),
      ('${randomUUID()}', '${organizationB}', 'SYSTEM', '${correlationId}', '${operationId}', '${ownerB}', 'OWNER', 'ACTIVE', 'Owner B', transaction_timestamp(), NULL),
      ('${randomUUID()}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}', '${managerA}', 'MANAGER', 'ACTIVE', 'Manager A', transaction_timestamp(), NULL),
      ('${randomUUID()}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}', '${suspendedOwner}', 'OWNER', 'SUSPENDED', 'Suspended', transaction_timestamp(), transaction_timestamp());
  `);
});

afterAll(async () => {
  await Promise.all([userPool.end(), systemPool.end(), publicPool.end()]);
});

describe("M1.2 context, RLS and same-handle transaction contract", () => {
  test("isolates tenant A from tenant B for actual USER runtime sessions", async () => {
    const seenByA = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: organizationA,
        userId: ownerA,
        commandName: "CurrentOrganization",
      },
      async (client) =>
        client.query<{ id: string }>(
          "SELECT id FROM app.organizations ORDER BY id",
        ),
    );
    expect(seenByA.rows.map(({ id }) => id)).toEqual([organizationA]);

    const seenByB = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: organizationB,
        userId: ownerB,
        commandName: "CurrentOrganization",
      },
      async (client) =>
        client.query<{ id: string }>(
          "SELECT id FROM app.organizations ORDER BY id",
        ),
    );
    expect(seenByB.rows.map(({ id }) => id)).toEqual([organizationB]);
  });

  test("fails closed for missing, empty, malformed and wrong-role context", async () => {
    const noContext = await userPool.query<{ count: string }>(
      "SELECT count(*) FROM app.organizations",
    );
    expect(noContext.rows[0]?.count).toBe("0");

    const client = await userPool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `SELECT
          set_config('app.mode', 'SYSTEM', true),
          set_config('app.organization_id', 'not-a-uuid', true),
          set_config('app.user_id', '', true),
          set_config('app.capability_id', '', true),
          set_config('app.system_operation', 'PLATFORM_ACCESS', true),
          set_config('app.claim_id', '', true),
          set_config('app.claim_token', '', true),
          set_config('app.claim_generation', '', true),
          set_config('app.command_name', 'Probe', true)`,
      );
      const invalid = await client.query<{ valid: boolean; count: string }>(
        `SELECT
          app_private.context_is_valid() AS valid,
          (SELECT count(*) FROM app.organizations) AS count`,
      );
      expect(invalid.rows[0]).toEqual({ valid: false, count: "0" });
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });

  test("does not leak transaction-local context when a pooled connection is reused", async () => {
    await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: organizationA,
        userId: ownerA,
        commandName: "CurrentOrganization",
      },
      async (client) => {
        const result = await client.query<{ valid: boolean }>(
          "SELECT app_private.context_is_valid() AS valid",
        );
        expect(result.rows[0]?.valid).toBe(true);
      },
    );

    const reused = await userPool.query<{ valid: boolean; count: string }>(
      `SELECT
        app_private.context_is_valid() AS valid,
        (SELECT count(*) FROM app.organizations) AS count`,
    );
    expect(reused.rows[0]).toEqual({ valid: false, count: "0" });
  });

  test("restores context at savepoints and clears it after outer rollback", async () => {
    await expect(
      withTransactionContext(
        userPool,
        {
          mode: "USER",
          organizationId: organizationA,
          userId: ownerA,
          commandName: "CurrentOrganization",
        },
        async (client) => {
          await client.query("SAVEPOINT context_probe");
          await client.query(
            "SELECT set_config('app.organization_id', $1, true)",
            [organizationB],
          );
          expect(
            (
              await client.query<{ organization_id: string }>(
                "SELECT app_private.context_org() AS organization_id",
              )
            ).rows[0]?.organization_id,
          ).toBe(organizationB);
          await client.query("ROLLBACK TO SAVEPOINT context_probe");
          expect(
            (
              await client.query<{ organization_id: string }>(
                "SELECT app_private.context_org() AS organization_id",
              )
            ).rows[0]?.organization_id,
          ).toBe(organizationA);
          throw new Error("force outer rollback");
        },
      ),
    ).rejects.toThrow("force outer rollback");

    const afterRollback = await userPool.query<{ valid: boolean }>(
      "SELECT app_private.context_is_valid() AS valid",
    );
    expect(afterRollback.rows[0]?.valid).toBe(false);
  });

  test("denies SET ROLE and suspended memberships", async () => {
    const client = await userPool.connect();
    try {
      await expect(
        client.query("SET ROLE app_system_runtime"),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      client.release();
    }

    const suspended = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: organizationA,
        userId: suspendedOwner,
        commandName: "CurrentOrganization",
      },
      async (transactionClient) =>
        transactionClient.query<{ count: string }>(
          "SELECT count(*) FROM app.organizations",
        ),
    );
    expect(suspended.rows[0]?.count).toBe("0");
  });

  test("locks only the contextual organization for an allowlisted command", async () => {
    const locked = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: organizationA,
        userId: ownerA,
        commandName: "UpdateOrganization",
      },
      async (client) =>
        client.query<{ id: string }>(
          "SELECT app_private.lock_organization() AS id",
        ),
    );
    expect(locked.rows[0]?.id).toBe(organizationA);

    await expect(
      withTransactionContext(
        userPool,
        {
          mode: "USER",
          organizationId: organizationA,
          userId: managerA,
          commandName: "UpdateOrganization",
        },
        async (client) =>
          client.query("SELECT app_private.lock_organization()"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  test("allows only the bounded SYSTEM platform context", async () => {
    const result = await withTransactionContext(
      systemPool,
      {
        mode: "SYSTEM",
        organizationId: organizationA,
        systemOperation: "PLATFORM_ACCESS",
        commandName: "SetAdministrativeAccess",
      },
      async (client) => {
        const lock = await client.query<{ id: string }>(
          "SELECT app_private.lock_organization() AS id",
        );
        const visible = await client.query<{ count: string }>(
          "SELECT count(*) FROM app.organizations",
        );
        return { lock: lock.rows[0]?.id, visible: visible.rows[0]?.count };
      },
    );
    expect(result).toEqual({ lock: organizationA, visible: "1" });
  });

  test("structural PUBLIC context grants no rows for a nonexistent capability", async () => {
    const client = await publicPool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `SELECT
          set_config('app.mode', 'PUBLIC_CAPABILITY', true),
          set_config('app.organization_id', $1, true),
          set_config('app.user_id', '', true),
          set_config('app.capability_id', $2, true),
          set_config('app.system_operation', '', true),
          set_config('app.claim_id', '', true),
          set_config('app.claim_token', '', true),
          set_config('app.claim_generation', '', true),
          set_config('app.command_name', 'AcceptQuote', true)`,
        [organizationA, randomUUID()],
      );
      const validation = await client.query<{ valid: boolean }>(
        "SELECT app_private.context_is_valid() AS valid",
      );
      expect(validation.rows[0]?.valid).toBe(true);
      expect(
        (await client.query("SELECT id FROM app.quotes")).rows,
      ).toHaveLength(0);
      expect(
        (await client.query("SELECT result_ids FROM app.command_receipts"))
          .rows,
      ).toHaveLength(0);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });
});
