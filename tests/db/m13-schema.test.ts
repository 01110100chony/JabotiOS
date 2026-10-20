import { afterAll, expect, test } from "vitest";
import { runtimePool } from "../support/outbox";
import {
  recurrenceFixture,
  recurrenceIdentity as identity,
} from "../support/recurrence";
import { runTestSql } from "../support/postgres";
import { createCustomer } from "../../src/server/customers-sales/crm-commands";
import { convertOccurrence } from "../../src/server/customers-sales/recurrence-commands";
import { qualifyRequest } from "../../src/server/customers-sales/intake-commands";
const pool = runtimePool("user");
afterAll(() => pool.end());
test("M13 50-table catalog, recurrence references, immutable facts and invoker views are present", () => {
  expect(
    runTestSql("SELECT count(*) FROM pg_tables WHERE schemaname='app'"),
  ).toBe("50");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app'::regnamespace AND relkind='r' AND relrowsecurity AND relforcerowsecurity AND relowner='app_migrator'::regrole",
    ),
  ).toBe("50");
  expect(
    runTestSql(
      "SELECT count(*) FROM information_schema.columns WHERE table_schema='app' AND table_name IN ('service_requests','quote_series','jobs','production_orders','receivables') AND column_name='recurrence_occurrence_id' AND data_type='uuid' AND is_nullable='YES'",
    ),
  ).toBe("5");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app_read'::regnamespace AND relname IN ('recurrence_lineage','quote_opportunities') AND reloptions@>ARRAY['security_invoker=true']",
    ),
  ).toBe("2");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='app'::regnamespace AND t.tgenabled='D'",
    ),
  ).toBe("0");
  for (const role of [
    "app_user_runtime",
    "app_public_runtime",
    "app_system_runtime",
  ])
    expect(
      runTestSql(
        `SELECT has_table_privilege('${role}','app.recurrence_rules','DELETE') OR has_table_privilege('${role}','app.recurrence_occurrences','DELETE')`,
      ),
    ).toBe("f");
});
test("M13 qualification cannot change the customer of a recurrence-derived request", async () => {
  const f = await recurrenceFixture(pool),
    other = await createCustomer(pool, {
      ...identity(f),
      displayName: "Outro cliente",
      kind: "PERSON",
    });
  const result = await convertOccurrence(pool, {
    ...identity(f),
    occurrenceId: f.occurrenceId,
    expectedVersion: "1",
    target: { kind: "REQUEST" },
  });
  const requestId = result.resultIds[1];
  if (!requestId) throw Error("MISSING_REQUEST");
  await expect(
    qualifyRequest(pool, {
      ...identity(f),
      requestId,
      expectedVersion: "1",
      customerId: other.entityId,
    }),
  ).rejects.toMatchObject({ code: "23514" });
  expect(
    runTestSql(
      `SELECT customer_id FROM app.service_requests WHERE id='${requestId}'`,
    ),
  ).toBe(f.customerId);
});
