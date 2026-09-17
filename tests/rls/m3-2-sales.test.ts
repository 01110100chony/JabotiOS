import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Pool } from "pg";

import { withTransactionContext } from "../../src/server/db/transaction-context";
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

const orgA = randomUUID();
const orgB = randomUUID();
const ownerA = randomUUID();
const managerA = randomUUID();
const workerA = randomUUID();
const suspendedOwnerA = randomUUID();
const ownerB = randomUUID();

const customerA = randomUUID();
const requestA = randomUUID();
const requestB = randomUUID();
const itemA = randomUUID();
const itemB = randomUUID();

beforeAll(() => {
  const correlationId = randomUUID();
  const operationId = randomUUID();

  runTestSql(`
    INSERT INTO auth.users (id, email) VALUES
      ('${ownerA}', 'sales-owner-${ownerA}@example.test'),
      ('${managerA}', 'sales-mgr-${managerA}@example.test'),
      ('${workerA}', 'sales-wrk-${workerA}@example.test'),
      ('${suspendedOwnerA}', 'sales-susp-${suspendedOwnerA}@example.test'),
      ('${ownerB}', 'sales-owner-${ownerB}@example.test');

    INSERT INTO app.organizations (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      name, slug, timezone, currency, status, field_enabled, textile_enabled,
      plan_label, access_state, member_limit, object_quota_bytes
    ) VALUES
      ('${orgA}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       'Sales Org A', 'sales-org-a-${orgA}', 'UTC', 'BRL', 'ACTIVE', true, false,
       'MANUAL', 'ENABLED', 10, 100000),
      ('${orgB}', '${orgB}', 'SYSTEM', '${correlationId}', '${operationId}',
       'Sales Org B', 'sales-org-b-${orgB}', 'UTC', 'BRL', 'ACTIVE', true, false,
       'MANUAL', 'ENABLED', 10, 100000);

    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      user_id, role, status, display_name, activated_at, suspended_at
    ) VALUES
      ('${randomUUID()}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${ownerA}', 'OWNER', 'ACTIVE', 'Sales Owner A', now(), NULL),
      ('${randomUUID()}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${managerA}', 'MANAGER', 'ACTIVE', 'Sales Manager A', now(), NULL),
      ('${randomUUID()}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${workerA}', 'WORKER', 'ACTIVE', 'Sales Worker A', now(), NULL),
      ('${randomUUID()}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${suspendedOwnerA}', 'OWNER', 'SUSPENDED', 'Sales Suspended A', now(), now()),
      ('${randomUUID()}', '${orgB}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${ownerB}', 'OWNER', 'ACTIVE', 'Sales Owner B', now(), NULL);

    INSERT INTO app.customers (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      display_name, kind, email, phone, status
    ) VALUES
      ('${customerA}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       'Sales Customer A', 'PERSON', 'sales-a@example.test', '11999999999', 'ACTIVE');

    INSERT INTO app.service_requests (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      customer_id, description, source, status
    ) VALUES
      ('${requestA}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${customerA}', 'Intake Request A', 'EMAIL', 'OPEN'),
      ('${requestB}', '${orgB}', 'SYSTEM', '${correlationId}', '${operationId}',
       NULL, 'Intake Request B', 'PHONE', 'OPEN');

    INSERT INTO app.catalog_items (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      code, name, kind, unit, quantity_scale, default_unit_price_minor, currency, status
    ) VALUES
      ('${itemA}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       'SRV-A', 'Service Item A', 'SERVICE', 'H', 2, 10000, 'BRL', 'ACTIVE'),
      ('${itemB}', '${orgB}', 'SYSTEM', '${correlationId}', '${operationId}',
       'SRV-B', 'Service Item B', 'SERVICE', 'UN', 0, 5000, 'BRL', 'ACTIVE');
  `);
});

afterAll(async () => {
  await Promise.all([userPool.end(), publicPool.end()]);
});

