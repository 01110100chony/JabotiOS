import { testDatabaseUrl } from "../support/postgres";
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Pool } from "pg";

import {
  createCustomer,
  updateCustomer,
  archiveCustomer,
  addContact,
  updateContact,
  archiveContact,
  addServiceLocation,
  updateServiceLocation,
  archiveServiceLocation,
} from "../../src/server/customers-sales/crm-commands";
import {
  customerSearch,
  customerHistory,
  customerContacts,
  customerLocations,
} from "../../src/server/customers-sales/crm-queries";
import { createOrganization } from "../../src/server/access/organization-commands";
import { runTestSql } from "../support/postgres";

const userPool = new Pool({
  connectionString: testDatabaseUrl("app_user_runtime"),
  max: 8,
});

const ownerId = randomUUID();
const managerId = randomUUID();
const runKey = randomUUID().replaceAll("-", "");
const emails = {
  owner: `crm-owner-${runKey}@example.test`,
  manager: `crm-manager-${runKey}@example.test`,
} as const;

let organizationId: string;

beforeAll(async () => {
  runTestSql(`
    INSERT INTO auth.users (id, email) VALUES
      ('${ownerId}', '${emails.owner}'),
      ('${managerId}', '${emails.manager}');
  `);

  const created = await createOrganization(userPool, {
    verifiedUserId: ownerId,
    name: `CRM Test Org ${runKey}`,
    slug: `crm-test-org-${runKey}`,
    timezone: "America/Sao_Paulo",
    fieldEnabled: true,
    textileEnabled: false,
    ownerDisplayName: "CRM Test Owner",
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  });
  organizationId = created.organizationId;

  // Add a manager membership
  runTestSql(`
    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      user_id, role, status, display_name, activated_at
    ) VALUES (
      '${randomUUID()}', '${organizationId}', 'SYSTEM', '${randomUUID()}', '${randomUUID()}',
      '${managerId}', 'MANAGER', 'ACTIVE', 'CRM Test Manager', now()
    );
  `);
});

afterAll(async () => {
  await userPool.end();
});

