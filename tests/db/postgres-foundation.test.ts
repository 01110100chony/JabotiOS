import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, test } from "vitest";

import { runTestSql } from "../support/postgres";

const fixtureSchemas = new Set<string>();

afterEach(() => {
  for (const schema of fixtureSchemas) {
    runTestSql(`DROP SCHEMA IF EXISTS ${schema} CASCADE;`);
    fixtureSchemas.delete(schema);
  }
});

describe("M0 PostgreSQL harness", () => {
  test("runs against the pinned PostgreSQL version", () => {
    expect(runTestSql("SHOW server_version;")).toMatch(/^18\.6/u);
  });

  test("isolates and removes each database fixture", () => {
    const schema = `m0_fixture_${randomUUID().replaceAll("-", "")}`;
    fixtureSchemas.add(schema);

    runTestSql(`
      CREATE SCHEMA ${schema};
      CREATE TABLE ${schema}.probe (id integer PRIMARY KEY);
      INSERT INTO ${schema}.probe (id) VALUES (1);
    `);

    expect(runTestSql(`SELECT count(*) FROM ${schema}.probe;`)).toBe("1");

    runTestSql(`DROP SCHEMA ${schema} CASCADE;`);
    fixtureSchemas.delete(schema);

    expect(
      runTestSql(`SELECT pg_catalog.to_regnamespace('${schema}') IS NULL;`),
    ).toBe("t");
  });
});
