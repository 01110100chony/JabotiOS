import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** @param {{temporaryRoot:string,runId:string,attempt:string,configPath:string,environmentFile:string}} options */
export async function prepareE2eProvider(options) {
  const { temporaryRoot, runId, attempt, configPath, environmentFile } =
    options;
  if (!/^[1-9][0-9]{0,19}$/u.test(runId) || !/^[1-9][0-9]{0,5}$/u.test(attempt))
    throw Error("INVALID_CI_PROVIDER_IDENTITY");
  if (
    [temporaryRoot, configPath, environmentFile].some(
      (path) => !isAbsolute(path) || /[\r\n]/u.test(path),
    )
  )
    throw Error("INVALID_CI_PROVIDER_PATH");
  const source = await readFile(configPath, "utf8");
  const declaration = /^project_id[\t ]*=[\t ]*"jabotios[-a-z0-9]+"[\t ]*$/gmu;
  if (
    [...source.matchAll(declaration)].length !== 1 ||
    [...source.matchAll(/^project_id\s*=/gmu)].length !== 1
  )
    throw Error("AMBIGUOUS_CI_PROVIDER_CONFIGURATION");
  const root = await realpath(temporaryRoot);
  const workdir = await mkdtemp(
    join(root, `jabotios-ci-e2e-${runId}-${attempt}-`),
  );
  if (dirname(resolve(workdir)) !== root)
    throw Error("CI_PROVIDER_ESCAPED_TEMPORARY_ROOT");
  const project = basename(workdir).toLowerCase();
  if (!/^jabotios[-a-z0-9]+$/u.test(project))
    throw Error("INVALID_CI_PROVIDER_PROJECT");
  await mkdir(join(workdir, "supabase"));
  await writeFile(
    join(workdir, "supabase/config.toml"),
    source.replace(declaration, `project_id = "${project}"`),
    { flag: "wx" },
  );
  await appendFile(
    environmentFile,
    `JABOTIOS_TEST_SUPABASE_WORKDIR=${workdir}\n`,
  );
  return { workdir, project };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const result = await prepareE2eProvider({
    temporaryRoot: process.env.RUNNER_TEMP ?? "",
    runId: process.env.GITHUB_RUN_ID ?? "",
    attempt: process.env.GITHUB_RUN_ATTEMPT ?? "",
    configPath: resolve("supabase/config.toml"),
    environmentFile: process.env.GITHUB_ENV ?? "",
  });
  console.info(
    `E2E_PROVIDER_PREPARED project=${result.project} exclusive_temporary_directory=true`,
  );
}
