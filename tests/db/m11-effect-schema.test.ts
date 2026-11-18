import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import {
  correctionPool,
  financeFixture,
  financeIdentity as identity,
  obligation,
  pay,
  proof,
} from "../support/corrections";
import {
  recordEffectiveReversal,
  restorePayment,
} from "../../src/server/finance/payment-effects";
import { releaseAllocation } from "../../src/server/finance/corrections";
import { runTestSql } from "../support/postgres";
const pool = correctionPool();
afterAll(() => pool.end());
test("M11 final prefix has42 forced tenant tables,2 immutable facts, invoker views and no runtime update grants", () => {
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename NOT IN ('payment_attempts','payment_observations','reconciliation_cases','webhook_inbox','external_references','integration_accounts','recurrence_rules','recurrence_occurrences')",
    ),
  ).toBe("42");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app'::regnamespace AND relname IN ('payment_reversals','payment_restorations') AND relrowsecurity AND relforcerowsecurity AND relowner='app_migrator'::regrole",
    ),
  ).toBe("2");
  expect(
    runTestSql(
      "SELECT count(*) FROM information_schema.columns WHERE table_schema='app' AND table_name IN ('payment_reversals','payment_restorations') AND column_name='created_at' AND column_default='transaction_timestamp()'",
    ),
  ).toBe("2");
  expect(
    runTestSql(
      "SELECT has_table_privilege('app_user_runtime','app.payment_reversals','UPDATE') OR has_table_privilege('app_user_runtime','app.payment_restorations','DELETE') OR has_function_privilege('public','app_private.lock_financial_rows(text,uuid[])','EXECUTE')",
    ),
  ).toBe("f");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app_read'::regnamespace AND relname IN ('payment_balances','receivable_balances','canonical_payment_facts') AND reloptions@>ARRAY['security_invoker=true']",
    ),
  ).toBe("3");
});
test("actual composite FKs/cause XOR/append-only reject wrong payment,tenant,currency,origin and pending dispute kinds", async () => {
  const f = await financeFixture(pool),
    b = await financeFixture(pool),
    d = await obligation(pool, f),
    p = await pay(pool, f, "10000", [
      { receivableId: d, amountMinor: "10000" },
    ]),
    p2 = await pay(pool, f),
    a = p.allocationIds[0];
  if (!a) throw Error("FIXTURE");
  const r = await recordEffectiveReversal(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      amountMinor: "3000",
      kind: "REFUND",
      withdrawals: [{ allocationId: a, amountMinor: "3000" }],
    }),
    s = await restorePayment(pool, {
      ...identity(f),
      ...proof,
      paymentId: p.paymentId,
      reversalId: r.entityId,
      amountMinor: "1000",
    }),
    correction = await releaseAllocation(pool, {
      ...identity(f),
      ...proof,
      kind: "RELEASE_ALLOCATION",
      paymentId: p.paymentId,
      amountMinor: "1",
      withdrawals: [{ allocationId: a, amountMinor: "1" }],
    });
  const clone = (table: string, id: string, patch: Record<string, unknown>) =>
    runTestSql(
      `INSERT INTO app.${table} SELECT(jsonb_populate_record(NULL::app.${table},to_jsonb(t)||'${JSON.stringify({ id: randomUUID(), ...patch })}'::jsonb)).* FROM app.${table} t WHERE t.id='${id}'`,
    );
  for (const patch of [
    { kind: "DISPUTE_OPEN" },
    { currency: "USD" },
    { amount_minor: 0 },
    { organization_id: b.organizationId },
  ])
    expect(() => clone("payment_reversals", r.entityId, patch)).toThrow();
  for (const patch of [
    { payment_id: p2.paymentId },
    { currency: "USD" },
    { amount_minor: 0 },
    { organization_id: b.organizationId },
    { payment_reversal_id: randomUUID() },
  ])
    expect(() => clone("payment_restorations", s.entityId, patch)).toThrow();
  const withdrawal = runTestSql(
    `SELECT id FROM app.allocation_reversals WHERE payment_reversal_id='${r.entityId}'`,
  );
  for (const patch of [
    { payment_id: p2.paymentId },
    { payment_reversal_id: null },
    { correction_id: correction.entityId },
    { currency: "USD" },
    { organization_id: b.organizationId },
  ])
    expect(() => clone("allocation_reversals", withdrawal, patch)).toThrow();
  for (const table of ["payment_reversals", "payment_restorations"])
    for (const sql of [
      `UPDATE app.${table} SET amount_minor=1`,
      `DELETE FROM app.${table}`,
    ])
      expect(() =>
        runTestSql(sql + ` WHERE organization_id='${f.organizationId}'`),
      ).toThrow();
});
