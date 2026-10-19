import { testDatabaseUrl } from "../support/postgres";
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Pool } from "pg";

import {
  closeRequest,
  createServiceRequest,
  qualifyRequest,
} from "../../src/server/customers-sales/intake-commands";
import {
  openIntake,
  serviceRequestById,
} from "../../src/server/customers-sales/intake-queries";
import {
  archiveCatalogItem,
  createCatalogItem,
  updateCatalogItem,
} from "../../src/server/customers-sales/catalog-commands";
import {
  activeCatalog,
  catalogItemById,
  catalogTemplate,
} from "../../src/server/customers-sales/catalog-queries";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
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
  owner: `sales-owner-${runKey}@example.test`,
  manager: `sales-manager-${runKey}@example.test`,
} as const;

let organizationId: string;
let customerId: string;

beforeAll(async () => {
  runTestSql(`
    INSERT INTO auth.users (id, email) VALUES
      ('${ownerId}', '${emails.owner}'),
      ('${managerId}', '${emails.manager}');
  `);

  const created = await createOrganization(userPool, {
    verifiedUserId: ownerId,
    name: `Sales Test Org ${runKey}`,
    slug: `sales-test-org-${runKey}`,
    timezone: "America/Sao_Paulo",
    fieldEnabled: true,
    textileEnabled: false,
    ownerDisplayName: "Sales Test Owner",
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  });
  organizationId = created.organizationId;

  // Add manager membership
  runTestSql(`
    INSERT INTO app.memberships (
      id, organization_id, provenance_source, correlation_id, client_operation_id,
      user_id, role, status, display_name, activated_at
    ) VALUES (
      '${randomUUID()}', '${organizationId}', 'SYSTEM', '${randomUUID()}', '${randomUUID()}',
      '${managerId}', 'MANAGER', 'ACTIVE', 'Sales Test Manager', now()
    );
  `);

  // Create a customer for intake testing
  const customerResult = await createCustomer(userPool, {
    organizationId,
    verifiedUserId: ownerId,
    displayName: "Textil Paraná Ltda",
    kind: "BUSINESS",
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  });
  customerId = customerResult.entityId;
});

afterAll(async () => {
  await userPool.end();
});

