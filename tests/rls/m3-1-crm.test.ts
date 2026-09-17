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
const customerB = randomUUID();
const contactA = randomUUID();
const locationA = randomUUID();

beforeAll(() => {
  const correlationId = randomUUID();
  const operationId = randomUUID();

  runTestSql(`
    INSERT INTO auth.users (id, email) VALUES
      ('${ownerA}', '${ownerA}@example.test'),
      ('${managerA}', '${managerA}@example.test'),
      ('${workerA}', '${workerA}@example.test'),
      ('${suspendedOwnerA}', '${suspendedOwnerA}@example.test'),
      ('${ownerB}', '${ownerB}@example.test');

    INSERT INTO app.organizations (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      name, slug, timezone, currency, status, field_enabled, textile_enabled,
      plan_label, access_state, member_limit, object_quota_bytes
    ) VALUES
      ('${orgA}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       'CRM Org A', 'crm-org-a-${orgA}', 'UTC', 'BRL', 'ACTIVE', true, false,
       'MANUAL', 'ENABLED', 10, 100000),
      ('${orgB}', '${orgB}', 'SYSTEM', '${correlationId}', '${operationId}',
       'CRM Org B', 'crm-org-b-${orgB}', 'UTC', 'BRL', 'ACTIVE', true, false,
       'MANUAL', 'ENABLED', 10, 100000);

    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      user_id, role, status, display_name, activated_at, suspended_at
    ) VALUES
      ('${randomUUID()}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${ownerA}', 'OWNER', 'ACTIVE', 'Owner A', now(), NULL),
      ('${randomUUID()}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${managerA}', 'MANAGER', 'ACTIVE', 'Manager A', now(), NULL),
      ('${randomUUID()}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${workerA}', 'WORKER', 'ACTIVE', 'Worker A', now(), NULL),
      ('${randomUUID()}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${suspendedOwnerA}', 'OWNER', 'SUSPENDED', 'Suspended A', now(), now()),
      ('${randomUUID()}', '${orgB}', 'SYSTEM', '${correlationId}', '${operationId}',
       '${ownerB}', 'OWNER', 'ACTIVE', 'Owner B', now(), NULL);

    INSERT INTO app.customers (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      display_name, kind, email, phone, status
    ) VALUES
      ('${customerA}', '${orgA}', 'SYSTEM', '${correlationId}', '${operationId}',
       'Customer Alpha', 'PERSON', 'alpha@example.test', '11999999999', 'ACTIVE'),
      ('${customerB}', '${orgB}', 'SYSTEM', '${correlationId}', '${operationId}',
       'Customer Beta', 'BUSINESS', 'beta@example.test', '11888888888', 'ACTIVE');

    INSERT INTO app.contacts (
      id, organization_id, customer_id, provenance_source, correlation_id, client_operation_id,
      name, email, phone, operational_visible, status
    ) VALUES
      ('${contactA}', '${orgA}', '${customerA}', 'SYSTEM', '${correlationId}', '${operationId}',
       'Contact Alpha', 'contact-alpha@example.test', NULL, true, 'ACTIVE');

    INSERT INTO app.service_locations (
      id, organization_id, customer_id, provenance_source, correlation_id, client_operation_id,
      label, address_line, city, region, status
    ) VALUES
      ('${locationA}', '${orgA}', '${customerA}', 'SYSTEM', '${correlationId}', '${operationId}',
       'HQ Alpha', 'Rua Alpha, 100', 'Apucarana', 'PR', 'ACTIVE');
  `);
});

afterAll(async () => {
  await Promise.all([userPool.end(), publicPool.end()]);
});

