import { spawnSync } from "node:child_process";

export function testDatabaseUrl(
  role:
    | "jabotios_test"
    | "app_user_runtime"
    | "app_public_runtime"
    | "app_system_runtime",
  database = "jabotios_test",
  applicationName?: string,
): string {
  const port = process.env.JABOTIOS_TEST_PG_PORT ?? "54331";
  if (!/^[0-9]{1,5}$/u.test(port) || Number(port) < 1 || Number(port) > 65535)
    throw Error("INVALID_TEST_PG_PORT");
  const url = new URL(`postgresql://${role}:jabotios_test@127.0.0.1:${port}/`);
  url.pathname = `/${database}`;
  if (applicationName)
    url.searchParams.set("application_name", applicationName);
  return url.toString();
}

export function runTestSql(sql: string): string {
  const project =
    process.env.JABOTIOS_TEST_COMPOSE_PROJECT ?? "jabotios-m1-test";
  if (!/^jabotios[-a-z0-9]+$/u.test(project))
    throw Error("INVALID_TEST_COMPOSE_PROJECT");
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
        project,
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
