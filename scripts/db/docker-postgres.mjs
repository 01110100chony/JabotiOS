import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
export const testProject =
  process.env.JABOTIOS_TEST_COMPOSE_PROJECT ?? "jabotios-m1-test";
if (!/^jabotios[-a-z0-9]+$/u.test(testProject))
  throw Error("INVALID_TEST_COMPOSE_PROJECT");

const composeArguments = [
  "compose",
  "--file",
  "compose.test.yaml",
  "--project-name",
  testProject,
];

export function runDocker(arguments_, options = {}) {
  const result = spawnSync("docker", arguments_, {
    cwd: repositoryRoot,
    encoding: "utf8",
    ...options,
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    throw new Error(`docker exited with status ${String(result.status)}`);
  }

  return result.stdout.trim();
}

export function runCompose(arguments_, options = {}) {
  return runDocker([...composeArguments, ...arguments_], options);
}

export function runSql(sql) {
  return runCompose(
    [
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
    { input: sql },
  );
}
