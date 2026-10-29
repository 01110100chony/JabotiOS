import {
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterAll, expect, test } from "vitest";
import { prepareE2eProvider } from "../../scripts/test/prepare-e2e-provider.mjs";

const owned: string[] = [];
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "jabotios-ci-prep-test-"));
  owned.push(root);
  return {
    temporaryRoot: root,
    runId: "40668900672",
    attempt: "1",
    configPath: resolve("supabase/config.toml"),
    environmentFile: join(root, "github-env"),
  };
}
afterAll(async () => {
  for (const path of owned) {
    const target = resolve(path);
    if (
      dirname(target) !== resolve(tmpdir()) ||
      !basename(target).startsWith("jabotios-ci-prep-test-")
    )
      throw Error("TEST_CLEANUP_OUTSIDE_OWN_TEMPORARY_ROOT");
    await rm(target, { recursive: true });
  }
});

test("CI provider preparation creates distinct explicit configurations without modifying source or starting a provider", async () => {
  const input = await fixture();
  const source = await readFile(input.configPath, "utf8");
  const a = await prepareE2eProvider(input),
    b = await prepareE2eProvider(input);
  expect(a.workdir).not.toBe(b.workdir);
  expect(a.project).not.toBe(b.project);
  for (const result of [a, b]) {
    expect(dirname(result.workdir)).toBe(await realpath(input.temporaryRoot));
    expect(result.project).toMatch(
      /^jabotios-ci-e2e-40668900672-1-[a-z0-9]+$/u,
    );
    expect(await readdir(result.workdir)).toEqual(["supabase"]);
    expect(await readdir(join(result.workdir, "supabase"))).toEqual([
      "config.toml",
    ]);
    expect(
      await readFile(join(result.workdir, "supabase/config.toml"), "utf8"),
    ).toBe(
      source.replace(
        /^project_id\s*=\s*"[^"\r\n]+"/mu,
        `project_id = "${result.project}"`,
      ),
    );
  }
  expect(await readFile(input.configPath, "utf8")).toBe(source);
  expect(await readFile(input.environmentFile, "utf8")).toBe(
    `JABOTIOS_TEST_SUPABASE_WORKDIR=${a.workdir}\nJABOTIOS_TEST_SUPABASE_WORKDIR=${b.workdir}\n`,
  );
});

test.each(["123\nINJECTED=value", "../123", "", "0"])(
  "CI provider preparation rejects unsafe run identity %j before creating resources",
  async (runId) => {
    const input = await fixture();
    await expect(prepareE2eProvider({ ...input, runId })).rejects.toThrow(
      "INVALID_CI_PROVIDER_IDENTITY",
    );
    expect(await readdir(input.temporaryRoot)).toEqual([]);
  },
);

test("CI provider preparation rejects an ambiguous project and unsafe environment path", async () => {
  const input = await fixture();
  await expect(
    prepareE2eProvider({
      ...input,
      environmentFile: input.environmentFile + "\nBAD=x",
    }),
  ).rejects.toThrow("INVALID_CI_PROVIDER_PATH");
  const source = join(input.temporaryRoot, "ambiguous.toml");
  await writeFile(
    source,
    'project_id = "jabotios-a"\nproject_id = "jabotios-b"\n',
  );
  await expect(
    prepareE2eProvider({ ...input, configPath: source }),
  ).rejects.toThrow("AMBIGUOUS_CI_PROVIDER_CONFIGURATION");
  expect(await readdir(input.temporaryRoot)).toEqual(["ambiguous.toml"]);
});
