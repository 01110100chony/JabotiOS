import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Pool } from "pg";

import {
  closeOrganization,
  createOrganization,
  DomainCommandError,
  setAdministrativeAccess,
  updateOrganization,
} from "../../src/server/access/organization-commands";
import {
  auditByAggregate,
  currentOrganization,
  myMemberships,
  myOrganizations,
  purgeEligibility,
  retentionByClass,
} from "../../src/server/access/organization-queries";
import { hashCommandRequest } from "../../src/server/access/request-hash";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { runTestSql } from "../support/postgres";

const userPool = new Pool({
  connectionString:
    "postgresql://app_user_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
  max: 4,
});
const systemPool = new Pool({
  connectionString:
    "postgresql://app_system_runtime:jabotios_test@127.0.0.1:54331/jabotios_test",
  max: 2,
});

const bootstrapUser = randomUUID();
const rollbackUser = randomUUID();
const closeUser = randomUUID();

beforeAll(() => {
  runTestSql(`
    INSERT INTO auth.users(id, email) VALUES
      ('${bootstrapUser}', '${bootstrapUser}@example.test'),
      ('${rollbackUser}', '${rollbackUser}@example.test'),
      ('${closeUser}', '${closeUser}@example.test');
  `);
});

afterAll(async () => {
  await Promise.all([userPool.end(), systemPool.end()]);
});

