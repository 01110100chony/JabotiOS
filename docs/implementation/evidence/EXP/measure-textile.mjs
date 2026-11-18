import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const root = process.cwd(),
  require = createRequire(resolve(root, "package.json"));
const ts = require("typescript"),
  { Pool } = require("pg");
const source = "src/server/execution/textile-readiness.ts";
const tree = ts.createSourceFile(
  source,
  readFileSync(resolve(root, source), "utf8"),
  ts.ScriptTarget.Latest,
  true,
);
const constants = new Map(),
  queries = [];
function literal(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text;
  if (ts.isIdentifier(node) && constants.has(node.text))
    return constants.get(node.text);
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const a = literal(node.left),
      b = literal(node.right);
    if (a !== undefined && b !== undefined) return a + b;
  }
}
function visit(node) {
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.initializer
  ) {
    const v = literal(node.initializer);
    if (v !== undefined) constants.set(node.name.text, v);
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "query" &&
    node.arguments.length
  ) {
    const v = literal(node.arguments[0]);
    if (v?.startsWith("SELECT")) queries.push(v);
  }
  ts.forEachChild(node, visit);
}
visit(tree);
function query(match) {
  const found = [...new Set(queries.filter(match))];
  if (found.length !== 1) throw Error("QUERY_IDENTITY_AMBIGUOUS");
  return found[0];
}
if (
  process.env.JABOTIOS_TEST_COMPOSE_PROJECT !== "jabotios-exp-b3e3" ||
  process.env.JABOTIOS_TEST_PG_PORT !== "54371"
)
  throw Error("EXPLICIT_EXP_NAMESPACE_REQUIRED");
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
function planNodes(p) {
  return {
    node: p["Node Type"],
    index: p["Index Name"] ?? null,
    rows: p["Actual Rows"],
    loops: p["Actual Loops"],
    children: (p.Plans ?? []).map(planNodes),
  };
}
try {
  const fixture = (
    await admin.query(
      "SELECT e.organization_id,e.order_id,e.item_id,e.operation_id,m.user_id,count(*)::int facts,(array_agg(e.id ORDER BY e.created_at,e.id))[1] event_id FROM app.production_quantity_events e JOIN app.memberships m ON m.organization_id=e.organization_id AND m.role='OWNER' AND m.status='ACTIVE' WHERE e.kind='GOOD' GROUP BY e.organization_id,e.order_id,e.item_id,e.operation_id,m.user_id HAVING count(*)>=101 ORDER BY count(*) DESC LIMIT 1",
    )
  ).rows[0];
  if (!fixture) throw Error("EXTENSIVE_SYNTHETIC_FIXTURE_MISSING");
  const c = await runtime.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await c.query(
      "SELECT set_config('app.mode','USER',true),set_config('app.organization_id',$1,true),set_config('app.user_id',$2,true),set_config('app.command_name','TextileQuantityComposition',true),set_config('app.capability_id','',true),set_config('app.system_operation','',true),set_config('app.claim_id','',true),set_config('app.claim_token','',true),set_config('app.claim_generation','',true),set_config('app.integration_account_id','',true)",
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
    const specs = [
      [
        "complete-net-totals",
        query((q) => q.startsWith("SELECT e.kind,sum(")),
        [fixture.order_id, fixture.item_id, null, fixture.operation_id],
      ],
      [
        "fact-page",
        query((q) => q.includes("LIMIT 26") && q.includes("e.item_id=$2")),
        [
          fixture.order_id,
          fixture.item_id,
          null,
          ["GOOD", "REWORK_RESOLVE", "FINAL_LOSS", "DELIVERY"],
          null,
          null,
          true,
          fixture.operation_id,
        ],
      ],
      [
        "exact-original",
        query((q) => q.includes("WHERE e.order_id=$1 AND e.id=$2")),
        [fixture.order_id, fixture.event_id],
      ],
      [
        "correction-review",
        query((q) => q.includes("WHERE e.order_id=$1 AND e.id=ANY(")),
        [fixture.order_id, [fixture.event_id]],
      ],
    ];
    const results = [];
    for (const [name, sql, params] of specs) {
      const [plan] = (
        await c.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) " + sql, params)
      ).rows[0]["QUERY PLAN"];
      results.push({
        name,
        planningMs: plan["Planning Time"],
        executionMs: plan["Execution Time"],
        plan: planNodes(plan.Plan),
      });
    }
    await c.query("COMMIT");
    const report = {
      status: "PASS",
      role,
      source,
      fixture: {
        facts: fixture.facts,
        kind: "101 named command GOOD facts; synthetic local fixture",
      },
      pageLimit: 25,
      fetchLimit: 26,
      queries: results,
      boundary:
        "Actual runtime role, RLS and SQL extracted from implementation. Local plans at this volume only; no production latency or capacity claim.",
    };
    writeFileSync(
      resolve(root, "docs/implementation/evidence/EXP/textile-plans.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
    process.stdout.write(
      JSON.stringify({
        status: report.status,
        role: role.role,
        facts: fixture.facts,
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
