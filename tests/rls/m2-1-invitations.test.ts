import { createHash, randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Pool } from "pg";

import { withTransactionContext } from "../../src/server/db/transaction-context";
import { inspectInvitationAfterTokenVerification } from "../../src/server/access/team-queries";
import { runTestSql } from "../support/postgres";

const userPool = new Pool({
  connectionString:
    "postgresql://app_user_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
  max: 2,
});
const publicPool = new Pool({
  connectionString:
    "postgresql://app_public_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
  max: 1,
});
const systemPool = new Pool({
  connectionString:
    "postgresql://app_system_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
  max: 1,
});

const organizationA = randomUUID();
const organizationB = randomUUID();
const ownerA = randomUUID();
const ownerB = randomUUID();
const managerA = randomUUID();
const workerA = randomUUID();
const suspendedOwnerA = randomUUID();
const recipient = randomUUID();
const recipientEmail = `rls-recipient-${recipient}@example.test`;
const recipientToken = randomBytes(32).toString("base64url");
const recipientHash = createHash("sha256")
  .update(recipientToken, "utf8")
  .digest("hex");
const invitationA = randomUUID();
const invitationB = randomUUID();

beforeAll(() => {
  const correlationId = randomUUID();
  const operationId = randomUUID();
  runTestSql(`
    INSERT INTO auth.users(id, email) VALUES
      ('${ownerA}', '${ownerA}@example.test'),
      ('${ownerB}', '${ownerB}@example.test'),
      ('${managerA}', '${managerA}@example.test'),
      ('${workerA}', '${workerA}@example.test'),
      ('${suspendedOwnerA}', '${suspendedOwnerA}@example.test'),
      ('${recipient}', '${recipientEmail}');
    INSERT INTO app.organizations (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      name, slug, timezone, currency, status, field_enabled, textile_enabled,
      plan_label, access_state, member_limit, object_quota_bytes
    ) VALUES
      ('${organizationA}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}',
       'RLS M2 A', 'rls-m2-a-${organizationA}', 'UTC', 'BRL', 'ACTIVE', true, false,
       'MANUAL', 'ENABLED', 10, 100000),
      ('${organizationB}', '${organizationB}', 'SYSTEM', '${correlationId}', '${operationId}',
       'RLS M2 B', 'rls-m2-b-${organizationB}', 'UTC', 'BRL', 'ACTIVE', true, false,
       'MANUAL', 'ENABLED', 10, 100000);
    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      user_id, role, status, display_name, activated_at, suspended_at
    ) VALUES
      ('${randomUUID()}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${ownerA}', 'OWNER', 'ACTIVE', 'Owner A', now(), NULL),
      ('${randomUUID()}', '${organizationB}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${ownerB}', 'OWNER', 'ACTIVE', 'Owner B', now(), NULL),
      ('${randomUUID()}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${managerA}', 'MANAGER', 'ACTIVE', 'Manager A', now(), NULL),
      ('${randomUUID()}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${workerA}', 'WORKER', 'ACTIVE', 'Worker A', now(), NULL),
      ('${randomUUID()}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${suspendedOwnerA}', 'OWNER', 'SUSPENDED', 'Suspended A', now(), now());
    INSERT INTO app.invitations (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      recipient_email, recipient_user_id, role, token_hash, expires_at, status
    ) VALUES
      ('${invitationA}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${recipientEmail}', '${recipient}', 'WORKER', decode('${recipientHash}', 'hex'),
       now() + interval '1 day', 'PENDING'),
      ('${invitationB}', '${organizationB}', 'SYSTEM', '${correlationId}', '${operationId}',
       'other-${randomUUID()}@example.test', NULL, 'MANAGER', decode('${randomBytes(32).toString("hex")}', 'hex'),
       now() + interval '1 day', 'PENDING');
  `);
});

afterAll(async () => {
  await Promise.all([userPool.end(), publicPool.end(), systemPool.end()]);
});