describe("M3.1 CRM RLS", () => {
  test("allows OWNER and MANAGER of tenant A to SELECT customers, contacts, and service_locations", async () => {
    // OWNER
    const ownerCustomerRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "CustomerSearch",
      },
      async (client) =>
        (
          await client.query("SELECT id FROM app.customers WHERE id = $1", [
            customerA,
          ])
        ).rows,
    );
    expect(ownerCustomerRows).toHaveLength(1);

    const ownerContactRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "CustomerContacts",
      },
      async (client) =>
        (
          await client.query("SELECT id FROM app.contacts WHERE id = $1", [
            contactA,
          ])
        ).rows,
    );
    expect(ownerContactRows).toHaveLength(1);

    const ownerLocationRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "CustomerLocations",
      },
      async (client) =>
        (
          await client.query(
            "SELECT id FROM app.service_locations WHERE id = $1",
            [locationA],
          )
        ).rows,
    );
    expect(ownerLocationRows).toHaveLength(1);

    // MANAGER
    const managerCustomerRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: managerA,
        commandName: "CustomerSearch",
      },
      async (client) =>
        (
          await client.query("SELECT id FROM app.customers WHERE id = $1", [
            customerA,
          ])
        ).rows,
    );
    expect(managerCustomerRows).toHaveLength(1);

    const managerContactRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: managerA,
        commandName: "CustomerContacts",
      },
      async (client) =>
        (
          await client.query("SELECT id FROM app.contacts WHERE id = $1", [
            contactA,
          ])
        ).rows,
    );
    expect(managerContactRows).toHaveLength(1);
  });

  test("denies WORKER direct CRM reads and writes (no assigned work in M3)", async () => {
    const workerCustomerRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: workerA,
        commandName: "CustomerSearch",
      },
      async (client) =>
        (await client.query("SELECT id FROM app.customers")).rows,
    );
    expect(workerCustomerRows).toHaveLength(0);

    const workerContactRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: workerA,
        commandName: "CustomerContacts",
      },
      async (client) =>
        (await client.query("SELECT id FROM app.contacts")).rows,
    );
    expect(workerContactRows).toHaveLength(0);

    await expect(
      withTransactionContext(
        userPool,
        {
          mode: "USER",
          organizationId: orgA,
          userId: workerA,
          commandName: "CreateCustomer",
        },
        async (client) =>
          client.query(
            `INSERT INTO app.customers (
              id, organization_id, provenance_source, correlation_id, client_operation_id,
              display_name, kind, status
            ) VALUES ($1, $2, 'USER_ENTRY', $3, $4, 'Worker Client', 'PERSON', 'ACTIVE')`,
            [randomUUID(), orgA, randomUUID(), randomUUID()],
          ),
      ),
    ).rejects.toThrow();
  });

  test("enforces strict A/B tenant isolation", async () => {
    // Org A cannot see Org B's customer
    const crossRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "CustomerSearch",
      },
      async (client) =>
        (
          await client.query("SELECT id FROM app.customers WHERE id = $1", [
            customerB,
          ])
        ).rows,
    );
    expect(crossRows).toHaveLength(0);

    // Org A cannot update Org B's customer
    const updateResult = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "UpdateCustomer",
      },
      async (client) =>
        (
          await client.query(
            "UPDATE app.customers SET display_name = 'Hacked', version = version + 1 WHERE id = $1 RETURNING id",
            [customerB],
          )
        ).rows,
    );
    expect(updateResult).toHaveLength(0);
  });

  test("fails closed when context is missing, invalid, or membership is suspended", async () => {
    // Missing / invalid context: SELECT returns 0 rows, INSERT throws error
    const noContext = await userPool.query("SELECT id FROM app.customers");
    expect(noContext.rows).toHaveLength(0);

    await expect(
      userPool.query(
        `INSERT INTO app.customers (
          id, organization_id, provenance_source, correlation_id, client_operation_id,
          display_name, kind, status
        ) VALUES ('${randomUUID()}', '${orgA}', 'USER_ENTRY', '${randomUUID()}', '${randomUUID()}', 'Hacker', 'PERSON', 'ACTIVE')`,
      ),
    ).rejects.toThrow();

    // Suspended membership
    const suspendedRows = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: suspendedOwnerA,
        commandName: "CustomerSearch",
      },
      async (client) =>
        (await client.query("SELECT id FROM app.customers")).rows,
    );
    expect(suspendedRows).toHaveLength(0);
  });

  test("denies PUBLIC role access to CRM tables", async () => {
    await expect(
      publicPool.query("SELECT id FROM app.customers"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      publicPool.query("SELECT id FROM app.contacts"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      publicPool.query("SELECT id FROM app.service_locations"),
    ).rejects.toMatchObject({ code: "42501" });
  });

  test("pool reuse does not leak tenant authority", async () => {
    // First query as Org A
    const rowsA = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgA,
        userId: ownerA,
        commandName: "CustomerSearch",
      },
      async (client) =>
        (
          await client.query("SELECT id FROM app.customers WHERE id = $1", [
            customerA,
          ])
        ).rows,
    );
    expect(rowsA).toHaveLength(1);

    // Same pool query as Org B
    const rowsB = await withTransactionContext(
      userPool,
      {
        mode: "USER",
        organizationId: orgB,
        userId: ownerB,
        commandName: "CustomerSearch",
      },
      async (client) =>
        (
          await client.query("SELECT id FROM app.customers WHERE id = $1", [
            customerA,
          ])
        ).rows,
    );
    expect(rowsB).toHaveLength(0);
  });
});
