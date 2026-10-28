import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
const require = createRequire(resolve(process.cwd(), "package.json")),
  { Pool } = require("pg");
if (
  process.env.JABOTIOS_TEST_COMPOSE_PROJECT !== "jabotios-exp-b3e3" ||
  process.env.JABOTIOS_TEST_PG_PORT !== "54371"
)
  throw Error("EXPLICIT_EXP_NAMESPACE_REQUIRED");
const pool = new Pool({
  connectionString:
    "postgresql://jabotios_test:jabotios_test@127.0.0.1:54371/jabotios_test",
  max: 1,
});
try {
  const result = (
    await pool.query(
      "SELECT p.oid::text oid,pg_get_userbyid(p.proowner) owner,p.prosecdef security_definer,p.provolatile volatility,p.proconfig settings,p.proacl::text grants,has_function_privilege('app_user_runtime',p.oid,'EXECUTE') user_execute,has_function_privilege('app_public_runtime',p.oid,'EXECUTE') public_execute,has_function_privilege('app_system_runtime',p.oid,'EXECUTE') system_execute,EXISTS(SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') world_execute,pg_get_functiondef(p.oid) definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='app_private' AND p.proname='job_pdf_object_id'",
    )
  ).rows[0];
  if (!result) throw Error("HELPER_MISSING");
  const { definition, ...authority } = result;
  const before = resolve(
    process.env.TEMP,
    "jabotios-exp-pdf-helper-before.json",
  );
  if (process.argv[2] === "before") {
    writeFileSync(
      before,
      JSON.stringify({ authority, definition }, null, 2) + "\n",
    );
    process.stdout.write("Captured helper authority before upgrade.\n");
  } else {
    const original = JSON.parse(readFileSync(before, "utf8"));
    if (!isDeepStrictEqual(original.authority, authority))
      throw Error("HELPER_AUTHORITY_DRIFT");
    if (
      authority.owner !== "app_authz_reader" ||
      !authority.security_definer ||
      authority.user_execute ||
      authority.public_execute ||
      authority.world_execute ||
      !authority.system_execute
    )
      throw Error("INVALID_HELPER_AUTHORITY");
    const normalized = definition
      .replace(/\r\n/gu, "\n")
      .replace(" IN ('job-v1','job-v2')", "='job-v1'")
      .replace(
        "= ANY (ARRAY['job-v1'::text, 'job-v2'::text])",
        "= 'job-v1'::text",
      );
    if (normalized !== original.definition.replace(/\r\n/gu, "\n"))
      throw Error("UNEXPECTED_FUNCTION_CHANGE");
    const report = {
      status: "PASS",
      authority,
      change:
        "Only explicit templateVersion allowlist job-v1/job-v2; every other expression equal to62 helper",
      migration: "202610260001_exp_job_pdf_v2.sql",
      boundary:
        "Read-only catalog comparison on disposable local PostgreSQL only.",
    };
    writeFileSync(
      resolve(
        process.cwd(),
        "docs/implementation/evidence/EXP/pdf-helper-authority.json",
      ),
      JSON.stringify(report, null, 2) + "\n",
    );
    process.stdout.write(
      JSON.stringify({
        status: "PASS",
        owner: authority.owner,
        grantsUnchanged: true,
        definitionOtherwiseEqual: true,
      }) + "\n",
    );
  }
} finally {
  await pool.end();
}
