import { expect, test } from "vitest";
import { runTestSql } from "../support/postgres";
test("M6 retains exactly 27 prefix tables under FORCE RLS; only authorized later tables exist", () => {
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename NOT IN ('production_orders','production_items','production_operations','production_quantity_events','production_order_attachments','production_operation_attachments','receivables','payments','payment_allocations','payment_attachments','financial_corrections','allocation_reversals','receivable_adjustments','payment_reversals','payment_restorations','payment_attempts','payment_observations','reconciliation_cases','webhook_inbox','external_references','integration_accounts','recurrence_rules','recurrence_occurrences')",
    ),
  ).toBe("27");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)",
    ),
  ).toBe("0");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_tables WHERE schemaname='app' AND tablename IN ('recurrence_rules','recurrence_occurrences')",
    ),
  ).toBe("2");
});
test("FIRST and converted acceptance destination uniqueness are partial real indexes", () => {
  const first = runTestSql(
    "SELECT indexdef FROM pg_indexes WHERE schemaname='app' AND indexname='visits_first_uk'",
  );
  expect(first).toContain("UNIQUE");
  expect(first).toContain("FIRST");
  expect(first).toContain("COMPLETED");
  expect(
    runTestSql(
      "SELECT indexdef FROM pg_indexes WHERE indexname='acceptance_job_destination_uk'",
    ),
  ).toContain("UNIQUE");
});
test("append-only links have no UPDATE/DELETE grants; helpers are safe and never assumable", () => {
  for (const t of ["job_attachments", "visit_attachments"])
    expect(
      runTestSql(
        `SELECT has_table_privilege('app_user_runtime','app.${t}','UPDATE') OR has_table_privilege('app_user_runtime','app.${t}','DELETE')`,
      ),
    ).toBe("f");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='app_private' AND p.proname IN ('field_job_assigned','field_job_scope','field_child_scope','field_object_scope','field_file_usage','field_retention_policy') AND (NOT p.prosecdef OR NOT p.proconfig @> ARRAY['search_path=pg_catalog'] OR has_function_privilege('public',p.oid,'EXECUTE'))",
    ),
  ).toBe("0");
  expect(
    runTestSql(
      "SELECT pg_has_role('app_user_runtime','app_authz_reader','MEMBER') OR pg_has_role('app_user_runtime','app_storage_reader','MEMBER')",
    ),
  ).toBe("f");
});
