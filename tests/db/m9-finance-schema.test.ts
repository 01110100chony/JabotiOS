import { expect, test } from "vitest";
import { runTestSql } from "../support/postgres";
import { runtimePool } from "../support/outbox";
import {
  financeFixture,
  financeIdentity as identity,
  manualObligation,
} from "../support/finance";
import { issueReceivable } from "../../src/server/finance/receivables";
import { recordManualPayment } from "../../src/server/finance/payments";
import { reservePaymentUpload } from "../../src/server/finance/payment-files";
test("M9 exact three new tenant tables, forced RLS, append-only grants and invoker views", () => {
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app'::regnamespace AND relname IN ('payments','payment_allocations','payment_attachments') AND relrowsecurity AND relforcerowsecurity AND relowner='app_migrator'::regrole",
    ),
  ).toBe("3");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app_read'::regnamespace AND relname IN ('payment_balances','receivable_balances','canonical_payment_facts') AND reloptions@>ARRAY['security_invoker=true']",
    ),
  ).toBe("3");
  expect(
    runTestSql(
      "SELECT has_table_privilege('app_user_runtime','app.payments','UPDATE') OR has_table_privilege('app_user_runtime','app.payment_allocations','UPDATE') OR has_table_privilege('app_user_runtime','app.payment_attachments','DELETE') OR has_function_privilege('public','app_private.lock_financial_rows(text,uuid[])','EXECUTE')",
    ),
  ).toBe("f");
  expect(
    runTestSql(
      "SELECT count(*) FROM information_schema.columns WHERE table_schema='app' AND ((table_name='payments' AND column_name='attempt_id') OR(table_name='payment_allocations' AND column_name='correction_id'))",
    ),
  ).toBe("0");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename IN ('payment_attempts','financial_corrections','payment_reversals','payment_restorations')",
    ),
  ).toBe("0");
});
test("actual PostgreSQL rejects financial fact edits/deletes and invalid currency/amount", async () => {
  const pool = runtimePool("user");
  try {
    const f = await financeFixture(pool),
      d = await issueReceivable(pool, manualObligation(f)),
      p = await recordManualPayment(pool, {
        ...identity(f),
        customerId: f.customerId,
        grossMinor: "10000",
        currency: "BRL",
        confirmedAt: new Date().toISOString(),
        method: "CASH",
        payerName: "Cliente",
        allocations: [{ receivableId: d.entityId, amountMinor: "1000" }],
      }),
      o = await reservePaymentUpload(pool, {
        ...identity(f),
        paymentId: p.paymentId,
        declaredMime: "image/png",
        reservedBytes: "200",
      });
    for (const table of [
      "payments",
      "payment_allocations",
      "payment_attachments",
    ])
      for (const mutation of [
        `UPDATE app.${table} SET provenance_source='IMPORT' WHERE organization_id='${f.organizationId}'`,
        `DELETE FROM app.${table} WHERE organization_id='${f.organizationId}'`,
      ])
        expect(() => runTestSql(mutation)).toThrow("append-only");
    for (const [amount, currency] of [
      ["0", "BRL"],
      ["9000000000000001", "BRL"],
      ["100", "USD"],
    ])
      expect(() =>
        runTestSql(
          `INSERT INTO app.payments(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,currency,gross_minor,confirmed_at,source,method,payer_name_snapshot) VALUES(gen_random_uuid(),'${f.organizationId}','USER_ENTRY',gen_random_uuid(),gen_random_uuid(),'${f.customerId}','${currency}',${amount},now(),'MANUAL','CASH','Cliente')`,
        ),
      ).toThrow("check constraint");
    expect(
      runTestSql(
        `SELECT count(*) FROM app.payment_attachments WHERE stored_object_id='${o.entityId}'`,
      ),
    ).toBe("1");
  } finally {
    await pool.end();
  }
});
