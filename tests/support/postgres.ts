import { spawnSync } from "node:child_process";

export function runTestSql(sql: string): string {
  const result = spawnSync(
    "docker",
    [
      "compose",
      "--file",
      "compose.test.yaml",
      "--project-name",
      "jabotios-m0-test",
      "exec",
      "--no-TTY",
      "postgres-test",
      "psql",
      "--no-psqlrc",
      "--set",
      "ON_ERROR_STOP=1",
      "--quiet",
      "--tuples-only",
      "--no-align",
      "--username",
      "jabotios_test",
      "--dbname",
      "jabotios_test",
    ],
    { cwd: process.cwd(), encoding: "utf8", input: sql },
  );

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      [result.stdout, result.stderr].filter(Boolean).join("\n").trim(),
    );
  }

  return result.stdout.trim();
}
