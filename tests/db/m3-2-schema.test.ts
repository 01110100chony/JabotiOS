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
    VALUES ('${userId}', 'sales-schema-${userId}@example.test');
    INSERT INTO app.organizations (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      name, slug, timezone, currency, status, field_enabled, textile_enabled,
      plan_label, access_state, member_limit, object_quota_bytes
    ) VALUES (
      '${organizationId}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
      'Sales Schema Org', 'sales-schema-${organizationId}', 'UTC', 'BRL', 'ACTIVE', true, false,
      'MANUAL', 'ENABLED', 5, 1000000000
    );
    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      user_id, role, status, display_name, activated_at
    ) VALUES (
      '${randomUUID()}', '${organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
      '${userId}', 'OWNER', 'ACTIVE', 'Sales Owner', now()
    );
  `);
  return { organizationId, userId };
}

describe("M3.2 Sales Schema (T07 & T08)", () => {
  test("creates service_requests and catalog_items with migrator ownership and FORCE RLS", () => {
    expect(
      runTestSql(`
        SELECT string_agg(tablename || ':' || tableowner, ',' ORDER BY tablename)
        FROM pg_catalog.pg_tables
        WHERE schemaname = 'app'
          AND tablename IN ('service_requests', 'catalog_items');
      `),
    ).toBe("catalog_items:app_migrator,service_requests:app_migrator");

    expect(
      runTestSql(`
        SELECT string_agg(relname || ':' || relrowsecurity || ':' || relforcerowsecurity, ',' ORDER BY relname)
        FROM pg_catalog.pg_class
        WHERE oid IN (
          'app.service_requests'::regclass,
          'app.catalog_items'::regclass
        );
      `),
    ).toBe("catalog_items:true:true,service_requests:true:true");

    expect(
      runTestSql(`
        SELECT has_table_privilege('app_user_runtime', 'app.service_requests', 'DELETE')
          || '|' || has_table_privilege('app_user_runtime', 'app.catalog_items', 'DELETE');
      `),
    ).toBe("false|false");
  });

  test("enforces tenant-safe composite foreign keys on service_requests and rejects cross-tenant customer", () => {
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
        ('${customerA}', '${orgA.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}', 'Cust A', 'PERSON', 'ACTIVE'),
        ('${customerB}', '${orgB.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}', 'Cust B', 'PERSON', 'ACTIVE');
    `);

    // Valid service request belonging to Org A with customer in Org A
    const reqA = randomUUID();
    runTestSql(`
      INSERT INTO app.service_requests (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        customer_id, description, source, status
      ) VALUES (
        '${reqA}', '${orgA.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
        '${customerA}', 'Service request in Org A', 'EMAIL', 'OPEN'
      );
    `);

    // Cross-tenant: service request in Org A referencing customer in Org B -> rejected!
    expect(() =>
      runTestSql(`
        INSERT INTO app.service_requests (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          customer_id, description, source, status
        ) VALUES (
          '${randomUUID()}', '${orgA.organizationId}', '${correlationId}', '${operationId}', 'SYSTEM',
          '${customerB}', 'Cross-tenant request', 'PHONE', 'OPEN'
        );
      `),
    ).toThrow();
  });

  test("proves CONVERTED is unavailable in M3.2 on service_requests", () => {
    const org = seedRoot();
    const correlationId = randomUUID();
    const operationId = randomUUID();

    // Inserting status = 'CONVERTED' must be rejected by check constraint
    expect(() =>
      runTestSql(`
        INSERT INTO app.service_requests (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          description, source, status
        ) VALUES (
          '${randomUUID()}', '${org.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'Invalid converted request', 'EMAIL', 'CONVERTED'
        );
      `),
    ).toThrow();
  });

  test("enforces timestamp and state constraints on service_requests", () => {
    const org = seedRoot();
    const correlationId = randomUUID();
    const operationId = randomUUID();

    // OPEN with qualified_at must fail
    expect(() =>
      runTestSql(`
        INSERT INTO app.service_requests (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          description, source, status, qualified_at
        ) VALUES (
          '${randomUUID()}', '${org.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'Invalid open request', 'EMAIL', 'OPEN', now()
        );
      `),
    ).toThrow();

    // QUALIFIED without qualified_at must fail
    expect(() =>
      runTestSql(`
        INSERT INTO app.service_requests (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          description, source, status
        ) VALUES (
          '${randomUUID()}', '${org.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'Invalid qualified request', 'EMAIL', 'QUALIFIED'
        );
      `),
    ).toThrow();

    // CLOSED without closed_at must fail
    expect(() =>
      runTestSql(`
        INSERT INTO app.service_requests (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          description, source, status
        ) VALUES (
          '${randomUUID()}', '${org.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'Invalid closed request', 'EMAIL', 'CLOSED'
        );
      `),
    ).toThrow();
  });

  test("enforces catalog item code unique per organization and BRL/ceiling rules", () => {
    const orgA = seedRoot();
    const orgB = seedRoot();
    const correlationId = randomUUID();
    const operationId = randomUUID();

    // Item with code 'SRV-01' in Org A
    runTestSql(`
      INSERT INTO app.catalog_items (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        code, name, kind, unit, quantity_scale, default_unit_price_minor, currency, status
      ) VALUES (
        '${randomUUID()}', '${orgA.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
        'SRV-01', 'Service 1', 'SERVICE', 'H', 2, 15000, 'BRL', 'ACTIVE'
      );
    `);

    // Duplicate code in same Org A must fail
    expect(() =>
      runTestSql(`
        INSERT INTO app.catalog_items (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          code, name, kind, unit, quantity_scale, default_unit_price_minor, currency, status
        ) VALUES (
          '${randomUUID()}', '${orgA.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'SRV-01', 'Duplicate Service', 'SERVICE', 'H', 2, 20000, 'BRL', 'ACTIVE'
        );
      `),
    ).toThrow();

    // Same code 'SRV-01' in Org B is allowed (tenant-scoped alternate key)
    expect(() =>
      runTestSql(`
        INSERT INTO app.catalog_items (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          code, name, kind, unit, quantity_scale, default_unit_price_minor, currency, status
        ) VALUES (
          '${randomUUID()}', '${orgB.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'SRV-01', 'Service 1 Org B', 'SERVICE', 'H', 2, 15000, 'BRL', 'ACTIVE'
        );
      `),
    ).not.toThrow();

    // Non-BRL currency rejected
    expect(() =>
      runTestSql(`
        INSERT INTO app.catalog_items (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          code, name, kind, unit, quantity_scale, default_unit_price_minor, currency, status
        ) VALUES (
          '${randomUUID()}', '${orgA.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'SRV-USD', 'USD Item', 'SERVICE', 'UN', 0, 100, 'USD', 'ACTIVE'
        );
      `),
    ).toThrow();

    // Price > 9e15 rejected
    expect(() =>
      runTestSql(`
        INSERT INTO app.catalog_items (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          code, name, kind, unit, quantity_scale, default_unit_price_minor, currency, status
        ) VALUES (
          '${randomUUID()}', '${orgA.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
          'SRV-EXPENSIVE', 'Too Expensive', 'SERVICE', 'UN', 0, 9000000000000001, 'BRL', 'ACTIVE'
        );
      `),
    ).toThrow();
  });

  test("enforces immutability triggers, optimistic concurrency and reject_delete", () => {
    const org = seedRoot();
    const correlationId = randomUUID();
    const operationId = randomUUID();
    const reqId = randomUUID();
    const itemId = randomUUID();

    runTestSql(`
      INSERT INTO app.service_requests (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        description, source, status
      ) VALUES (
        '${reqId}', '${org.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
        'Original Description', 'EMAIL', 'OPEN'
      );

      INSERT INTO app.catalog_items (
        id, organization_id, provenance_source, correlation_id, client_operation_id,
        code, name, kind, unit, quantity_scale, default_unit_price_minor, currency, status
      ) VALUES (
        '${itemId}', '${org.organizationId}', 'SYSTEM', '${correlationId}', '${operationId}',
        'MAT-01', 'Cotton Fabric', 'MATERIAL', 'M', 3, 2500, 'BRL', 'ACTIVE'
      );
    `);

    // Stale version on service_requests rejected
    expect(() =>
      runTestSql(`
        UPDATE app.service_requests
        SET description = 'Updated', version = 3
        WHERE id = '${reqId}';
      `),
    ).toThrow(/stale service request version/);

    // Stale version on catalog_items rejected
    expect(() =>
      runTestSql(`
        UPDATE app.catalog_items
        SET name = 'Updated Name', version = 3
        WHERE id = '${itemId}';
      `),
    ).toThrow(/stale catalog item version/);

    // Immutable code on catalog_items rejected
    expect(() =>
      runTestSql(`
        UPDATE app.catalog_items
        SET code = 'MAT-CHANGED', version = 2
        WHERE id = '${itemId}';
      `),
    ).toThrow(/immutable catalog item field/);

    // Ordinary DELETE on both tables rejected by reject_delete trigger
    expect(() =>
      runTestSql(`
        DELETE FROM app.service_requests WHERE id = '${reqId}';
      `),
    ).toThrow(/domain rows cannot be deleted/);

    expect(() =>
      runTestSql(`
        DELETE FROM app.catalog_items WHERE id = '${itemId}';
      `),
    ).toThrow(/domain rows cannot be deleted/);
  });

  test("enforces M3 universal text limits and standard quantity scales", () => {
    const org = seedRoot();
    const base = `'${org.organizationId}', 'SYSTEM', '${randomUUID()}', '${randomUUID()}'`;

    expect(() =>
      runTestSql(`
        INSERT INTO app.customers (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          display_name, kind, status
        ) VALUES ('${randomUUID()}', ${base}, repeat('N', 201), 'PERSON', 'ACTIVE');
      `),
    ).toThrow();

    expect(() =>
      runTestSql(`
        INSERT INTO app.service_requests (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          description, source, status
        ) VALUES ('${randomUUID()}', ${base}, repeat('D', 5000), 'MANUAL', 'OPEN');
      `),
    ).not.toThrow();

    expect(() =>
      runTestSql(`
        INSERT INTO app.catalog_items (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          code, name, kind, unit, quantity_scale, currency, status
        ) VALUES ('${randomUUID()}', ${base}, 'UN-BAD', 'Escala inválida', 'SERVICE', 'UN', 1, 'BRL', 'ACTIVE');
      `),
    ).toThrow();
  });
});
