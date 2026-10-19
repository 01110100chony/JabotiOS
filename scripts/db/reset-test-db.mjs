import { runCompose, runSql, testProject } from "./docker-postgres.mjs";

runCompose(["down", "--volumes", "--remove-orphans"]);
runCompose(["up", "--detach", "--wait", "--wait-timeout", "90"]);

const providerFixtureSql = `
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (
    id uuid PRIMARY KEY,
    email text UNIQUE
  );
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $uid$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $uid$;
  CREATE ROLE authenticated NOLOGIN NOBYPASSRLS;
  REVOKE ALL ON SCHEMA auth FROM PUBLIC;
  REVOKE ALL ON TABLE auth.users FROM PUBLIC;
`;

for (let attempt = 1; ; attempt += 1) {
  try {
    runSql(providerFixtureSql);
    break;
  } catch (error) {
    if (attempt >= 20) throw error;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

process.stdout.write(
  `DB_RESET_TEST=PASS project=${testProject} provider_fixture=auth.users\n`,
);
