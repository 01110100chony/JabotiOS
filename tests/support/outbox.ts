import { testDatabaseUrl } from "./postgres";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createOrganization } from "../../src/server/access/organization-commands";
import { enqueueEffect } from "../../src/server/platform/outbox";
import { withTransactionContext } from "../../src/server/db/transaction-context";
import { runTestSql } from "./postgres";
export function runtimePool(mode: "user" | "system" | "public", max = 3) {
  return new Pool({
    connectionString: testDatabaseUrl(`app_${mode}_runtime`),
    max,
  });
}
export async function outboxFixture(pool: Pool) {
  const userId = randomUUID();
  runTestSql(
    `INSERT INTO auth.users(id,email) VALUES('${userId}','${userId}@outbox.example.test')`,
  );
  const org = await createOrganization(pool, {
    verifiedUserId: userId,
    name: "Outbox Test",
    slug: `outbox-${userId}`,
    timezone: "America/Sao_Paulo",
    fieldEnabled: true,
    textileEnabled: false,
    ownerDisplayName: "Owner",
    clientOperationId: randomUUID(),
    correlationId: randomUUID(),
  });
  return { organizationId: org.organizationId, userId };
}
export async function seedEffect(
  pool: Pool,
  fixture: { organizationId: string; userId: string },
  key = randomUUID(),
) {
  return withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: fixture.organizationId,
      userId: fixture.userId,
      commandName: "EnqueueEffect",
    },
    async (client) => {
      await client.query("SELECT app_private.lock_organization()");
      return enqueueEffect(client, {
        organizationId: fixture.organizationId,
        messageType: "INVITATION_EMAIL",
        payloadVersion: 1,
        payload: { test: "encrypted placeholder" },
        idempotencyKey: key,
        correlationId: randomUUID(),
        clientOperationId: randomUUID(),
      });
    },
  );
}
// Administrator fixture changes time only; assertions always use actual runtime roles.
export function makeDue(id: string, expire = false) {
  runTestSql(`ALTER TABLE app.outbox_messages DISABLE TRIGGER outbox_guard;
 UPDATE app.outbox_messages SET ${expire ? "lease_until=now()-interval '1 second'" : "available_at=now()-interval '1 second'"} WHERE id='${id}';
 ALTER TABLE app.outbox_messages ENABLE TRIGGER outbox_guard;`);
}
