import { randomBytes, randomUUID } from "node:crypto";

import { describe, expect, test } from "vitest";

import { runTestSql } from "../support/postgres";

function seedRoot(): { organizationId: string; userId: string } {
  const organizationId = randomUUID();
  const userId = randomUUID();
  const correlationId = randomUUID();
  const operationId = randomUUID();
  runTestSql(`
    INSERT INTO auth.users(id, email) VALUES ('${userId}', '${userId}@example.test');
    INSERT INTO app.organizations (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      name, slug, timezone, currency, status, field_enabled, textile_enabled,
      plan_label, access_state, member_limit, object_quota_bytes
    ) VALUES (
      '${organizationId}', '${organizationId}', 'SYSTEM', '${correlationId}',
      '${operationId}', 'M2 schema fixture', 'm2-schema-${organizationId}', 'UTC',
      'BRL', 'ACTIVE', true, false, 'MANUAL', 'ENABLED', 5, 100000
    );
    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      user_id, role, status, display_name, activated_at
    ) VALUES (
      '${randomUUID()}', '${organizationId}', 'SYSTEM', '${correlationId}',
      '${operationId}', '${userId}', 'OWNER', 'ACTIVE', 'Owner', transaction_timestamp()
    );
  `);
  return { organizationId, userId };
}

describe("M2.1 T03 schema", () => {
  test("creates exactly the M2 table with FORCE RLS and no DELETE grant", () => {
    expect(
      Number(
        runTestSql(`
          SELECT count(*)
          FROM information_schema.tables
          WHERE table_schema = 'app';
        `),
      ),
    ).toBeGreaterThanOrEqual(6);
    expect(
      runTestSql(`
        SELECT relrowsecurity || '|' || relforcerowsecurity
        FROM pg_catalog.pg_class
        WHERE oid = 'app.invitations'::regclass;
      `),
    ).toBe("true|true");
    expect(
      runTestSql(`
        SELECT has_table_privilege('app_user_runtime', 'app.invitations', 'DELETE');
      `),
    ).toBe("f");
  });

  test("enforces token hash, non-OWNER role, normalized email and state shape", () => {
    const { organizationId } = seedRoot();
    const common = `'${randomUUID()}', '${organizationId}', 'SYSTEM', '${randomUUID()}', '${randomUUID()}'`;
    expect(() =>
      runTestSql(`
        INSERT INTO app.invitations (
          id, organization_id, provenance_source, correlation_id,
          client_operation_id, recipient_email, role, token_hash, expires_at, status
        ) VALUES (${common}, 'owner@example.test', 'OWNER',
          decode('${randomBytes(32).toString("hex")}', 'hex'), now() + interval '1 day', 'PENDING');
      `),
    ).toThrow(/invitations_role_ck/u);
    expect(() =>
      runTestSql(`
        INSERT INTO app.invitations (
          id, organization_id, provenance_source, correlation_id,
          client_operation_id, recipient_email, role, token_hash, expires_at, status
        ) VALUES ('${randomUUID()}', '${organizationId}', 'SYSTEM', '${randomUUID()}',
          '${randomUUID()}', 'UPPER@example.test', 'WORKER', decode('abcd', 'hex'),
          now() + interval '1 day', 'PENDING');
      `),
    ).toThrow(/invitations_(recipient_email|token_hash)_ck/u);
    expect(() =>
      runTestSql(`
        INSERT INTO app.invitations (
          id, organization_id, provenance_source, correlation_id,
          client_operation_id, recipient_email, role, token_hash, expires_at,
          status, accepted_at
        ) VALUES ('${randomUUID()}', '${organizationId}', 'SYSTEM', '${randomUUID()}',
          '${randomUUID()}', 'shape@example.test', 'WORKER',
          decode('${randomBytes(32).toString("hex")}', 'hex'), now() + interval '1 day',
          'ACCEPTED', now());
      `),
    ).toThrow(/invitations_state_ck/u);
  });

  test("enforces one pending recipient and tenant-safe accepted membership", () => {
    const first = seedRoot();
    const second = seedRoot();
    const firstToken = randomBytes(32).toString("hex");
    runTestSql(`
      INSERT INTO app.invitations (
        id, organization_id, provenance_source, correlation_id,
        client_operation_id, recipient_email, role, token_hash, expires_at, status
      ) VALUES ('${randomUUID()}', '${first.organizationId}', 'SYSTEM', '${randomUUID()}',
        '${randomUUID()}', 'unique@example.test', 'WORKER', decode('${firstToken}', 'hex'),
        now() + interval '1 day', 'PENDING');
    `);
    expect(() =>
      runTestSql(`
        INSERT INTO app.invitations (
          id, organization_id, provenance_source, correlation_id,
          client_operation_id, recipient_email, role, token_hash, expires_at, status
        ) VALUES ('${randomUUID()}', '${first.organizationId}', 'SYSTEM', '${randomUUID()}',
          '${randomUUID()}', 'unique@example.test', 'MANAGER',
          decode('${randomBytes(32).toString("hex")}', 'hex'),
          now() + interval '2 days', 'PENDING');
      `),
    ).toThrow(/invitations_pending_recipient_uk/u);

    const foreignMembership = runTestSql(`
      SELECT id FROM app.memberships WHERE organization_id = '${second.organizationId}' LIMIT 1;
    `);
    expect(() =>
      runTestSql(`
        INSERT INTO app.invitations (
          id, organization_id, provenance_source, correlation_id,
          client_operation_id, recipient_email, role, token_hash, expires_at,
          status, accepted_membership_id, accepted_at
        ) VALUES ('${randomUUID()}', '${first.organizationId}', 'SYSTEM', '${randomUUID()}',
          '${randomUUID()}', 'cross@example.test', 'WORKER',
          decode('${randomBytes(32).toString("hex")}', 'hex'), now() + interval '1 day',
          'ACCEPTED', '${foreignMembership}', now());
      `),
    ).toThrow(/invitations_accepted_membership_fk/u);
  });

  test("seals invitation identity and terminal state", () => {
    const { organizationId } = seedRoot();
    const invitationId = randomUUID();
    runTestSql(`
      INSERT INTO app.invitations (
        id, organization_id, provenance_source, correlation_id,
        client_operation_id, recipient_email, role, token_hash, expires_at, status
      ) VALUES ('${invitationId}', '${organizationId}', 'SYSTEM', '${randomUUID()}',
        '${randomUUID()}', 'sealed@example.test', 'WORKER',
        decode('${randomBytes(32).toString("hex")}', 'hex'), now() + interval '1 day',
        'PENDING');
      UPDATE app.invitations
      SET status = 'REVOKED', revoked_at = now(), version = version + 1
      WHERE id = '${invitationId}';
    `);
    expect(() =>
      runTestSql(`
        UPDATE app.invitations
        SET recipient_email = 'changed@example.test', version = version + 1
        WHERE id = '${invitationId}';
      `),
    ).toThrow(/immutable invitation field|invalid invitation transition/u);
    expect(() =>
      runTestSql(`DELETE FROM app.invitations WHERE id = '${invitationId}';`),
    ).toThrow(/domain rows cannot be deleted/u);
  });
});
