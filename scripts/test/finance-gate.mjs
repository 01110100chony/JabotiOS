import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { Pool } from "pg";
import { runSql } from "../db/docker-postgres.mjs";

const root = process.cwd();
const milestone = process.env.JABOTIOS_FINANCE_GATE_MILESTONE ?? "M12";
if (!["M12", "M13"].includes(milestone))
  throw Error("INVALID_FINANCE_GATE_MILESTONE");
const evidence = `docs/implementation/evidence/${milestone}/finance-gate.json`;
const reportDirectory = `test-results/${milestone.toLowerCase()}-finance-gate`;
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8" }).trimEnd();
const sha = git("rev-parse", "HEAD");
const implementationChanges = () =>
  git("status", "--porcelain=v1", "--untracked-files=all")
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((line) => line.slice(3))
    .filter(
      (path) =>
        path !== "IMPLEMENTATION_STATUS.md" &&
        path !== "docs/implementation/CONTINUATION.md" &&
        !path.startsWith(`docs/implementation/evidence/${milestone}/`),
    );
const forbidden = implementationChanges();
if (forbidden.length)
  throw Error(
    `FINANCE_GATE_REQUIRES_COMMITTED_IMPLEMENTATION: ${forbidden.join(", ")}`,
  );
const port = process.env.JABOTIOS_TEST_PG_PORT;
const project = process.env.JABOTIOS_TEST_COMPOSE_PROJECT;
if (
  !port ||
  !/^[0-9]{4,5}$/u.test(port) ||
  !project ||
  !/^jabotios[-a-z0-9]+$/u.test(project)
)
  throw Error("EXPLICIT_ISOLATED_FINANCE_TEST_ENVIRONMENT_REQUIRED");
mkdirSync(resolve(reportDirectory), { recursive: true });
mkdirSync(resolve(evidence, ".."), { recursive: true });
const startedAt = new Date().toISOString();
const state = { status: "IN_PROGRESS", implementationSha: sha, startedAt };
writeFileSync(evidence, `${JSON.stringify(state, null, 2)}\n`);

function suite(name, config) {
  const path = `${reportDirectory}/${name}.json`;
  const result = spawnSync(
    process.execPath,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "--config",
      config,
      "--reporter=json",
      `--outputFile=${path}`,
    ],
    { cwd: root, encoding: "utf8", env: process.env },
  );
  writeFileSync(
    `${reportDirectory}/${name}.log`,
    `${result.stdout ?? ""}${result.stderr ?? ""}`,
  );
  if (result.error || result.status !== 0)
    throw Error(`FINANCE_GATE_${name.toUpperCase()}_FAILED`);
  const report = JSON.parse(readFileSync(path, "utf8"));
  if (
    report.numFailedTests !== 0 ||
    report.numPendingTests !== 0 ||
    report.numPassedTests < 1 ||
    report.startTime < Date.parse(startedAt) - 1000
  )
    throw Error(`FINANCE_GATE_${name.toUpperCase()}_INCOMPLETE`);
  const cases = report.testResults.flatMap((file) =>
    file.assertionResults.map((test) => ({
      file: relative(root, file.name).replaceAll("\\", "/"),
      name: test.fullName,
      status: test.status,
      durationMs: test.duration ?? null,
    })),
  );
  if (
    cases.length !== report.numPassedTests ||
    cases.some((test) => test.status !== "passed")
  )
    throw Error(`FINANCE_GATE_${name.toUpperCase()}_ASSERTION_MISMATCH`);
  return { count: report.numPassedTests, cases };
}

try {
  const url = new URL(
    `postgresql://app_user_runtime:jabotios_test@127.0.0.1:${port}/jabotios_test`,
  );
  const pool = new Pool({ connectionString: url.toString(), max: 1 });
  let database;
  try {
    database = (
      await pool.query(
        "SELECT current_user role,current_setting('server_version') version,r.rolsuper,r.rolbypassrls FROM pg_roles r WHERE r.rolname=current_user",
      )
    ).rows[0];
  } finally {
    await pool.end();
  }
  if (
    !database ||
    database.role !== "app_user_runtime" ||
    database.rolsuper ||
    database.rolbypassrls ||
    !database.version.startsWith("18.6")
  )
    throw Error("FINANCE_GATE_WRONG_DATABASE_AUTHORITY");
  const migrations = runSql(
    "SELECT string_agg(version,',' ORDER BY version) FROM supabase_migrations.schema_migrations",
  ).split(",");
  const golden = suite("golden", "vitest.golden.config.ts");
  const concurrency = suite("concurrency", "vitest.concurrency.config.ts");
  if (git("rev-parse", "HEAD") !== sha || implementationChanges().length > 0)
    throw Error("FINANCE_GATE_IMPLEMENTATION_CHANGED_DURING_RUN");
  const coverage = new Map();
  for (const item of [...golden.cases, ...concurrency.cases]) {
    for (const match of item.name.matchAll(/\bFG-(\d{3})\b/gu)) {
      const id = `FG-${match[1]}`;
      coverage.set(id, [...(coverage.get(id) ?? []), item]);
    }
  }
  const expected = Array.from(
    { length: 52 },
    (_, n) => `FG-${String(n + 1).padStart(3, "0")}`,
  );
  if (coverage.size !== 52 || expected.some((id) => !coverage.has(id)))
    throw Error(
      `FINANCE_GATE_MISSING_IDS: ${expected.filter((id) => !coverage.has(id)).join(",")}`,
    );
  const final = {
    ...state,
    status: "PASS",
    financeGate: "PASS",
    completedAt: new Date().toISOString(),
    environment: {
      project,
      port,
      runtime: process.version,
      database,
      pooling:
        "pg.Pool; transaction-local context; separate USER/SYSTEM/PUBLIC runtime connections",
    },
    migrations,
    uniqueFinancialGoldens: 52,
    failed: 0,
    skipped: 0,
    goldenCases: golden.count,
    concurrencyCases: concurrency.count,
    coverage: expected.map((id) => ({ id, assertions: coverage.get(id) })),
    concurrencyEvidence: concurrency.cases,
    fullLocalReports: `${reportDirectory}/{golden,concurrency}.{json,log}`,
  };
  writeFileSync(evidence, `${JSON.stringify(final, null, 2)}\n`);
  process.stdout.write(
    `FINANCE_GATE=PASS unique_ids=52 failed=0 skipped=0 golden_cases=${golden.count} concurrency_cases=${concurrency.count} sha=${sha}\n`,
  );
} catch (error) {
  writeFileSync(
    evidence,
    `${JSON.stringify({ ...state, status: "FAIL", error: error instanceof Error ? error.message : "UNKNOWN_FAILURE" }, null, 2)}\n`,
  );
  throw error;
}
