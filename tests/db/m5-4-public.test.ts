import { test, expect } from "vitest";
import { runTestSql } from "../support/postgres";
test("M5.4 errata helper is no-argument definer owned by non-login locker, safe path and public-only execute", () => {
  expect(
    runTestSql(
      "SELECT p.prosecdef AND p.pronargs=0 AND p.proowner='app_row_locker'::regrole AND p.proconfig=ARRAY['search_path=pg_catalog'] FROM pg_proc p WHERE p.oid='app_private.lock_quote_series_for_public_acceptance()'::regprocedure",
    ),
  ).toBe("t");
  expect(
    runTestSql(
      "SELECT has_function_privilege('app_public_runtime','app_private.lock_quote_series_for_public_acceptance()','EXECUTE') AND NOT has_function_privilege('app_user_runtime','app_private.lock_quote_series_for_public_acceptance()','EXECUTE') AND NOT has_function_privilege('app_system_runtime','app_private.lock_quote_series_for_public_acceptance()','EXECUTE') AND NOT has_function_privilege('public','app_private.lock_quote_series_for_public_acceptance()','EXECUTE')",
    ),
  ).toBe("t");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_auth_members m WHERE m.member='app_public_runtime'::regrole",
    ),
  ).toBe("0");
});
test("public runtime has only column grants under FORCE RLS, no SALES/schema owner/byte writer", () => {
  expect(
    runTestSql(
      "SELECT has_column_privilege('app_public_runtime','app.quotes','presented_snapshot','SELECT') AND has_column_privilege('app_public_runtime','app.quotes','status','UPDATE') AND NOT has_table_privilege('app_public_runtime','app.quotes','SELECT') AND NOT has_table_privilege('app_public_runtime','app.quote_series','SELECT') AND NOT has_table_privilege('app_public_runtime','app.stored_objects','INSERT') AND NOT has_table_privilege('app_public_runtime','app.quote_attachments','INSERT') AND NOT has_column_privilege('app_public_runtime','app.public_capabilities','token_hash','SELECT')",
    ),
  ).toBe("t");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_class WHERE relnamespace='app'::regnamespace AND relkind='r' AND relrowsecurity AND relforcerowsecurity",
    ),
  ).toBe("42");
  expect(
    runTestSql(
      "SELECT count(*) FROM pg_roles WHERE rolname IN('app_public_runtime','app_authz_reader','app_row_locker','app_bootstrap') AND NOT rolsuper AND NOT rolbypassrls",
    ),
  ).toBe("4");
});
test("public bootstrap returns only IDs/action and new helper execution is revoked from PUBLIC", () => {
  expect(
    runTestSql(
      "SELECT proowner='app_bootstrap'::regrole AND prosecdef AND proconfig=ARRAY['search_path=pg_catalog'] AND pg_get_function_result(oid)='TABLE(organization_id uuid, capability_id uuid, quote_id uuid, action text)' FROM pg_proc WHERE oid='app_private.resolve_quote_capability(bytea)'::regprocedure",
    ),
  ).toBe("t");
  expect(
    runTestSql(
      "SELECT has_function_privilege('public','app_private.resolve_quote_capability(bytea)','EXECUTE') OR has_function_privilege('public','app_private.public_quote_id()','EXECUTE') OR has_function_privilege('public','app_private.public_pdf_allows(uuid)','EXECUTE')",
    ),
  ).toBe("f");
});
