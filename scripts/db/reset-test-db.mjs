import { runCompose } from "./docker-postgres.mjs";

runCompose(["down", "--volumes", "--remove-orphans"]);
runCompose(["up", "--detach", "--wait", "--wait-timeout", "90"]);

process.stdout.write("DB_RESET_TEST=PASS project=jabotios-m0-test\n");
