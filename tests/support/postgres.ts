import { spawnSync } from "node:child_process";

export function runTestSql(sql: string): string {
  const provider = process.env.JABOTIOS_E2E_PROVIDER_CONTAINER;
  if (provider && !/^supabase_db_jabotios[-a-z0-9]+$/u.test(provider))
    throw Error("UNEXPECTED_E2E_DATABASE_CONTAINER");
  const connectionArgs = provider
    ? ["exec", "--interactive", provider]
    : [
        "compose",
        "--file",
        "compose.test.yaml",
        "--project-name",
        "jabotios-m1-test",
        "exec",
        "--no-TTY",
        "postgres-test",
      ];
  const result = spawnSync(
    "docker",
    [
      ...connectionArgs,
      "psql",
      "--no-psqlrc",
      "--set",
      "ON_ERROR_STOP=1",
      "--quiet",
      "--tuples-only",
      "--no-align",
      "--username",
      provider ? "supabase_admin" : "jabotios_test",
      "--dbname",
      provider ? "postgres" : "jabotios_test",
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