describe("M3.2 Intake Lifecycle and Concurrency", () => {
  test("creates service request, qualifies it, and tests idempotency", async () => {
    const opId = randomUUID();
    const corrId = randomUUID();

    // 1. CreateServiceRequest without customer
    const createResult = await createServiceRequest(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: opId,
      correlationId: corrId,
      description: "Demanda de corte e costura para uniformes",
      source: "WHATSAPP_LINK",
    });

    expect(createResult.replayed).toBe(false);
    const requestId = createResult.entityId;

    // Idempotent retry returns replayed: true
    const replayResult = await createServiceRequest(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: opId,
      correlationId: corrId,
      description: "Demanda de corte e costura para uniformes",
      source: "WHATSAPP_LINK",
    });
    expect(replayResult.replayed).toBe(true);
    expect(replayResult.entityId).toBe(requestId);

    // Mismatched arguments throw COMMAND_ARGUMENTS_MISMATCH
    await expect(
      createServiceRequest(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: opId,
        correlationId: corrId,
        description: "Different description",
        source: "EMAIL",
      }),
    ).rejects.toThrow(/COMMAND_ARGUMENT_MISMATCH/);

    // Inspect initial open request
    const openReq = await serviceRequestById(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      requestId,
    });
    expect(openReq).not.toBeNull();
    expect(openReq?.status).toBe("OPEN");
    expect(openReq?.version).toBe("1");
    expect(openReq?.qualifiedAt).toBeNull();
    expect(openReq?.closedAt).toBeNull();

    // 2. QualifyRequest with customer association
    const qualifyOpId = randomUUID();
    const qualifyResult = await qualifyRequest(userPool, {
      organizationId,
      verifiedUserId: managerId,
      clientOperationId: qualifyOpId,
      correlationId: randomUUID(),
      requestId,
      expectedVersion: "1",
      customerId,
    });
    expect(qualifyResult.replayed).toBe(false);

    // Replay qualify request
    const qualifyReplay = await qualifyRequest(userPool, {
      organizationId,
      verifiedUserId: managerId,
      clientOperationId: qualifyOpId,
      correlationId: randomUUID(),
      requestId,
      expectedVersion: "1",
      customerId,
    });
    expect(qualifyReplay.replayed).toBe(true);

    // Stale version rejected
    await expect(
      qualifyRequest(userPool, {
        organizationId,
        verifiedUserId: managerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        requestId,
        expectedVersion: "1", // current is 2!
      }),
    ).rejects.toThrow(/STALE_VERSION/);

    // Verify qualified state
    const qualifiedReq = await serviceRequestById(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      requestId,
    });
    expect(qualifiedReq?.status).toBe("QUALIFIED");
    expect(qualifiedReq?.version).toBe("2");
    expect(qualifiedReq?.qualifiedAt).not.toBeNull();
    expect(qualifiedReq?.customerId).toBe(customerId);
    expect(qualifiedReq?.customerDisplayName).toBe("Textil Paraná Ltda");

    // Re-qualifying already qualified request fails
    await expect(
      qualifyRequest(userPool, {
        organizationId,
        verifiedUserId: managerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        requestId,
        expectedVersion: "2",
      }),
    ).rejects.toThrow(/INVALID_STATE_TRANSITION/);

    // 3. CloseRequest from QUALIFIED
    const closeOpId = randomUUID();
    const closeResult = await closeRequest(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: closeOpId,
      correlationId: randomUUID(),
      requestId,
      expectedVersion: "2",
      reason: "Demanda não convertida por falta de capacidade",
    });
    expect(closeResult.replayed).toBe(false);

    // Replay close request
    const closeReplay = await closeRequest(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: closeOpId,
      correlationId: randomUUID(),
      requestId,
      expectedVersion: "2",
      reason: "Demanda não convertida por falta de capacidade",
    });
    expect(closeReplay.replayed).toBe(true);

    const closedReq = await serviceRequestById(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      requestId,
    });
    expect(closedReq?.status).toBe("CLOSED");
    expect(closedReq?.version).toBe("3");
    expect(closedReq?.closedAt).not.toBeNull();

    // Closing already closed request fails
    await expect(
      closeRequest(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        requestId,
        expectedVersion: "3",
      }),
    ).rejects.toThrow(/INVALID_STATE_TRANSITION/);
  });

  test("creates service request and closes directly from OPEN", async () => {
    const createResult = await createServiceRequest(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      description: "Demanda cancelada antes de qualificar",
      source: "PHONE",
    });

    const requestId = createResult.entityId;

    const closeResult = await closeRequest(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      requestId,
      expectedVersion: "1",
      reason: "Cliente desistiu",
    });

    expect(closeResult.entityId).toBe(requestId);

    const closed = await serviceRequestById(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      requestId,
    });
    expect(closed?.status).toBe("CLOSED");
    expect(closed?.qualifiedAt).toBeNull();
    expect(closed?.closedAt).not.toBeNull();
  });

  test("openIntake query returns only non-closed requests", async () => {
    // Create an OPEN and a QUALIFIED request
    const req1 = await createServiceRequest(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      description: "Open query request 1",
      source: "EMAIL",
    });

    const req2 = await createServiceRequest(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      description: "Open query request 2",
      source: "MANUAL",
    });

    await qualifyRequest(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      requestId: req2.entityId,
      expectedVersion: "1",
    });

    const allOpen = await openIntake(userPool, {
      organizationId,
      verifiedUserId: ownerId,
    });
    const ids = allOpen.map((r) => r.id);
    expect(ids).toContain(req1.entityId);
    expect(ids).toContain(req2.entityId);

    const onlyOpen = await openIntake(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      status: "OPEN",
    });
    expect(onlyOpen.map((r) => r.id)).toContain(req1.entityId);
    expect(onlyOpen.map((r) => r.id)).not.toContain(req2.entityId);

    const onlyQualified = await openIntake(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      status: "QUALIFIED",
    });
    expect(onlyQualified.map((r) => r.id)).toContain(req2.entityId);
    expect(onlyQualified.map((r) => r.id)).not.toContain(req1.entityId);

    const firstPage = await openIntake(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      limit: 1,
      offset: 0,
    });
    const secondPage = await openIntake(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      limit: 1,
      offset: 1,
    });
    expect(firstPage).toHaveLength(1);
    expect(secondPage).toHaveLength(1);
    expect(firstPage[0]?.id).not.toBe(secondPage[0]?.id);
  });
});

