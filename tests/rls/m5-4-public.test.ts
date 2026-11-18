import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, test, expect } from "vitest";
import { runtimePool } from "../support/outbox";
import { publicFixture } from "../support/public-quotes";
import { runTestSql } from "../support/postgres";
import {
  withTransactionContext,
  setTransactionContext,
} from "../../src/server/db/transaction-context";
import {
  acceptQuotePublic,
  resolvePresentedQuoteCapability,
  publicQuoteDownload,
} from "../../src/server/customers-sales/public-quote";
import {
  revokeCapability,
  hashQuoteCapabilityToken,
} from "../../src/server/customers-sales/quote-commands";
const user = runtimePool("user", 4),
  system = runtimePool("system", 4),
  pub = runtimePool("public", 1);
let a: Awaited<ReturnType<typeof publicFixture>>,
  b: Awaited<ReturnType<typeof publicFixture>>,
  cap: Awaited<ReturnType<typeof a.capability>>,
  view: Awaited<ReturnType<typeof a.capability>>;
beforeAll(async () => {
  a = await publicFixture(user, system);
  b = await publicFixture(user, system);
  cap = await a.capability();
  view = await a.capability("VIEW_QUOTE");
}, 60000);
afterAll(async () => {
  await Promise.all([user.end(), system.end(), pub.end()]);
});
function context(organizationId = a.organizationId, capabilityId = cap.id) {
  return {
    mode: "PUBLIC_CAPABILITY" as const,
    organizationId,
    capabilityId,
    commandName: "AcceptQuote" as const,
  };
}
test("real public runtime has one sealed quote/PDF, no series/CRM/finance/audit/retention or raw hashes", async () => {
  await withTransactionContext(pub, context(), async (c) => {
    expect((await c.query("SELECT current_user AS name")).rows[0]?.name).toBe(
      "app_public_runtime",
    );
    expect(
      (await c.query("SELECT id FROM app.quotes")).rows.map((x) => x.id),
    ).toEqual([a.quoteId]);
    expect(
      (await c.query("SELECT id FROM app.quotes WHERE id=$1", [b.quoteId]))
        .rows,
    ).toHaveLength(0);
    expect(
      (await c.query("SELECT id FROM app.stored_objects")).rows,
    ).toHaveLength(1);
    expect(
      (await c.query("SELECT purpose FROM app.quote_attachments")).rows,
    ).toEqual([{ purpose: "PDF" }]);
  });
  for (const query of [
    "SELECT id FROM app.quote_series",
    "SELECT id FROM app.customers",
    "SELECT id FROM app.organizations",
    "SELECT id FROM app.audit_events",
    "SELECT id FROM app.retention_policies",
    "SELECT token_hash FROM app.public_capabilities",
    "SELECT acceptor_name FROM app.quote_acceptances",
    "SELECT * FROM app.stored_objects",
  ])
    await expect(
      withTransactionContext(pub, context(), (c) => c.query(query)),
    ).rejects.toThrow(/permission denied/u);
});
test("missing, empty, malformed and mixed context fail closed; altered tenant/capability never exposes A or B", async () => {
  expect((await pub.query("SELECT id FROM app.quotes")).rows).toHaveLength(0);
  for (const values of [
    ["", "", "", "", "", "", "", "", ""],
    [
      "PUBLIC_CAPABILITY",
      "invalid",
      "",
      "invalid",
      "",
      "",
      "",
      "",
      "AcceptQuote",
    ],
    [
      "PUBLIC_CAPABILITY",
      a.organizationId,
      randomUUID(),
      cap.id,
      "",
      "",
      "",
      "",
      "AcceptQuote",
    ],
    [
      "PUBLIC_CAPABILITY",
      a.organizationId,
      "",
      cap.id,
      "PDF",
      randomUUID(),
      randomUUID(),
      "1",
      "AcceptQuote",
    ],
    ["USER", a.organizationId, randomUUID(), "", "", "", "", "", "AcceptQuote"],
  ]) {
    const c = await pub.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.mode',$1,true),set_config('app.organization_id',$2,true),set_config('app.user_id',$3,true),set_config('app.capability_id',$4,true),set_config('app.system_operation',$5,true),set_config('app.claim_id',$6,true),set_config('app.claim_token',$7,true),set_config('app.claim_generation',$8,true),set_config('app.command_name',$9,true)",
        values,
      );
      expect(
        (await c.query("SELECT app_private.context_is_valid() AS valid"))
          .rows[0]?.valid,
      ).toBe(false);
      expect((await c.query("SELECT id FROM app.quotes")).rows).toHaveLength(0);
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  }
  await withTransactionContext(
    pub,
    context(b.organizationId, cap.id),
    async (c) =>
      expect((await c.query("SELECT id FROM app.quotes")).rows).toHaveLength(0),
  );
  await withTransactionContext(
    pub,
    context(a.organizationId, randomUUID()),
    async (c) =>
      expect((await c.query("SELECT id FROM app.quotes")).rows).toHaveLength(0),
  );
});
test("VIEW cannot accept/lock/consume; hash bootstrap is narrow and not executable by USER", async () => {
  await expect(
    acceptQuotePublic(pub, {
      token: view.token,
      clientOperationId: randomUUID(),
      correlationId: randomUUID(),
      acceptorName: "Cliente",
    }),
  ).rejects.toThrow("CAPABILITY_UNAVAILABLE");
  await expect(
    withTransactionContext(pub, context(a.organizationId, view.id), (c) =>
      c.query(
        "SELECT * FROM app_private.lock_quote_series_for_public_acceptance()",
      ),
    ),
  ).rejects.toThrow("CAPABILITY_UNAVAILABLE");
  await withTransactionContext(
    pub,
    context(a.organizationId, view.id),
    async (c) =>
      expect(
        (
          await c.query(
            "UPDATE app.public_capabilities SET consumed_at=now(),version=version+1 WHERE id=$1",
            [view.id],
          )
        ).rowCount,
      ).toBe(0),
  );
  await expect(
    withTransactionContext(pub, context(), (c) =>
      c.query(
        "UPDATE app.public_capabilities SET consumed_at=now(),version=version+1 WHERE id=$1",
        [cap.id],
      ),
    ),
  ).rejects.toThrow("INVALID_CAPABILITY_TRANSITION");
  await expect(
    withTransactionContext(pub, context(), (c) =>
      c.query(
        "UPDATE app.quotes SET status='ACCEPTED',version=version+1 WHERE id=$1",
        [a.quoteId],
      ),
    ),
  ).rejects.toThrow("ACCEPTANCE_REQUIRED");
  await expect(
    user.query("SELECT * FROM app_private.resolve_quote_capability($1)", [
      hashQuoteCapabilityToken(cap.token),
    ]),
  ).rejects.toThrow(/permission denied/u);
  expect(
    (
      await pub.query(
        "SELECT * FROM app_private.resolve_quote_capability($1)",
        [Buffer.alloc(32, 0)],
      )
    ).rows,
  ).toHaveLength(0);
  await expect(resolvePresentedQuoteCapability(pub, "wrong")).rejects.toThrow(
    "CAPABILITY_UNAVAILABLE",
  );
});
test("revoked/expired tokens and suspended organization deny presentation, acceptance and byte signing", async () => {
  const revoked = await a.capability(),
    expired = await a.capability();
  await revokeCapability(user, {
    ...a.identity(),
    capabilityId: revoked.id,
    expectedVersion: "1",
    reason: "Teste de revogação",
  });
  runTestSql(
    `ALTER TABLE app.public_capabilities DISABLE TRIGGER capability_guard;UPDATE app.public_capabilities SET expires_at=now()-interval '1 second' WHERE id='${expired.id}';ALTER TABLE app.public_capabilities ENABLE TRIGGER capability_guard;`,
  );
  for (const token of [revoked.token, expired.token]) {
    await expect(resolvePresentedQuoteCapability(pub, token)).rejects.toThrow(
      "CAPABILITY_UNAVAILABLE",
    );
    await expect(
      acceptQuotePublic(pub, {
        token,
        clientOperationId: randomUUID(),
        correlationId: randomUUID(),
        acceptorName: "Cliente",
      }),
    ).rejects.toThrow("CAPABILITY_UNAVAILABLE");
    await expect(
      publicQuoteDownload(pub, token, {
        async signDownload() {
          throw Error("must not call provider");
        },
      }),
    ).rejects.toThrow("CAPABILITY_UNAVAILABLE");
  }
  const blockedCap = await b.capability();
  runTestSql(
    `ALTER TABLE app.organizations DISABLE TRIGGER organizations_guard_update;UPDATE app.organizations SET access_state='SUSPENDED' WHERE id='${b.organizationId}';ALTER TABLE app.organizations ENABLE TRIGGER organizations_guard_update;`,
  );
  await expect(
    resolvePresentedQuoteCapability(pub, blockedCap.token),
  ).rejects.toThrow("CAPABILITY_UNAVAILABLE");
  const bCap = await b.capability().catch(() => null);
  expect(bCap).toBeNull();
});
test("transaction pool reuse, rollback and savepoint do not leak public authority", async () => {
  await expect(
    withTransactionContext(pub, context(), async (c) => {
      expect((await c.query("SELECT id FROM app.quotes")).rows).toHaveLength(1);
      throw Error("ROLLBACK_PUBLIC");
    }),
  ).rejects.toThrow("ROLLBACK_PUBLIC");
  expect((await pub.query("SELECT id FROM app.quotes")).rows).toHaveLength(0);
  await withTransactionContext(pub, context(), async (c) => {
    await c.query("SAVEPOINT scoped");
    await setTransactionContext(c, context(b.organizationId, cap.id));
    expect((await c.query("SELECT id FROM app.quotes")).rows).toHaveLength(0);
    await c.query("ROLLBACK TO SAVEPOINT scoped");
    expect(
      (await c.query("SELECT id FROM app.quotes")).rows.map((r) => r.id),
    ).toEqual([a.quoteId]);
  });
  expect((await pub.query("SELECT id FROM app.quotes")).rows).toHaveLength(0);
});
test("errata helper returns only derived IDs and auxiliary role cannot perform real series UPDATE", async () => {
  runTestSql(
    `CREATE FUNCTION app_private.test_public_locker_update()RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$ BEGIN UPDATE app.quote_series SET id=id WHERE organization_id=app_private.context_org();END $f$;REVOKE ALL ON FUNCTION app_private.test_public_locker_update() FROM PUBLIC;ALTER FUNCTION app_private.test_public_locker_update() OWNER TO app_row_locker;GRANT EXECUTE ON FUNCTION app_private.test_public_locker_update() TO app_public_runtime;`,
  );
  try {
    await withTransactionContext(pub, context(), async (c) => {
      expect(
        (
          await c.query(
            "SELECT * FROM app_private.lock_quote_series_for_public_acceptance()",
          )
        ).rows,
      ).toEqual([
        {
          organization_id: a.organizationId,
          capability_id: cap.id,
          quote_id: a.quoteId,
          series_id: a.seriesId,
        },
      ]);
    });
    await expect(
      withTransactionContext(pub, context(), (c) =>
        c.query("SELECT app_private.test_public_locker_update()"),
      ),
    ).rejects.toThrow(/STALE_VERSION|row-level security/u);
  } finally {
    runTestSql("DROP FUNCTION app_private.test_public_locker_update()");
  }
  expect(
    runTestSql(`SELECT version FROM app.quote_series WHERE id='${a.seriesId}'`),
  ).toBe("2");
});
test("only the accepting capability reads its own evidence; VIEW and another live token see no acceptance", async () => {
  const another = await a.capability(),
    operation = randomUUID();
  const result = await acceptQuotePublic(pub, {
    token: cap.token,
    clientOperationId: operation,
    correlationId: randomUUID(),
    acceptorName: "Titular do aceite",
  });
  await withTransactionContext(pub, context(), async (c) =>
    expect(
      (await c.query("SELECT id FROM app.quote_acceptances")).rows,
    ).toEqual([{ id: result.acceptanceId }]),
  );
  await expect(
    withTransactionContext(pub, context(), (c) =>
      c.query(
        "SELECT app_private.append_audit($1,'quote_acceptance',$2,'quote.accept_public',NULL,'{}'::jsonb,NULL,app_private.public_audit_policy(),$3,$4)",
        [randomUUID(), result.acceptanceId, randomUUID(), operation],
      ),
    ),
  ).rejects.toThrow(/row-level security/u);
  for (const id of [view.id, another.id])
    await withTransactionContext(
      pub,
      context(a.organizationId, id),
      async (c) => {
        expect(
          (await c.query("SELECT id FROM app.quote_acceptances")).rows,
        ).toHaveLength(0);
        expect(
          (
            await c.query(
              "SELECT result_ids FROM app.command_receipts WHERE client_operation_id=$1",
              [operation],
            )
          ).rows,
        ).toHaveLength(0);
      },
    );
});
