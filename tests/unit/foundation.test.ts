import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

const requiredScripts = [
  "format:check",
  "lint",
  "typecheck",
  "test:unit",
  "test:db",
  "test:rls",
  "test:concurrency",
  "test:golden",
  "test:e2e",
  "db:reset:test",
  "db:migrate:test",
  "db:check",
  "build",
] as const;

describe("M0 foundation contract", () => {
  test("defines every script required by the implementation plan", async () => {
    const packageJson = JSON.parse(
      await readFile(join(process.cwd(), "package.json"), "utf8"),
    ) as { scripts?: Record<string, string> };

    for (const script of requiredScripts) {
      expect(packageJson.scripts?.[script], script).toBeTypeOf("string");
    }
  });

  test("keeps the application runtime behind a server-only boundary", async () => {
    const serverModule = await readFile(
      join(process.cwd(), "src", "server", "application-runtime.ts"),
      "utf8",
    );

    expect(serverModule).toMatch(/^import ["']server-only["'];/u);
  });

  test("preserves the authorized M1 migration prefix", async () => {
    const migrationFiles = (
      await readdir(join(process.cwd(), "supabase", "migrations"))
    )
      .filter((fileName) => fileName.endsWith(".sql"))
      .sort();

    expect(migrationFiles.slice(0, 3)).toEqual([
      "202609150001_m1_1_tenancy_kernel.sql",
      "202609150002_m1_2_context_and_rls.sql",
      "202609150003_m1_3_organization_commands.sql",
    ]);
  });

  test("does not expose environment variables to the browser", async () => {
    const exampleEnvironment = await readFile(
      join(process.cwd(), ".env.example"),
      "utf8",
    );

    expect(exampleEnvironment).not.toContain("NEXT_PUBLIC_");
  });
});