describe("M2.1 INV RLS", () => {
  test("isolates tenant invitations and limits direct access to active OWNER", async () => {
    const ownerRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: organizationA,
        userId: ownerA,
        commandName: "PendingInvitations",
      },
      (client) =>
        client.query<{ id: string }>("SELECT id FROM app.invitations"),
    );
    expect(ownerRows.rows).toEqual([{ id: invitationA }]);

    for (const userId of [managerA, workerA, suspendedOwnerA]) {
      const hidden = await withTransactionContext(
        userPool,
        {
          mode: "USER",
          organizationId: organizationA,
          userId,
          commandName: "PendingInvitations",
        },
        (client) =>
          client.query<{ count: string }>(
            "SELECT count(*) FROM app.invitations",
          ),
      );
      expect(hidden.rows[0]?.count).toBe("0");
    }

    const spoofed = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: organizationB,
        userId: ownerA,
        commandName: "PendingInvitations",
      },
      (client) =>
        client.query<{ count: string }>("SELECT count(*) FROM app.invitations"),
    );
    expect(spoofed.rows[0]?.count).toBe("0");
  });

  test("fails closed for absent context and clears pooled context", async () => {
    await expect(
      userPool.query<{ count: string }>("SELECT count(*) FROM app.invitations"),
    ).resolves.toMatchObject({ rows: [{ count: "0" }] });

    await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: organizationA,
        userId: ownerA,
        commandName: "PendingInvitations",
      },
      (client) => client.query("SELECT id FROM app.invitations"),
    );
    const reused = await userPool.query<{ valid: boolean; count: string }>(
      `SELECT app_private.context_is_valid() AS valid,
              (SELECT count(*) FROM app.invitations) AS count`,
    );
    expect(reused.rows[0]).toEqual({ valid: false, count: "0" });
  });

  test("restores tenant context at savepoint and rolls it back completely", async () => {
    await expect(
      withTransactionContext(
        userPool,
        {
          mode: "USER",
          organizationId: organizationA,
          userId: ownerA,
          commandName: "PendingInvitations",
        },
        async (client) => {
          await client.query("SAVEPOINT invitation_scope");
          await client.query(
            "SELECT set_config('app.organization_id', $1, true)",
            [organizationB],
          );
          const altered = await client.query<{ count: string }>(
            "SELECT count(*) FROM app.invitations",
          );
          expect(altered.rows[0]?.count).toBe("0");
          await client.query("ROLLBACK TO SAVEPOINT invitation_scope");
          const restored = await client.query<{ count: string }>(
            "SELECT count(*) FROM app.invitations",
          );
          expect(restored.rows[0]?.count).toBe("1");
          throw new Error("rollback invitation read");
        },
      ),
    ).rejects.toThrow("rollback invitation read");
    expect(
      (
        await userPool.query<{ count: string }>(
          "SELECT count(*) FROM app.invitations",
        )
      ).rows[0]?.count,
    ).toBe("0");
  });

  test("exposes safe invitation metadata only after token and recipient verification", async () => {
    const inspected = await inspectInvitationAfterTokenVerification(userPool, {
      token: recipientToken,
      verifiedUserId: recipient,
      verifiedEmail: recipientEmail.toUpperCase(),
    });
    expect(inspected).toMatchObject({
      invitation_id: invitationA,
      organization_id: organizationA,
      recipient_email: recipientEmail,
      invited_role: "WORKER",
      invitation_status: "PENDING",
    });
    expect(inspected).not.toHaveProperty("token_hash");

    await expect(
      inspectInvitationAfterTokenVerification(userPool, {
        token: recipientToken,
        verifiedUserId: recipient,
        verifiedEmail: "wrong@example.test",
      }),
    ).resolves.toBeUndefined();
  });

  test("denies PUBLIC and SYSTEM table access for invitation rows", async () => {
    await expect(
      publicPool.query("SELECT id FROM app.invitations"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      systemPool.query("SELECT id FROM app.invitations"),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
