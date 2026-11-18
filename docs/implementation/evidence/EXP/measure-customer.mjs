import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const root = process.cwd(),
  require = createRequire(resolve(root, "package.json"));
const ts = require("typescript"),
  { Pool } = require("pg");
const source = "src/server/customers-sales/customer-context.ts",
  tree = ts.createSourceFile(
    source,
    readFileSync(resolve(root, source), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  ),
  constants = new Map(),
  queries = [];
function literal(n) {
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))
    return n.text;
  if (ts.isIdentifier(n)) return constants.get(n.text);
  if (ts.isTemplateExpression(n)) {
    let result = n.head.text;
    for (const span of n.templateSpans) {
      const v = literal(span.expression);
      if (v === undefined) return;
      result += v + span.literal.text;
    }
    return result;
  }
  if (
    ts.isBinaryExpression(n) &&
    n.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const a = literal(n.left),
      b = literal(n.right);
    if (a !== undefined && b !== undefined) return a + b;
  }
}
function visit(n) {
  if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
    const v = literal(n.initializer);
    if (v !== undefined) constants.set(n.name.text, v);
  }
  if (
    ts.isCallExpression(n) &&
    ts.isPropertyAccessExpression(n.expression) &&
    n.expression.name.text === "query" &&
    n.arguments.length
  ) {
    const v = literal(n.arguments[0]);
    if (v?.startsWith("WITH records AS (")) queries.push(v);
  }
  ts.forEachChild(n, visit);
}
visit(tree);
if (queries.length !== 2) throw Error("QUERY_IDENTITIES_MISSING");
if (
  process.env.JABOTIOS_TEST_COMPOSE_PROJECT !== "jabotios-exp-b3e3" ||
  process.env.JABOTIOS_TEST_PG_PORT !== "54371"
)
  throw Error("EXPLICIT_EXP_NAMESPACE_REQUIRED");
const admin = new Pool({
    connectionString:
      "postgresql://jabotios_test:jabotios_test@127.0.0.1:54371/jabotios_test",
    max: 1,
  }),
  runtime = new Pool({
    connectionString:
      "postgresql://app_user_runtime:jabotios_test@127.0.0.1:54371/jabotios_test",
    max: 1,
  });
function nodes(p) {
  return {
    node: p["Node Type"],
    index: p["Index Name"] ?? null,
    rows: p["Actual Rows"],
    loops: p["Actual Loops"],
    children: (p.Plans ?? []).map(nodes),
  };
}
try {
  const f = (
    await admin.query(
      "SELECT j.organization_id,j.customer_id,m.user_id,count(*)::int jobs FROM app.jobs j JOIN app.memberships m ON m.organization_id=j.organization_id AND m.role='OWNER' AND m.status='ACTIVE' GROUP BY j.organization_id,j.customer_id,m.user_id HAVING count(*)>=29 ORDER BY count(*) DESC LIMIT 1",
    )
  ).rows[0];
  if (!f) throw Error("EXTENSIVE_FIXTURE_MISSING");
  const c = await runtime.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await c.query(
      "SELECT set_config('app.mode','USER',true),set_config('app.organization_id',$1,true),set_config('app.user_id',$2,true),set_config('app.command_name','CustomerHistory',true),set_config('app.capability_id','',true),set_config('app.system_operation','',true),set_config('app.claim_id','',true),set_config('app.claim_token','',true),set_config('app.claim_generation','',true),set_config('app.integration_account_id','',true)",
      [f.organization_id, f.user_id],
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
    for (const sql of queries) {
      const history = sql.includes("LIMIT 26"),
        [plan] = (
          await c.query(
            "EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) " + sql,
            history
              ? [f.customer_id, "all", null, null, null]
              : [f.customer_id],
          )
        ).rows[0]["QUERY PLAN"];
      results.push({
        name: history ? "history-page" : "bounded-previews",
        planningMs: plan["Planning Time"],
        executionMs: plan["Execution Time"],
        plan: nodes(plan.Plan),
      });
    }
    await c.query("COMMIT");
    const report = {
      status: "PASS",
      source,
      role,
      fixture: {
        jobs: f.jobs,
        kind: "Synthetic commands including completed return and cancelled work",
      },
      historyLimit: 25,
      fetchLimit: 26,
      previewLimit: 5,
      previewFetchLimit: 6,
      queries: results,
      boundary:
        "Local synthetic volume and actual non-owner runtime role with RLS. No production latency/capacity claim.",
    };
    writeFileSync(
      resolve(root, "docs/implementation/evidence/EXP/customer-plans.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
    process.stdout.write(
      JSON.stringify({
        status: report.status,
        role: role.role,
        jobs: f.jobs,
        queries: results.map(({ name, executionMs }) => ({
          name,
          executionMs,
        })),
      }) + "\n",
    );
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
} finally {
  await Promise.all([admin.end(), runtime.end()]);
}