describe("M3.1 CRM Commands and Concurrency", () => {
  test("serializes the same client operation across two database connections", async () => {
    const clientOperationId = randomUUID();
    const correlationId = randomUUID();
    const applicationSuffix = runKey.slice(0, 12);
    const firstPool = new Pool({
      connectionString: testDatabaseUrl(
        "app_user_runtime",
        "jabotios_test",
        `m3-idem-a-${applicationSuffix}`,
      ),
      max: 1,
    });
    const secondPool = new Pool({
      connectionString: testDatabaseUrl(
        "app_user_runtime",
        "jabotios_test",
        `m3-idem-b-${applicationSuffix}`,
      ),
      max: 1,
    });
    let firstBackendPid: number | undefined;
    let secondBackendPid: number | undefined;
    firstPool.on("connect", (client) => {
      void client
        .query<{ pid: number }>("SELECT pg_backend_pid() AS pid")
        .then((result) => {
          firstBackendPid = result.rows[0]?.pid;
        });
    });
    secondPool.on("connect", (client) => {
      void client
        .query<{ pid: number }>("SELECT pg_backend_pid() AS pid")
        .then((result) => {
          secondBackendPid = result.rows[0]?.pid;
        });
    });
    const blocker = await userPool.connect();
    let blockerReleased = false;
    let calls:
      | readonly [
          ReturnType<typeof createCustomer>,
          ReturnType<typeof createCustomer>,
        ]
      | undefined;

    const input = {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId,
      correlationId,
      displayName: `Concurrent customer ${applicationSuffix}`,
      kind: "BUSINESS" as const,
    };

    try {
      await blocker.query("BEGIN");
      await blocker.query(
        `SELECT
           set_config('app.mode', 'USER', true),
           set_config('app.organization_id', $1, true),
           set_config('app.user_id', $2, true),
           set_config('app.capability_id', '', true),
           set_config('app.system_operation', '', true),
           set_config('app.claim_id', '', true),
           set_config('app.claim_token', '', true),
           set_config('app.claim_generation', '', true),
           set_config('app.command_name', 'CreateCustomer', true)`,
        [organizationId, ownerId],
      );
      await blocker.query("SELECT app_private.lock_organization()");

      calls = [
        createCustomer(firstPool, input),
        createCustomer(secondPool, input),
      ] as const;

      let waitingConnections = 0;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (firstBackendPid && secondBackendPid) {
          const waiting = await blocker.query<{ count: string }>(
            `SELECT count(DISTINCT pid)::text AS count
             FROM pg_locks
             WHERE pid = ANY($1::integer[])
               AND granted = false`,
            [[firstBackendPid, secondBackendPid]],
          );
          waitingConnections = Number(waiting.rows[0]?.count ?? "0");
        }
        if (waitingConnections === 2) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waitingConnections).toBe(2);

      await blocker.query("ROLLBACK");
      blocker.release();
      blockerReleased = true;

      const [first, second] = await Promise.all(calls);
      expect(first.entityId).toBe(second.entityId);
      expect([first.replayed, second.replayed].sort()).toEqual([false, true]);

      const counts = runTestSql(`
        SELECT
          (SELECT count(*) FROM app.customers
           WHERE organization_id = '${organizationId}'
             AND client_operation_id = '${clientOperationId}') || '|' ||
          (SELECT count(*) FROM app.command_receipts
           WHERE organization_id = '${organizationId}'
             AND command_name = 'CreateCustomer'
             AND client_operation_id = '${clientOperationId}') || '|' ||
          (SELECT count(*) FROM app.audit_events
           WHERE organization_id = '${organizationId}'
             AND command_name = 'CreateCustomer'
             AND client_operation_id = '${clientOperationId}');
      `);
      expect(counts).toBe("1|1|1");
    } finally {
      if (!blockerReleased) {
        await blocker.query("ROLLBACK");
        blocker.release();
      }
      if (calls) await Promise.allSettled(calls);
      await Promise.all([firstPool.end(), secondPool.end()]);
    }
  });

  test("creates, updates, and archives a customer with idempotency and audit trail", async () => {
    const opId = randomUUID();
    const corrId = randomUUID();

    // CreateCustomer
    const createResult = await createCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: opId,
      correlationId: corrId,
      displayName: "Acme Confecções",
      kind: "BUSINESS",
      email: "contato@acme.test",
      phone: "43999990000",
      documentNumber: "12345678000199",
    });

    expect(createResult.replayed).toBe(false);
    const customerId = createResult.entityId;

    // Idempotent retry returns replayed: true with same ID
    const replayResult = await createCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: opId,
      correlationId: corrId,
      displayName: "Acme Confecções",
      kind: "BUSINESS",
      email: "contato@acme.test",
      phone: "43999990000",
      documentNumber: "12345678000199",
    });
    expect(replayResult.replayed).toBe(true);
    expect(replayResult.entityId).toBe(customerId);

    // Mismatched arguments with same clientOperationId throws
    await expect(
      createCustomer(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: opId,
        correlationId: corrId,
        displayName: "Different Name",
        kind: "BUSINESS",
      }),
    ).rejects.toThrow("COMMAND_ARGUMENT_MISMATCH");

    // Verify detail in query
    const history = await customerHistory(
      userPool,
      { organizationId, verifiedUserId: ownerId },
      customerId,
    );
    expect(history).toBeDefined();
    expect(history?.display_name).toBe("Acme Confecções");
    expect(history?.version).toBe("1");
    expect(history?.status).toBe("ACTIVE");

    // UpdateCustomer by MANAGER
    const updateOpId = randomUUID();
    const updateResult = await updateCustomer(userPool, {
      organizationId,
      verifiedUserId: managerId,
      clientOperationId: updateOpId,
      correlationId: randomUUID(),
      customerId,
      expectedVersion: "1",
      displayName: "Acme Confecções LTDA",
      kind: "BUSINESS",
      email: "contato@acme.test",
      phone: "43999990000",
      documentNumber: "12345678000199",
    });
    expect(updateResult.replayed).toBe(false);

    // Stale version fails
    await expect(
      updateCustomer(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        customerId,
        expectedVersion: "1", // already 2
        displayName: "Acme Stale",
        kind: "BUSINESS",
      }),
    ).rejects.toThrow("STALE_CUSTOMER_VERSION");

    // ArchiveCustomer
    const archiveResult = await archiveCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      customerId,
      expectedVersion: "2",
      reason: "Client closed operations",
    });
    expect(archiveResult.replayed).toBe(false);

    // Archiving an already archived customer fails
    await expect(
      archiveCustomer(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        customerId,
        expectedVersion: "3",
        reason: "Archive again",
      }),
    ).rejects.toThrow("CUSTOMER_ALREADY_ARCHIVED");

    // Verifying audit records exist
    const auditCount = runTestSql(`
      SELECT count(*) FROM app.audit_events
      WHERE organization_id = '${organizationId}'
        AND target_kind = 'customer'
        AND target_id = '${customerId}';
    `);
    expect(parseInt(auditCount, 10)).toBeGreaterThanOrEqual(3); // create, update, archive
  });

  test("adds, updates, and archives contacts and enforces customer active state", async () => {
    // Create an active customer
    const { entityId: customerId } = await createCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      displayName: "Textil Silva",
      kind: "PERSON",
      phone: "43988887777",
    });

    const contactOpId = randomUUID();
    const addResult = await addContact(userPool, {
      organizationId,
      verifiedUserId: managerId,
      clientOperationId: contactOpId,
      correlationId: randomUUID(),
      customerId,
      name: "João Silva",
      email: "joao@silva.test",
      operationalVisible: true,
    });
    expect(addResult.replayed).toBe(false);
    const contactId = addResult.entityId;

    // Contact idempotent retry
    const contactReplay = await addContact(userPool, {
      organizationId,
      verifiedUserId: managerId,
      clientOperationId: contactOpId,
      correlationId: randomUUID(),
      customerId,
      name: "João Silva",
      email: "joao@silva.test",
      operationalVisible: true,
    });
    expect(contactReplay.replayed).toBe(true);
    expect(contactReplay.entityId).toBe(contactId);

    // UpdateContact
    const updateResult = await updateContact(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      contactId,
      expectedVersion: "1",
      name: "João Silva Junior",
      email: "joao.jr@silva.test",
      phone: "43999991111",
      operationalVisible: true,
    });
    expect(updateResult.replayed).toBe(false);

    // Query contacts
    const contacts = await customerContacts(
      userPool,
      { organizationId, verifiedUserId: ownerId },
      customerId,
    );
    expect(contacts).toHaveLength(1);
    expect(contacts[0]?.name).toBe("João Silva Junior");
    expect(contacts[0]?.version).toBe("2");

    // Archive contact
    const archiveResult = await archiveContact(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      contactId,
      expectedVersion: "2",
      reason: "No longer with company",
    });
    expect(archiveResult.replayed).toBe(false);

    // Archive customer
    await archiveCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      customerId,
      expectedVersion: "1",
      reason: "Customer archived",
    });

    // Adding contact to archived customer must fail
    await expect(
      addContact(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        customerId,
        name: "Maria Silva",
        email: "maria@silva.test",
      }),
    ).rejects.toThrow("CUSTOMER_NOT_ACTIVE");
  });

  test("adds, updates, and archives service locations with validation and queries", async () => {
    const { entityId: customerId } = await createCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      displayName: "Lavanderia Industrial",
      kind: "BUSINESS",
    });

    const locationOpId = randomUUID();
    const addResult = await addServiceLocation(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: locationOpId,
      correlationId: randomUUID(),
      customerId,
      label: "Fábrica Central",
      addressLine: "Av. Brasil, 500",
      city: "Apucarana",
      region: "PR",
      postalCode: "86800-000",
      instructions: "Entrada lateral para carga",
    });
    expect(addResult.replayed).toBe(false);
    const locationId = addResult.entityId;

    // Replay
    const replayResult = await addServiceLocation(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: locationOpId,
      correlationId: randomUUID(),
      customerId,
      label: "Fábrica Central",
      addressLine: "Av. Brasil, 500",
      city: "Apucarana",
      region: "PR",
      postalCode: "86800-000",
      instructions: "Entrada lateral para carga",
    });
    expect(replayResult.replayed).toBe(true);

    // Query locations
    const locations = await customerLocations(
      userPool,
      { organizationId, verifiedUserId: ownerId },
      customerId,
    );
    expect(locations).toHaveLength(1);
    expect(locations[0]?.label).toBe("Fábrica Central");

    // Update location
    const updateResult = await updateServiceLocation(userPool, {
      organizationId,
      verifiedUserId: managerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      serviceLocationId: locationId,
      expectedVersion: "1",
      label: "Fábrica Central - Bloco A",
      addressLine: "Av. Brasil, 500",
      city: "Apucarana",
      region: "PR",
      postalCode: "86800-000",
    });
    expect(updateResult.replayed).toBe(false);

    // Archive location
    const archiveResult = await archiveServiceLocation(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      serviceLocationId: locationId,
      expectedVersion: "2",
      reason: "Unit closed",
    });
    expect(archiveResult.replayed).toBe(false);
  });

  test("customerSearch performs prefix search, status filtering, and pagination", async () => {
    const searchPrefix = `PrefSearch${runKey.slice(0, 6)}`;
    await createCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      displayName: `${searchPrefix} Alpha`,
      kind: "PERSON",
    });
    await createCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      displayName: `${searchPrefix} Beta`,
      kind: "BUSINESS",
    });
    await createCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      displayName: `Other Client ${runKey}`,
      kind: "PERSON",
    });
    const archived = await createCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      displayName: `${searchPrefix} Archived`,
      kind: "BUSINESS",
    });
    await archiveCustomer(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      customerId: archived.entityId,
      expectedVersion: "1",
      reason: "Archived selector fixture",
    });

    const searchResult = await customerSearch(
      userPool,
      { organizationId, verifiedUserId: ownerId },
      { prefix: searchPrefix.toLowerCase() },
    );
    expect(searchResult.total).toBe(3);
    expect(searchResult.items).toHaveLength(3);
    expect(searchResult.items[0]?.display_name).toContain(searchPrefix);

    const activeSearchResult = await customerSearch(
      userPool,
      { organizationId, verifiedUserId: ownerId },
      { prefix: searchPrefix.toLowerCase(), status: "ACTIVE" },
    );
    expect(activeSearchResult.total).toBe(2);
    expect(activeSearchResult.items).toHaveLength(2);
    expect(
      activeSearchResult.items.every((item) => item.status === "ACTIVE"),
    ).toBe(true);
  });
});
