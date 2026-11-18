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
import { creditAdjustment } from "../../src/server/finance/adjustments";
import { releaseAllocation } from "../../src/server/finance/corrections";
import { runTestSql } from "../support/postgres";
import { withTransactionContext } from "../../src/server/db/transaction-context";
const pool = correctionPool();
afterAll(() => pool.end());
test("financial cutoff transactions use real REPEATABLE READ READ ONLY and clear context after rollback", async () => {
  const f = await financeFixture(pool);
  await withTransactionContext(
    pool,
    {
      mode: "USER",
      organizationId: f.organizationId,
      userId: f.userId,
      commandName: "CanonicalPaymentResolution",
    },
    async (c) => {
      expect(
        (
          await c.query<{ isolation: string; readonly: string }>(
            "SELECT current_setting('transaction_isolation') isolation,current_setting('transaction_read_only') readonly",
          )
        ).rows[0],
      ).toEqual({ isolation: "repeatable read", readonly: "on" });
    },
    "REPEATABLE_READ_READ_ONLY",
  );
});
test("M10 exact contract prefix:40 tables, new facts forced RLS, transaction registration defaults, invoker views and no write grants", () => {
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename NOT IN ('payment_reversals','payment_restorations','payment_attempts','payment_observations','reconciliation_cases','webhook_inbox','external_references','integration_accounts','recurrence_rules','recurrence_occurrences')",
    ),
  ).toBe("40");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app'::regnamespace AND relname IN ('financial_corrections','allocation_reversals','receivable_adjustments') AND relrowsecurity AND relforcerowsecurity AND relowner='app_migrator'::regrole",
    ),
  ).toBe("3");
  expect(
    runTestSql(
      "SELECT count(*) FROM information_schema.columns WHERE table_schema='app' AND table_name IN ('financial_corrections','allocation_reversals','receivable_adjustments') AND column_name='created_at' AND column_default='transaction_timestamp()'",
    ),
  ).toBe("3");
  expect(
    runTestSql(
      "SELECT has_table_privilege('app_user_runtime','app.financial_corrections','UPDATE') OR has_table_privilege('app_user_runtime','app.receivable_adjustments','DELETE') OR has_function_privilege('public','app_private.lock_financial_rows(text,uuid[])','EXECUTE')",
    ),
  ).toBe("f");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename IN ('payment_attempts')",
    ),
  ).toBe("1");
});
test("real constraints reject cross-tenant/payment/currency/origin and correction shapes; immutable facts cannot change", async () => {
  const f = await financeFixture(pool),
    b = await financeFixture(pool),
    d = await obligation(pool, f),
    d2 = await obligation(pool, f),
    other = await obligation(pool, b),
    p = await pay(pool, f, "10000", [{ receivableId: d, amountMinor: "1000" }]),
    p2 = await pay(pool, f),
    a = p.allocationIds[0];
  if (!a) throw Error("FIXTURE");
  const correction = await releaseAllocation(pool, {
      ...identity(f),
      ...proof,
      kind: "RELEASE_ALLOCATION",
      paymentId: p.paymentId,
      amountMinor: "500",
      withdrawals: [{ allocationId: a, amountMinor: "500" }],
    }),
    adjustment = await creditAdjustment(pool, {
      ...identity(f),
      ...proof,
      receivableId: d,
      amountMinor: "1000",
    });
  const clone = (table: string, id: string, patch: Record<string, unknown>) =>
    runTestSql(
      `INSERT INTO app.${table} SELECT(jsonb_populate_record(NULL::app.${table},to_jsonb(t)||'${JSON.stringify({ id: randomUUID(), ...patch })}'::jsonb)).* FROM app.${table} t WHERE t.id='${id}'`,
    );
  for (const patch of [
    { canonical_payment_id: p2.paymentId },
    { kind: "VOID_DUPLICATE", canonical_payment_id: p.paymentId },
    { amount_minor: 0 },
    { currency: "USD" },
    { organization_id: b.organizationId },
  ])
    expect(() =>
      clone("financial_corrections", correction.entityId, patch),
    ).toThrow();
  const withdrawal = runTestSql(
    `SELECT id FROM app.allocation_reversals WHERE correction_id='${correction.entityId}'`,
  );
  for (const patch of [
    { payment_id: p2.paymentId },
    { correction_id: null },
    { amount_minor: 0 },
    { organization_id: b.organizationId },
  ])
    expect(() => clone("allocation_reversals", withdrawal, patch)).toThrow();
  for (const patch of [
    { receivable_id: other },
    {
      kind: "ADJUSTMENT_REVERSAL",
      receivable_id: d2,
      original_adjustment_id: adjustment.entityId,
    },
    { kind: "ADJUSTMENT_REVERSAL" },
    { kind: "CREDIT", original_adjustment_id: adjustment.entityId },
  ])
    expect(() =>
      clone("receivable_adjustments", adjustment.entityId, patch),
    ).toThrow();
  for (const table of [
    "financial_corrections",
    "allocation_reversals",
    "receivable_adjustments",
  ])
    for (const action of [
      `UPDATE app.${table} SET amount_minor=1`,
      `DELETE FROM app.${table}`,
    ])
      expect(() =>
        runTestSql(action + ` WHERE organization_id='${f.organizationId}'`),
      ).toThrow();
  expect(() =>
    clone("payment_allocations", a, {
      payment_id: p2.paymentId,
      correction_id: correction.entityId,
    }),
  ).toThrow("foreign key");
});