describe("M3.2 Catalog Lifecycle and Concurrency", () => {
  test("creates, updates, and archives a catalog item with versioning and audit", async () => {
    const opId = randomUUID();
    const corrId = randomUUID();
    const code = `SRV-${randomUUID().slice(0, 8).toUpperCase()}`;

    // 1. CreateCatalogItem
    const createResult = await createCatalogItem(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: opId,
      correlationId: corrId,
      code,
      name: "Costura Reta Industrial",
      kind: "SERVICE",
      unit: "H",
      quantityScale: 2,
      defaultUnitPriceMinor: 4500n, // R$ 45.00
      templateConfig: {
        machineType: "reta",
        needleSize: "14",
      },
    });

    expect(createResult.replayed).toBe(false);
    const itemId = createResult.entityId;

    // The caller can lose the response after this committed write; retrying the
    // same operation id returns the original entity without a second effect.
    const replayResult = await createCatalogItem(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: opId,
      correlationId: corrId,
      code,
      name: "Costura Reta Industrial",
      kind: "SERVICE",
      unit: "H",
      quantityScale: 2,
      defaultUnitPriceMinor: 4500n,
      templateConfig: {
        machineType: "reta",
        needleSize: "14",
      },
    });
    expect(replayResult.replayed).toBe(true);
    expect(replayResult.entityId).toBe(itemId);

    // Argument mismatch
    await expect(
      createCatalogItem(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: opId,
        correlationId: corrId,
        code,
        name: "Different Name",
        kind: "SERVICE",
        unit: "H",
        quantityScale: 2,
      }),
    ).rejects.toThrow(/COMMAND_ARGUMENT_MISMATCH/);

    // Verify initial item state
    const item = await catalogItemById(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      itemId,
    });
    expect(item?.version).toBe("1");
    expect(item?.templateVersion).toBe(1);
    expect(item?.status).toBe("ACTIVE");
    expect(item?.defaultUnitPriceMinor).toBe("4500");
    expect(item?.templateConfig).toEqual({
      machineType: "reta",
      needleSize: "14",
    });

    // 2. UpdateCatalogItem
    const updateOpId = randomUUID();
    const updateResult = await updateCatalogItem(userPool, {
      organizationId,
      verifiedUserId: managerId,
      clientOperationId: updateOpId,
      correlationId: randomUUID(),
      itemId,
      expectedVersion: "1",
      name: "Costura Reta Industrial Reforçada",
      kind: "SERVICE",
      unit: "H",
      quantityScale: 2,
      defaultUnitPriceMinor: 5000n, // R$ 50.00
      templateConfig: {
        machineType: "reta_pesada",
        needleSize: "16",
      },
    });
    expect(updateResult.replayed).toBe(false);

    // Stale version on update rejected
    await expect(
      updateCatalogItem(userPool, {
        organizationId,
        verifiedUserId: managerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        itemId,
        expectedVersion: "1", // current is 2!
        name: "Stale update",
        kind: "SERVICE",
        unit: "H",
        quantityScale: 2,
      }),
    ).rejects.toThrow(/STALE_VERSION/);

    const updatedItem = await catalogItemById(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      itemId,
    });
    expect(updatedItem?.version).toBe("2");
    expect(updatedItem?.templateVersion).toBe(2);
    expect(updatedItem?.name).toBe("Costura Reta Industrial Reforçada");
    expect(updatedItem?.defaultUnitPriceMinor).toBe("5000");

    // Verify template query
    const tpl = await catalogTemplate(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      itemId,
    });
    expect(tpl?.templateVersion).toBe(2);
    expect(tpl?.templateConfig).toEqual({
      machineType: "reta_pesada",
      needleSize: "16",
    });

    // 3. ArchiveCatalogItem
    const archiveOpId = randomUUID();
    const archiveResult = await archiveCatalogItem(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: archiveOpId,
      correlationId: randomUUID(),
      itemId,
      expectedVersion: "2",
    });
    expect(archiveResult.replayed).toBe(false);

    // Stale version on archive rejected
    await expect(
      archiveCatalogItem(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        itemId,
        expectedVersion: "2", // current is 3!
      }),
    ).rejects.toThrow(/STALE_VERSION/);

    // Updating archived item fails
    await expect(
      updateCatalogItem(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        itemId,
        expectedVersion: "3",
        name: "Cannot edit archived",
        kind: "SERVICE",
        unit: "H",
        quantityScale: 2,
      }),
    ).rejects.toThrow(/INVALID_STATE_TRANSITION/);

    // Archiving already archived item fails
    await expect(
      archiveCatalogItem(userPool, {
        organizationId,
        verifiedUserId: ownerId,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        itemId,
        expectedVersion: "3",
      }),
    ).rejects.toThrow(/INVALID_STATE_TRANSITION/);

    // ActiveCatalog query excludes archived item
    const catalog = await activeCatalog(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      searchPrefix: "Costura",
    });
    expect(catalog.map((i) => i.id)).not.toContain(itemId);
  });

  test("preserves zero price and template config on an ordinary catalog edit", async () => {
    const created = await createCatalogItem(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      code: `ZERO-${randomUUID().slice(0, 8)}`,
      name: "Serviço sem cobrança padrão",
      kind: "SERVICE",
      unit: "UN",
      quantityScale: 0,
      defaultUnitPriceMinor: 0n,
      templateConfig: { checklist: ["confirmar medida"] },
    });

    const createdItem = await catalogItemById(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      itemId: created.entityId,
    });
    expect(createdItem?.defaultUnitPriceMinor).toBe("0");

    await updateCatalogItem(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      itemId: created.entityId,
      expectedVersion: "1",
      name: "Serviço sem cobrança padrão revisado",
      kind: "SERVICE",
      unit: "UN",
      quantityScale: 0,
      defaultUnitPriceMinor: 0n,
    });

    const updatedItem = await catalogItemById(userPool, {
      organizationId,
      verifiedUserId: ownerId,
      itemId: created.entityId,
    });
    expect(updatedItem?.defaultUnitPriceMinor).toBe("0");
    expect(updatedItem?.templateConfig).toEqual({
      checklist: ["confirmar medida"],
    });
  });
});