describe("M1.3 organization bootstrap, commands and atomicity", () => {
  test("serializes concurrent bootstrap to one organization and one OWNER", async () => {
    const clientOperationId = randomUUID();
    const correlationId = randomUUID();
    const input = {
      clientOperationId,
      correlationId,
      verifiedUserId: bootstrapUser,
      name: "Jaboti Concorrente",
      slug: `concurrent-${clientOperationId}`,
      timezone: "America/Sao_Paulo",
      fieldEnabled: true,
      textileEnabled: false,
      ownerDisplayName: "Owner Bootstrap",
    } as const;

    const [first, second] = await Promise.all([
      createOrganization(userPool, input),
      createOrganization(userPool, input),
    ]);

    expect(first.organizationId).toBe(second.organizationId);
    expect(first.membershipId).toBe(second.membershipId);
    expect([first.replayed, second.replayed].sort()).toEqual([false, true]);

    const counts = runTestSql(`
      SELECT
        (SELECT count(*) FROM app.organizations WHERE id = '${first.organizationId}') || '|' ||
        (SELECT count(*) FROM app.memberships WHERE organization_id = '${first.organizationId}' AND role = 'OWNER' AND status = 'ACTIVE') || '|' ||
        (SELECT count(*) FROM app.retention_policies WHERE organization_id = '${first.organizationId}' AND status = 'DRAFT') || '|' ||
        (SELECT count(*) FROM app.audit_events WHERE organization_id = '${first.organizationId}' AND command_name = 'CreateOrganization') || '|' ||
        (SELECT count(*) FROM app.command_receipts WHERE organization_id = '${first.organizationId}' AND command_name = 'CreateOrganization');
    `);
    expect(counts).toBe("1|1|8|1|1");

    await expect(
      createOrganization(userPool, { ...input, name: "Divergent" }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("IDEMPOTENCY_HASH_MISMATCH"),
    });

    const listed = await myOrganizations(userPool, bootstrapUser);
    expect(listed).toEqual([
      {
        organization_id: first.organizationId,
        organization_name: input.name,
        membership_role: "OWNER",
      },
    ]);
  });

  test("updates and administratively suspends with audit and receipt atomicity", async () => {
    const organizations = await myOrganizations(userPool, bootstrapUser);
    const organizationId = organizations[0]?.organization_id;
    if (!organizationId) throw new Error("bootstrap fixture missing");

    const updateOperationId = randomUUID();
    const updated = await updateOrganization(userPool, {
      organizationId,
      verifiedUserId: bootstrapUser,
      expectedVersion: "1",
      name: "Jaboti Atualizada",
      slug: `updated-${organizationId}`,
      timezone: "America/Sao_Paulo",
      fieldEnabled: true,
      textileEnabled: true,
      clientOperationId: updateOperationId,
      correlationId: randomUUID(),
    });
    expect(updated.replayed).toBe(false);

    const replay = await updateOrganization(userPool, {
      organizationId,
      verifiedUserId: bootstrapUser,
      expectedVersion: "1",
      name: "Jaboti Atualizada",
      slug: `updated-${organizationId}`,
      timezone: "America/Sao_Paulo",
      fieldEnabled: true,
      textileEnabled: true,
      clientOperationId: updateOperationId,
      correlationId: randomUUID(),
    });
    expect(replay).toEqual({ organizationId, replayed: true });

    await expect(
      updateOrganization(userPool, {
        organizationId,
        verifiedUserId: bootstrapUser,
        expectedVersion: "1",
        name: "Hash divergente",
        slug: `updated-${organizationId}`,
        timezone: "America/Sao_Paulo",
        fieldEnabled: true,
        textileEnabled: true,
        clientOperationId: updateOperationId,
        correlationId: randomUUID(),
      }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<DomainCommandError>>({
        code: "IDEMPOTENCY_HASH_MISMATCH",
      }),
    );

    const userAudits = await auditByAggregate(
      userPool,
      { organizationId, verifiedUserId: bootstrapUser },
      "organization",
      organizationId,
    );
    expect(userAudits.map((row) => row.command_name)).toEqual([
      "CreateOrganization",
      "UpdateOrganization",
    ]);

    await setAdministrativeAccess(systemPool, {
      organizationId,
      expectedVersion: "2",
      planLabel: "PILOT_MANUAL",
      accessState: "SUSPENDED",
      memberLimit: 7,
      objectQuotaBytes: "2147483648",
      reason: "administrative test",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });

    const view = await currentOrganization(userPool, {
      organizationId,
      verifiedUserId: bootstrapUser,
    });
    expect(view).toMatchObject({
      id: organizationId,
      name: "Jaboti Atualizada",
      access_state: "SUSPENDED",
      plan_label: "PILOT_MANUAL",
      member_limit: 7,
      object_quota_bytes: "2147483648",
      version: "3",
    });

    const memberships = await myMemberships(userPool, {
      organizationId,
      verifiedUserId: bootstrapUser,
    });
    expect(memberships).toHaveLength(1);

    expect(
      runTestSql(`
        SELECT string_agg(command_name, ',' ORDER BY occurred_at, id)
        FROM app.audit_events
        WHERE organization_id = '${organizationId}';
      `),
    ).toBe("CreateOrganization,UpdateOrganization,SetAdministrativeAccess");

    const retention = await retentionByClass(
      userPool,
      { organizationId, verifiedUserId: bootstrapUser },
      "AUDIT",
    );
    expect(retention).toHaveLength(1);
    await expect(
      purgeEligibility(
        userPool,
        { organizationId, verifiedUserId: bootstrapUser },
        "AUDIT",
      ),
    ).resolves.toEqual({ eligible: false, reason: "POLICY_NOT_APPROVED" });
  });

  test("rolls back organization, owner, policies, audit and receipt together", async () => {
    const organizationId = randomUUID();
    const operationId = randomUUID();
    const correlationId = randomUUID();
    const policyIds = Array.from({ length: 8 }, () => randomUUID());
    const requestHash = hashCommandRequest({ name: "Rollback" });

    await expect(
      withTransactionContext(
        userPool,
        {
          mode: "USER",
          organizationId,
          userId: rollbackUser,
          commandName: "CreateOrganization",
        },
        async (client) => {
          await client.query(
            `SELECT * FROM app_private.create_organization(
              $1, $2, $3, $4::uuid[], $5, $6, $7, $8, $9, $10, $11,
              $12, $13, $14, $15
            )`,
            [
              rollbackUser,
              organizationId,
              randomUUID(),
              policyIds,
              randomUUID(),
              randomUUID(),
              "Rollback",
              `rollback-${organizationId}`,
              "UTC",
              true,
              false,
              "Rollback Owner",
              correlationId,
              operationId,
              requestHash,
            ],
          );
          throw new Error("rollback bootstrap");
        },
      ),
    ).rejects.toThrow("rollback bootstrap");

    expect(
      runTestSql(`
        SELECT
          (SELECT count(*) FROM app.organizations WHERE id = '${organizationId}') +
          (SELECT count(*) FROM app.memberships WHERE organization_id = '${organizationId}') +
          (SELECT count(*) FROM app.retention_policies WHERE organization_id = '${organizationId}') +
          (SELECT count(*) FROM app.audit_events WHERE organization_id = '${organizationId}') +
          (SELECT count(*) FROM app.command_receipts WHERE organization_id = '${organizationId}');
      `),
    ).toBe("0");
  });

  test("closes an organization through the named USER command", async () => {
    const created = await createOrganization(userPool, {
      verifiedUserId: closeUser,
      name: "Close Fixture",
      slug: `close-${closeUser}`,
      timezone: "UTC",
      fieldEnabled: true,
      textileEnabled: false,
      ownerDisplayName: "Closer",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    const closed = await closeOrganization(userPool, {
      organizationId: created.organizationId,
      verifiedUserId: closeUser,
      expectedVersion: "1",
      reason: "requested closure",
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
    });
    expect(closed).toEqual({
      organizationId: created.organizationId,
      replayed: false,
    });
    expect(
      runTestSql(
        `SELECT status || '|' || version FROM app.organizations WHERE id = '${created.organizationId}';`,
      ),
    ).toBe("CLOSED|2");
  });
});