describe("M3.2 SALES RLS: OWNER and MANAGER Access", () => {
  test("OWNER can read service_requests and catalog_items for their organization", async () => {
    const result = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "OpenIntake",
      },
      async (client) => {
        const reqs = await client.query(
          "SELECT id, description FROM app.service_requests",
        );
        const items = await client.query(
          "SELECT id, code, name FROM app.catalog_items",
        );
        return { reqCount: reqs.rows.length, itemCount: items.rows.length };
      },
    );

    expect(result.reqCount).toBe(1);
    expect(result.itemCount).toBe(1);
  });

  test("MANAGER can read service_requests and catalog_items for their organization", async () => {
    const result = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: managerA,
        commandName: "ActiveCatalog",
      },
      async (client) => {
        const reqs = await client.query(
          "SELECT id, description FROM app.service_requests",
        );
        const items = await client.query(
          "SELECT id, code, name FROM app.catalog_items",
        );
        return { reqCount: reqs.rows.length, itemCount: items.rows.length };
      },
    );

    expect(result.reqCount).toBe(1);
    expect(result.itemCount).toBe(1);
  });

  test("OWNER can insert and update service_requests", async () => {
    const newReqId = randomUUID();
    const correlationId = randomUUID();
    const operationId = randomUUID();

    await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "CreateServiceRequest",
      },
      async (client) => {
        await client.query(
          `INSERT INTO app.service_requests (
            id, organization_id, provenance_source, correlation_id, client_operation_id,
            description, source, status
          ) VALUES ($1, $2, 'USER_ENTRY', $3, $4, $5, 'PHONE', 'OPEN')`,
          [newReqId, orgA, correlationId, operationId, "Owner Created Request"],
        );

        await client.query(
          `UPDATE app.service_requests
           SET status = 'QUALIFIED', qualified_at = now(), version = 2
           WHERE id = $1`,
          [newReqId],
        );
      },
    );
  });

  test("MANAGER can insert and update catalog_items", async () => {
    const newItemId = randomUUID();
    const correlationId = randomUUID();
    const operationId = randomUUID();

    await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: managerA,
        commandName: "CreateCatalogItem",
      },
      async (client) => {
        await client.query(
          `INSERT INTO app.catalog_items (
            id, organization_id, provenance_source, correlation_id, client_operation_id,
            code, name, kind, unit, quantity_scale, default_unit_price_minor, currency, status
          ) VALUES ($1, $2, 'USER_ENTRY', $3, $4, 'MAT-MGR', 'Manager Material', 'MATERIAL', 'KG', 3, 4500, 'BRL', 'ACTIVE')`,
          [newItemId, orgA, correlationId, operationId],
        );

        await client.query(
          `UPDATE app.catalog_items
           SET name = 'Manager Material Updated', version = 2
           WHERE id = $1`,
          [newItemId],
        );
      },
    );
  });
});

describe("M3.2 SALES RLS: WORKER Denial (No broad intake/catalog access)", () => {
  test("WORKER cannot read service_requests (returns 0 rows)", async () => {
    const rows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: workerA,
        commandName: "OpenIntake",
      },
      async (client) => {
        const result = await client.query(
          "SELECT id FROM app.service_requests",
        );
        return result.rows;
      },
    );
    expect(rows).toHaveLength(0);
  });

  test("WORKER cannot insert service_requests (policy WITH CHECK violation)", async () => {
    await expect(
      withTransactionContext(
        userPool,
        {
          mode: "USER",
          organizationId: orgA,
          userId: workerA,
          commandName: "CreateServiceRequest",
        },
        async (client) => {
          await client.query(
            `INSERT INTO app.service_requests (
              id, organization_id, provenance_source, correlation_id, client_operation_id,
              description, source, status
            ) VALUES ($1, $2, 'USER_ENTRY', $3, $4, 'Worker req', 'EMAIL', 'OPEN')`,
            [randomUUID(), orgA, randomUUID(), randomUUID()],
          );
        },
      ),
    ).rejects.toThrow();
  });

  test("WORKER cannot read or insert catalog_items", async () => {
    const rows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: workerA,
        commandName: "ActiveCatalog",
      },
      async (client) => {
        const result = await client.query("SELECT id FROM app.catalog_items");
        return result.rows;
      },
    );
    expect(rows).toHaveLength(0);

    await expect(
      withTransactionContext(
        userPool,
        {
          mode: "USER",
          organizationId: orgA,
          userId: workerA,
          commandName: "CreateCatalogItem",
        },
        async (client) => {
          await client.query(
            `INSERT INTO app.catalog_items (
              id, organization_id, provenance_source, correlation_id, client_operation_id,
              code, name, kind, unit, quantity_scale, default_unit_price_minor, currency, status
            ) VALUES ($1, $2, 'USER_ENTRY', $3, $4, 'WRK-1', 'Worker Item', 'SERVICE', 'UN', 0, 100, 'BRL', 'ACTIVE')`,
            [randomUUID(), orgA, randomUUID(), randomUUID()],
          );
        },
      ),
    ).rejects.toThrow();
  });
});

