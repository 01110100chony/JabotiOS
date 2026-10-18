import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { createOrganization } from "../../src/server/access/organization-commands";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { createProductionOrder } from "../../src/server/execution/textile-commands";
import { fieldIdentity } from "./field";
import { runTestSql } from "./postgres";
export {
  fieldIdentity as textileIdentity,
  fieldMember as textileMember,
} from "./field";
export async function textileFixture(pool: Pool) {
  const userId = randomUUID();
  runTestSql(
    `INSERT INTO auth.users(id,email) VALUES('${userId}','${userId}@textile.example.test')`,
  );
  const r = await createOrganization(pool, {
    verifiedUserId: userId,
    name: "Textile",
    slug: `textile-${userId}`,
    timezone: "America/Sao_Paulo",
    fieldEnabled: true,
    textileEnabled: true,
    ownerDisplayName: "Owner",
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  });
  const f = { organizationId: r.organizationId, userId };
  const customer = await createCustomer(pool, {
    ...fieldIdentity(f),
    displayName: "Cliente Têxtil",
    kind: "PERSON",
  });
  const membershipId = runTestSql(
    `SELECT id FROM app.memberships WHERE organization_id='${f.organizationId}' AND user_id='${userId}'`,
  );
  return { ...f, customerId: customer.entityId, membershipId };
}
export function textileDraft(f: Awaited<ReturnType<typeof textileFixture>>) {
  return {
    ...fieldIdentity(f),
    customerId: f.customerId,
    title: "Uniformes",
    dueDate: "2026-11-01",
    templateVersion: "v1",
    items: [
      {
        position: 1,
        description: "Camisas",
        unit: "UN",
        quantityScale: 0,
        plannedQuantity: "10",
      },
    ],
    operations: [
      {
        sequenceNo: 1,
        name: "Corte",
        required: true,
        responsibleMembershipId: f.membershipId,
      },
      {
        sequenceNo: 2,
        name: "Costura",
        required: true,
        responsibleMembershipId: f.membershipId,
      },
    ],
  };
}
export async function textileOrder(
  pool: Pool,
  f: Awaited<ReturnType<typeof textileFixture>>,
) {
  return createProductionOrder(pool, textileDraft(f));
}
