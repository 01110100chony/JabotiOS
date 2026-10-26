import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const root = process.cwd(),
  require = createRequire(resolve(root, "package.json"));
const ts = require("typescript"),
  { Pool } = require("pg");
const sourcePath = "src/server/execution/attention-queries.ts";
const tree = ts.createSourceFile(
  sourcePath,
  readFileSync(resolve(root, sourcePath), "utf8"),
  ts.ScriptTarget.Latest,
  true,
);
const sources = new Map();
let template;
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === "source") {
    function caseVisit(child) {
      if (ts.isCaseClause(child) && ts.isStringLiteral(child.expression)) {
        const returned = child.statements.find(
          ts.isReturnStatement,
        )?.expression;
        if (returned && ts.isNoSubstitutionTemplateLiteral(returned))
          sources.set(child.expression.text, returned.text);
      }
      ts.forEachChild(child, caseVisit);
    }
    ts.forEachChild(node, caseVisit);
  }
  if (ts.isFunctionDeclaration(node) && node.name?.text === "group") {
    function queryVisit(child) {
      if (
        ts.isTemplateExpression(child) &&
        child.head.text.startsWith("WITH situations AS (")
      ) {
        if (child.templateSpans.length !== 1)
          throw Error("UNEXPECTED_QUERY_SHAPE");
        template = {
          head: child.head.text,
          tail: child.templateSpans[0].literal.text,
        };
      }
      ts.forEachChild(child, queryVisit);
    }
    ts.forEachChild(node, queryVisit);
  }
  ts.forEachChild(node, visit);
}
visit(tree);
if (!template || sources.size !== 6)
  throw Error("ATTENTION_QUERY_IDENTITIES_MISSING");
// Fixed disposable EXP instance only. Admin finds the synthetic fixture; all
// measured queries run through the actual non-owner USER runtime and RLS.
if (
  process.env.JABOTIOS_TEST_COMPOSE_PROJECT !== "jabotios-exp-b3e3" ||
  process.env.JABOTIOS_TEST_PG_PORT !== "54371"
)
  throw Error("EXPLICIT_EXP_TEST_NAMESPACE_REQUIRED");
const admin = new Pool({
  connectionString:
    "postgresql://jabotios_test:jabotios_test@127.0.0.1:54371/jabotios_test",
  max: 1,
});
const runtime = new Pool({
  connectionString:
    "postgresql://app_user_runtime:jabotios_test@127.0.0.1:54371/jabotios_test",
  max: 1,
});
function nodes(plan) {
  return {
    node: plan["Node Type"],
    index: plan["Index Name"] ?? null,
    rows: plan["Actual Rows"],
    loops: plan["Actual Loops"],
    children: (plan.Plans ?? []).map(nodes),
  };
}
try {
  const fixture = (
    await admin.query(
      "SELECT j.organization_id,m.user_id,count(*)::int jobs FROM app.jobs j JOIN app.memberships m ON m.organization_id=j.organization_id AND m.role='OWNER' AND m.status='ACTIVE' GROUP BY j.organization_id,m.user_id HAVING count(*)>=28 ORDER BY count(*) DESC LIMIT 1",
    )
  ).rows[0];
  if (!fixture) throw Error("EXTENSIVE_SYNTHETIC_FIXTURE_MISSING");
  const c = await runtime.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await c.query(
      "SELECT set_config('app.mode','USER',true),set_config('app.organization_id',$1,true),set_config('app.user_id',$2,true),set_config('app.command_name','OperationalAttention',true),set_config('app.capability_id','',true),set_config('app.system_operation','',true),set_config('app.claim_id','',true),set_config('app.claim_token','',true),set_config('app.claim_generation','',true),set_config('app.integration_account_id','',true)",
      [fixture.organization_id, fixture.user_id],
    );
    const role = (
      await c.query(
        "SELECT current_user role,rolsuper,rolbypassrls,app_private.context_is_valid() valid FROM pg_roles WHERE rolname=current_user",
      )
    ).rows[0];
    if (!role?.valid || role.rolsuper || role.rolbypassrls)
      throw Error("INVALID_RUNTIME_AUTHORITY");
    await c.query("SET LOCAL statement_timeout='8s'");
    const results = [];
    for (const kind of ["recurrence", "acceptance", "field", "partial"]) {
      const sql = sources.get(kind);
      if (!sql) throw Error("QUERY_MISSING");
      const result = await c.query(
        "EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) " +
          template.head +
          sql +
          template.tail,
        [null, null, 4],
      );
      const [plan] = result.rows[0]["QUERY PLAN"];
      results.push({
        kind,
        planningMs: plan["Planning Time"],
        executionMs: plan["Execution Time"],
        plan: nodes(plan.Plan),
      });
    }
    await c.query("COMMIT");
    const report = {
      status: "PASS",
      role,
      source: sourcePath,
      fixture: {
        jobs: fixture.jobs,
        kind: "synthetic; same fixture used for 25+3 pagination",
      },
      pageLimit: 3,
      fetchLimit: 4,
      queries: results,
      boundary:
        "Local query plans at this data volume, not production latency/capacity. No index migration required for this bounded pilot fixture.",
    };
    writeFileSync(
      resolve(root, "docs/implementation/evidence/EXP/attention-plans.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
    process.stdout.write(
      JSON.stringify({
        status: report.status,
        role: role.role,
        jobs: fixture.jobs,
        queries: results.map((r) => ({
          kind: r.kind,
          executionMs: r.executionMs,
        })),
      }) + "\n",
    );
  } finally {
    try {
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
  }
} finally {
  await Promise.all([admin.end(), runtime.end()]);
}
