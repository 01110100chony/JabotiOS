import { randomUUID } from "node:crypto";

import { describe, expect, test } from "vitest";

import { runTestSql } from "../support/postgres";

function uuid(): string {
  return randomUUID();
}

describe("M1.1 schema, roles and fail-closed RLS", () => {
  test("creates exactly the authorized application tables with migrator ownership", () => {
    expect(
      runTestSql(`
        SELECT string_agg(tablename || ':' || tableowner, ',' ORDER BY tablename)
        FROM pg_catalog.pg_tables
        WHERE schemaname = 'app'
          AND tablename IN (
            'audit_events',
            'command_receipts',
            'memberships',
            'organizations',
            'retention_policies'
          );
      `),
    ).toBe(
      "audit_events:app_migrator,command_receipts:app_migrator,memberships:app_migrator,organizations:app_migrator,retention_policies:app_migrator",
    );
  });

  test("keeps every runtime and helper role non-privileged and separate", () => {
    expect(
      runTestSql(`
        SELECT string_agg(
          rolname || ':' || rolcanlogin || ':' || rolsuper || ':' || rolcreaterole || ':' || rolcreatedb || ':' || rolreplication || ':' || rolbypassrls,
          ',' ORDER BY rolname
        )
        FROM pg_catalog.pg_roles
        WHERE rolname IN ('app_migrator', 'app_user_runtime', 'app_public_runtime', 'app_system_runtime');
      `),
    ).toBe(
      "app_migrator:false:false:false:false:false:false,app_public_runtime:true:false:false:false:false:false,app_system_runtime:true:false:false:false:false:false,app_user_runtime:true:false:false:false:false:false",
    );

    expect(
      runTestSql(`
        SELECT count(*)
        FROM pg_catalog.pg_auth_members AS membership
        JOIN pg_catalog.pg_roles AS member ON member.oid = membership.member
        WHERE member.rolname IN ('app_user_runtime', 'app_public_runtime', 'app_system_runtime');
      `),
    ).toBe("0");
  });

  test("enables and forces RLS with the integrated M1 policy prefix", () => {
    expect(
      runTestSql(`
        SELECT string_agg(relname || ':' || relrowsecurity || ':' || relforcerowsecurity, ',' ORDER BY relname)
        FROM pg_catalog.pg_class
        WHERE oid IN (
          'app.organizations'::regclass,
          'app.memberships'::regclass,
          'app.audit_events'::regclass,
          'app.command_receipts'::regclass,
          'app.retention_policies'::regclass
        );
      `),
    ).toBe(
      "audit_events:true:true,command_receipts:true:true,memberships:true:true,organizations:true:true,retention_policies:true:true",
    );

    expect(
      Number(
        runTestSql(`
          SELECT count(*)
          FROM pg_catalog.pg_policy
          WHERE polrelid IN (
            'app.organizations'::regclass,
            'app.memberships'::regclass,
            'app.audit_events'::regclass,
            'app.command_receipts'::regclass,
            'app.retention_policies'::regclass
          )
            AND polname !~ '_bootstrap_accept'
            AND polname !~ '^field_'
            AND polname !~ '^textile_'
            AND polname !~ '^finance_'
            AND polname !~ '^m10_'
            AND polname !~ '^m11_'
            AND polname !~ '^m12_'
            AND polname !~ '^recurrence_'
            AND polname NOT IN ('inbox_receipt_authz', 'retention_inbox_select', 'audit_registration_authz')
            AND polname !~ '(outbox|queue|quote_lock|object_lock|storage_|quote_lifecycle|_pdf_|_public_)';
        `),
      ),
    ).toBe(24);
  });

  test("denies all domain rows to runtime roles before M1.2 context exists", () => {
    const organizationId = uuid();
    const correlationId = uuid();
    const operationId = uuid();

    runTestSql(`
      INSERT INTO app.organizations (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        name, slug, timezone, currency, status, field_enabled, textile_enabled,
        plan_label, access_state, member_limit, object_quota_bytes
      ) VALUES (
        '${organizationId}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
        'M1.1 tenant', 'm1-1-${organizationId}', 'America/Sao_Paulo', 'BRL', 'ACTIVE', true, false,
        'MANUAL', 'ENABLED', 5, 1000
      );
    `);

    expect(
      runTestSql(`
        SET SESSION AUTHORIZATION app_user_runtime;
        SELECT count(*) FROM app.organizations;
      `),
    ).toBe("0");

    expect(
      runTestSql(`
        SET SESSION AUTHORIZATION app_system_runtime;
        SELECT count(*) FROM app.organizations;
      `),
    ).toBe("0");
  });

  test("rejects cross-tenant references and malformed hashes", () => {
    const organizationA = uuid();
    const organizationB = uuid();
    const correlationId = uuid();
    const operationId = uuid();
    const userId = uuid();
    const policyId = uuid();

    expect(
      runTestSql(`
        BEGIN;
        INSERT INTO auth.users(id, email) VALUES ('${userId}', '${userId}@example.test');
        INSERT INTO app.organizations (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          name, slug, timezone, currency, status, field_enabled, textile_enabled,
          plan_label, access_state, member_limit, object_quota_bytes
        ) VALUES
          ('${organizationA}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}', 'A', 'a-${organizationA}', 'UTC', 'BRL', 'ACTIVE', true, false, 'MANUAL', 'ENABLED', 5, 1000),
          ('${organizationB}', '${organizationB}', 'SYSTEM', '${correlationId}', '${operationId}', 'B', 'b-${organizationB}', 'UTC', 'BRL', 'ACTIVE', true, false, 'MANUAL', 'ENABLED', 5, 1000);
        INSERT INTO app.memberships (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          user_id, role, status, display_name, activated_at
        ) VALUES ('${uuid()}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}', '${userId}', 'OWNER', 'ACTIVE', 'Owner', transaction_timestamp());
        INSERT INTO app.retention_policies (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          data_class, policy_version, status
        ) VALUES ('${policyId}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}', 'AUDIT', 1, 'DRAFT');
        DO $assert$
        BEGIN
          BEGIN
            INSERT INTO app.audit_events (
              id, organization_id, provenance_source, correlation_id, client_operation_id,
              principal_mode, system_operation, command_name, target_kind, target_id,
              occurred_at, source, after_summary, retention_policy_id
            ) VALUES (
              '${uuid()}', '${organizationB}', 'SYSTEM', '${correlationId}', '${operationId}',
              'SYSTEM', 'PLATFORM_ACCESS', 'Probe', 'organization', '${organizationB}',
              transaction_timestamp(), 'test', '{}'::jsonb, '${policyId}'
            );
            RAISE EXCEPTION 'cross-tenant FK unexpectedly accepted';
          EXCEPTION WHEN foreign_key_violation THEN
            NULL;
          END;
          BEGIN
            INSERT INTO app.command_receipts (
              id, organization_id, provenance_source, correlation_id, client_operation_id,
              principal_mode, principal_key, command_name, request_hash, result_kind,
              result_ids, completed_at
            ) VALUES (
              '${uuid()}', '${organizationA}', 'SYSTEM', '${correlationId}', '${operationId}',
              'SYSTEM', 'PLATFORM_ACCESS', 'Probe', decode('aa', 'hex'), 'organization',
              ARRAY['${organizationA}'::uuid], transaction_timestamp()
            );
            RAISE EXCEPTION 'malformed hash unexpectedly accepted';
          EXCEPTION WHEN check_violation THEN
            NULL;
          END;
        END
        $assert$;
        ROLLBACK;
        SELECT 'PASS';
      `),
    ).toBe("PASS");
  });

  test("enforces optimistic versions, immutable identity and append-only facts", () => {
    const organizationId = uuid();
    const correlationId = uuid();
    const operationId = uuid();
    const policyId = uuid();
    const auditId = uuid();

    expect(
      runTestSql(`
        BEGIN;
        INSERT INTO app.organizations (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          name, slug, timezone, currency, status, field_enabled, textile_enabled,
          plan_label, access_state, member_limit, object_quota_bytes
        ) VALUES (
          '${organizationId}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'Guard', 'guard-${organizationId}', 'UTC', 'BRL', 'ACTIVE', true, false,
          'MANUAL', 'ENABLED', 5, 1000
        );
        INSERT INTO app.retention_policies (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          data_class, policy_version, status
        ) VALUES ('${policyId}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}', 'AUDIT', 1, 'DRAFT');
        INSERT INTO app.audit_events (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          principal_mode, system_operation, command_name, target_kind, target_id,
          occurred_at, source, after_summary, retention_policy_id
        ) VALUES (
          '${auditId}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'SYSTEM', 'PLATFORM_ACCESS', 'Probe', 'organization', '${organizationId}',
          transaction_timestamp(), 'test', '{}'::jsonb, '${policyId}'
        );
        DO $assert$
        BEGIN
          BEGIN
            UPDATE app.organizations SET name = 'stale' WHERE id = '${organizationId}';
            RAISE EXCEPTION 'stale version unexpectedly accepted';
          EXCEPTION WHEN serialization_failure THEN
            NULL;
          END;
          BEGIN
            UPDATE app.audit_events SET reason = 'rewrite' WHERE id = '${auditId}';
            RAISE EXCEPTION 'fact update unexpectedly accepted';
          EXCEPTION WHEN object_not_in_prerequisite_state THEN
            NULL;
          END;
          BEGIN
            DELETE FROM app.audit_events WHERE id = '${auditId}';
            RAISE EXCEPTION 'fact delete unexpectedly accepted';
          EXCEPTION WHEN object_not_in_prerequisite_state THEN
            NULL;
          END;
        END
        $assert$;
        ROLLBACK;
        SELECT 'PASS';
      `),
    ).toBe("PASS");
  });
});
