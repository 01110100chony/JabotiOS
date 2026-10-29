import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { runTestSql, testDatabaseUrl } from "./postgres";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { createOrganization } from "../../src/server/access/organization-commands";

export async function copilotFixture() {
  const pool = new Pool({
    connectionString: testDatabaseUrl("app_user_runtime"),
    max: 2,
  });
  const ownerA = randomUUID(),
    ownerB = randomUUID(),
    worker = randomUUID(),
    manager = randomUUID(),
    revoked = randomUUID();
  const slugA = `copilot-${randomUUID()}`,
    slugB = `copilot-${randomUUID()}`,
    correlation = randomUUID(),
    op = randomUUID();
  runTestSql(`
    INSERT INTO auth.users(id,email) VALUES ${[ownerA, ownerB, worker, manager, revoked].map((id) => `('${id}','${id}@example.test')`).join(",")};
  `);
  async function createOrg(userId: string, slug: string) {
    return (
      await createOrganization(pool, {
        verifiedUserId: userId,
        name: "Copilot Synthetic",
        slug,
        timezone: "America/Sao_Paulo",
        fieldEnabled: true,
        textileEnabled: false,
        ownerDisplayName: "Synthetic",
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
      })
    ).organizationId;
  }
  const orgA = await createOrg(ownerA, slugA),
    orgB = await createOrg(ownerB, slugB);
  runTestSql(`
    INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at) VALUES
    ${[
      [worker, orgA, "WORKER", "ACTIVE"],
      [manager, orgA, "MANAGER", "ACTIVE"],
      [revoked, orgA, "MANAGER", "REVOKED"],
    ]
      .map(
        ([user, org, role, status]) =>
          `('${randomUUID()}','${org}','SYSTEM','${correlation}','${op}','${user}','${role}','${status}','Synthetic',now())`,
      )
      .join(",")};
  `);
  const scopeA = { organizationId: orgA, verifiedUserId: ownerA },
    scopeB = { organizationId: orgB, verifiedUserId: ownerB };
  const customerA = await createCustomer(pool, {
    ...scopeA,
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
    displayName: "Silva Sintético A",
    kind: "PERSON",
    email: "private-a@example.test",
    phone: "11999999999",
  });
  const customerB = await createCustomer(pool, {
    ...scopeB,
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
    displayName: "Silva Sintético B",
    kind: "PERSON",
  });
  return {
    pool,
    orgA,
    orgB,
    ownerA,
    ownerB,
    worker,
    manager,
    revoked,
    slugA,
    slugB,
    scopeA,
    scopeB,
    customerA: customerA.entityId,
    customerB: customerB.entityId,
  };
}
