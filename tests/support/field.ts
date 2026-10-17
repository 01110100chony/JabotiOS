import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { outboxFixture } from "./outbox";
import { runTestSql } from "./postgres";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import {
  createJob,
  scheduleVisit,
} from "../../src/server/execution/field-commands";
export function fieldIdentity(f: { organizationId: string; userId: string }) {
  return {
    organizationId: f.organizationId,
    verifiedUserId: f.userId,
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  };
}
export async function fieldFixture(pool: Pool) {
  const f = await outboxFixture(pool),
    customer = await createCustomer(pool, {
      ...fieldIdentity(f),
      displayName: "Cliente Field",
      kind: "PERSON",
    });
  const job = await createJob(pool, {
    ...fieldIdentity(f),
    customerId: customer.entityId,
    title: "Serviço de campo",
    addressSnapshot: "Rua Teste, 10",
    evidenceRequiredCount: 1,
  });
  const visit = await scheduleVisit(pool, {
    ...fieldIdentity(f),
    jobId: job.jobId,
    expectedVersion: "1",
    scheduledStart: "2026-10-18T10:00:00-03:00",
    scheduledEnd: "2026-10-18T11:00:00-03:00",
  });
  return {
    ...f,
    customerId: customer.entityId,
    jobId: job.jobId,
    visitId: visit.entityId,
  };
}
export function fieldMember(
  organizationId: string,
  role: "WORKER" | "MANAGER" = "WORKER",
) {
  const userId = randomUUID(),
    membershipId = randomUUID();
  runTestSql(
    `INSERT INTO auth.users(id,email) VALUES('${userId}','${userId}@field.example.test'); INSERT INTO app.memberships(id,organization_id,provenance_source,correlation_id,client_operation_id,user_id,role,status,display_name,activated_at) VALUES('${membershipId}','${organizationId}','SYSTEM',gen_random_uuid(),gen_random_uuid(),'${userId}','${role}','ACTIVE','Field ${role}',now());`,
  );
  return { userId, membershipId };
}
