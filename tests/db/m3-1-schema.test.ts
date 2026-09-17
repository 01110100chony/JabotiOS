import { randomUUID } from "node:crypto";

import { describe, expect, test } from "vitest";

import { runTestSql } from "../support/postgres";

function seedRoot(): { organizationId: string; userId: string } {
  const organizationId = randomUUID();
  const userId = randomUUID();
  const correlationId = randomUUID();
  const operationId = randomUUID();
  runTestSql(`
    INSERT INTO auth.users (id, email)
    VALUES ('${userId}', 'crm-schema-${userId}@example.test');
    INSERT INTO app.organizations (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      name, slug, timezone, currency, status, field_enabled, textile_enabled,
      plan_label, access_state, member_limit, object_quota_bytes
    ) VALUES (
      '${organizationId}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
      'CRM Schema Org', 'crm-schema-${organizationId}', 'UTC', 'BRL', 'ACTIVE', true, false,
      'MANUAL', 'ENABLED', 5, 1000000000
    );
    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      user_id, role, status, display_name, activated_at
    ) VALUES (
      '${randomUUID()}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
      '${userId}', 'OWNER', 'ACTIVE', 'CRM Owner', now()
    );
  `);
  return { organizationId, userId };
}

describe("M3.1 CRM Schema (T04–T06)", () => {
  test("creates customers, contacts, and service_locations with migrator ownership and FORCE RLS", () => {
    expect(
      runTestSql(`
        SELECT string_agg(tablename || ':' || tableowner, ',' ORDER BY tablename)
        FROM pg_catalog.pg_tables
        WHERE schemaname = 'app'
          AND tablename IN ('customers', 'contacts', 'service_locations');
      `),
    ).toBe(
      "contacts:app_migrator,customers:app_migrator,service_locations:app_migrator",
    );

    expect(
      runTestSql(`
        SELECT string_agg(relname || ':' || relrowsecurity || ':' || relforcerowsecurity, ',' ORDER BY relname)
        FROM pg_catalog.pg_class
        WHERE oid IN (
          'app.customers'::regclass,
          'app.contacts'::regclass,
          'app.service_locations'::regclass
        );
      `),
    ).toBe(
      "contacts:true:true,customers:true:true,service_locations:true:true",
    );

    expect(
      runTestSql(`
        SELECT has_table_privilege('app_user_runtime', 'app.customers', 'DELETE')
          || '|' || has_table_privilege('app_user_runtime', 'app.contacts', 'DELETE')
          || '|' || has_table_privilege('app_user_runtime', 'app.service_locations', 'DELETE');
      `),
    ).toBe("false|false|false");
  });

  test("enforces tenant-safe composite foreign keys and rejects cross-tenant parents", () => {
    const orgA = seedRoot();
    const orgB = seedRoot();
    const customerA = randomUUID();
    const customerB = randomUUID();
    const correlationId = randomUUID();
    const operationId = randomUUID();

    runTestSql(`
      INSERT INTO app.customers (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        display_name, kind, status
      ) VALUES
        ('${customerA}', '${orgA.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}', 'Customer A', 'PERSON', 'ACTIVE'),
        ('${customerB}', '${orgB.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}', 'Customer B', 'BUSINESS', 'ACTIVE');
    `);

    // Cross-tenant contact: Org A contact referencing Org B customer
    expect(() =>
      runTestSql(`
        INSERT INTO app.contacts (
          id, organization_id, customer_id, provenance_source, correlation_id, client_operation_id,
          name, email, status
        ) VALUES (
          '${randomUUID()}', '${orgA.organizationId}', '${customerB}', 'SYSTEM', '${correlationId}', '${operationId}',
          'Invalid Contact', 'cross@example.test', 'ACTIVE'
        );
      `),
    ).toThrow();

    // Cross-tenant service location: Org A location referencing Org B customer
    expect(() =>
      runTestSql(`
        INSERT INTO app.service_locations (
          id, organization_id, customer_id, provenance_source, correlation_id, client_operation_id,
          label, address_line, city, region, status
        ) VALUES (
          '${randomUUID()}', '${orgA.organizationId}', '${customerB}', 'SYSTEM', '${correlationId}', '${operationId}',
          'Main Office', '123 Test St', 'City', 'Region', 'ACTIVE'
        );
      `),
    ).toThrow();
  });

  test("enforces check constraints on contact email/phone, kind, and anonymized_at", () => {
    const { organizationId } = seedRoot();
    const customerId = randomUUID();
    const correlationId = randomUUID();
    const operationId = randomUUID();

    runTestSql(`
      INSERT INTO app.customers (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        display_name, kind, status
      ) VALUES (
        '${customerId}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
        'Valid Customer', 'BUSINESS', 'ACTIVE'
      );
    `);

    // Contact with neither email nor phone must fail
    expect(() =>
      runTestSql(`
        INSERT INTO app.contacts (
          id, organization_id, customer_id, provenance_source, correlation_id, client_operation_id,
          name, status
        ) VALUES (
          '${randomUUID()}', '${organizationId}', '${customerId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'No Contact Method', 'ACTIVE'
        );
      `),
    ).toThrow();

    // Invalid customer kind must fail
    expect(() =>
      runTestSql(`
        INSERT INTO app.customers (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          display_name, kind, status
        ) VALUES (
          '${randomUUID()}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'Bad Kind', 'NON_EXISTENT', 'ACTIVE'
        );
      `),
    ).toThrow();

    // Anonymized without anonymized_at must fail
    expect(() =>
      runTestSql(`
        INSERT INTO app.customers (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          display_name, kind, status, anonymized_at
        ) VALUES (
          '${randomUUID()}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'Anon Bad', 'PERSON', 'ANONYMIZED', NULL
        );
      `),
    ).toThrow();
  });

  test("enforces immutability triggers and rejects ordinary DELETE", () => {
    const { organizationId } = seedRoot();
    const customerId = randomUUID();
    const contactId = randomUUID();
    const locationId = randomUUID();
    const correlationId = randomUUID();
    const operationId = randomUUID();

    runTestSql(`
      INSERT INTO app.customers (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        display_name, kind, status
      ) VALUES (
        '${customerId}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
        'Immutable Customer', 'PERSON', 'ACTIVE'
      );
      INSERT INTO app.contacts (
        id, organization_id, customer_id, provenance_source, correlation_id, client_operation_id,
        name, email, status
      ) VALUES (
        '${contactId}', '${organizationId}', '${customerId}', 'SYSTEM', '${correlationId}', '${operationId}',
        'Contact 1', 'contact1@example.test', 'ACTIVE'
      );
      INSERT INTO app.service_locations (
        id, organization_id, customer_id, provenance_source, correlation_id, client_operation_id,
        label, address_line, city, region, status
      ) VALUES (
        '${locationId}', '${organizationId}', '${customerId}', 'SYSTEM', '${correlationId}', '${operationId}',
        'Location 1', 'Address 1', 'City', 'Region', 'ACTIVE'
      );
    `);

    // Changing customer provenance or organization must fail
    expect(() =>
      runTestSql(`
        UPDATE app.customers
        SET organization_id = '${randomUUID()}', version = version + 1
        WHERE id = '${customerId}';
      `),
    ).toThrow();

    // Changing customer_id on contact must fail
    expect(() =>
      runTestSql(`
        UPDATE app.contacts
        SET customer_id = '${randomUUID()}', version = version + 1
        WHERE id = '${contactId}';
      `),
    ).toThrow();

    // Changing customer_id on service_location must fail
    expect(() =>
      runTestSql(`
        UPDATE app.service_locations
        SET customer_id = '${randomUUID()}', version = version + 1
        WHERE id = '${locationId}';
      `),
    ).toThrow();

    // Reject ordinary DELETE
    expect(() =>
      runTestSql(`DELETE FROM app.customers WHERE id = '${customerId}';`),
    ).toThrow();
    expect(() =>
      runTestSql(`DELETE FROM app.contacts WHERE id = '${contactId}';`),
    ).toThrow();
    expect(() =>
      runTestSql(
        `DELETE FROM app.service_locations WHERE id = '${locationId}';`,
      ),
    ).toThrow();
  });

  test("enforces optimistic concurrency and status transitions", () => {
    const { organizationId } = seedRoot();
    const customerId = randomUUID();
    const correlationId = randomUUID();
    const operationId = randomUUID();

    runTestSql(`
      INSERT INTO app.customers (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        display_name, kind, status
      ) VALUES (
        '${customerId}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
        'Concurrency Customer', 'PERSON', 'ACTIVE'
      );
    `);

    // Stale version (not version + 1)
    expect(() =>
      runTestSql(`
        UPDATE app.customers
        SET display_name = 'Updated Name'
        WHERE id = '${customerId}';
      `),
    ).toThrow(/stale customer version/);

    // Valid update to ARCHIVED
    runTestSql(`
      UPDATE app.customers
      SET status = 'ARCHIVED', version = version + 1
      WHERE id = '${customerId}';
    `);

    // Transition from ARCHIVED back to ACTIVE must fail
    expect(() =>
      runTestSql(`
        UPDATE app.customers
        SET status = 'ACTIVE', version = version + 1
        WHERE id = '${customerId}';
      `),
    ).toThrow(/invalid customer transition/);
  });
});
