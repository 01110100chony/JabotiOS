import { runCompose, runSql } from "./docker-postgres.mjs";

runCompose(["down", "--volumes", "--remove-orphans"]);
runCompose(["up", "--detach", "--wait", "--wait-timeout", "90"]);

runSql(`
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (
    id uuid PRIMARY KEY,
    email text UNIQUE
  );
  REVOKE ALL ON SCHEMA auth FROM PUBLIC;
  REVOKE ALL ON TABLE auth.users FROM PUBLIC;
`);

process.stdout.write(
  "DB_RESET_TEST=PASS project=jabotios-m1-test provider_fixture=auth.users\n",
);