describe("M3.2 SALES RLS: Tenant A/B Isolation and Suspended Membership", () => {
  test("Tenant A cannot see Tenant B service_requests or catalog_items", async () => {
    const result = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "OpenIntake",
      },
      async (client) => {
        const reqs = await client.query(
          "SELECT id FROM app.service_requests WHERE id = $1",
          [requestB],
        );
        const items = await client.query(
          "SELECT id FROM app.catalog_items WHERE id = $1",
          [itemB],
        );
        return { reqs: reqs.rows, items: items.rows };
      },
    );

    expect(result.reqs).toHaveLength(0);
    expect(result.items).toHaveLength(0);
  });

  test("Tenant A cannot update Tenant B records", async () => {
    await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "CloseRequest",
      },
      async (client) => {
        const result = await client.query(
          "UPDATE app.service_requests SET status = 'CLOSED', closed_at = now(), version = 2 WHERE id = $1",
          [requestB],
        );
        expect(result.rowCount).toBe(0);
      },
    );
  });

  test("Suspended owner cannot read or mutate SALES records", async () => {
    const rows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: suspendedOwnerA,
        commandName: "OpenIntake",
      },
      async (client) => {
        const result = await client.query(
          "SELECT id FROM app.service_requests",
        );
        return result.rows;
      },
    );
    expect(rows).toHaveLength(0);

    await expect(
      withTransactionContext(
        userPool,
        {
          mode: "USER",
          organizationId: orgA,
          userId: suspendedOwnerA,
          commandName: "CreateServiceRequest",
        },
        async (client) => {
          await client.query(
            `INSERT INTO app.service_requests (
              id, organization_id, provenance_source, correlation_id, client_operation_id,
              description, source, status
            ) VALUES ($1, $2, 'USER_ENTRY', $3, $4, 'Suspended req', 'PHONE', 'OPEN')`,
            [randomUUID(), orgA, randomUUID(), randomUUID()],
          );
        },
      ),
    ).rejects.toThrow();
  });
});

describe("M3.2 SALES RLS: Fail-Closed and Public Denial", () => {
  test("fails closed when transaction context is missing", async () => {
    const client = await userPool.connect();
    try {
      await client.query("BEGIN;");
      const reqResult = await client.query(
        "SELECT id FROM app.service_requests",
      );
      const itemResult = await client.query("SELECT id FROM app.catalog_items");
      expect(reqResult.rows).toHaveLength(0);
      expect(itemResult.rows).toHaveLength(0);

      // INSERT without context fails WITH CHECK
      await expect(
        client.query(
          `INSERT INTO app.service_requests (
            id, organization_id, provenance_source, correlation_id, client_operation_id,
            description, source, status
          ) VALUES ($1, $2, 'USER_ENTRY', $3, $4, 'No context req', 'PHONE', 'OPEN')`,
          [randomUUID(), orgA, randomUUID(), randomUUID()],
        ),
      ).rejects.toThrow();

      await client.query("ROLLBACK;");
    } finally {
      client.release();
    }
  });

  test("app_public_runtime is denied on SALES tables", async () => {
    await expect(
      publicPool.query("SELECT id FROM app.service_requests"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      publicPool.query("SELECT id FROM app.catalog_items"),
    ).rejects.toMatchObject({ code: "42501" });
  });

  test("connection pool reuse does not leak tenant authority", async () => {
    // 1. Transaction under Tenant A
    await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "OpenIntake",
      },
      async (client) => {
        const result = await client.query(
          "SELECT id FROM app.service_requests WHERE organization_id = $1",
          [orgA],
        );
        expect(result.rows.length).toBeGreaterThanOrEqual(1);
      },
    );

    // 2. Transaction on reused connection under Tenant B must not see Tenant A
    await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgB,
        userId: ownerB,
        commandName: "OpenIntake",
      },
      async (client) => {
        const result = await client.query(
          "SELECT id FROM app.service_requests WHERE organization_id = $1",
          [orgA],
        );
        expect(result.rows).toHaveLength(0);
      },
    );
  });
});
