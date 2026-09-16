import { describe, expect, test } from "vitest";

import { hashCommandRequest } from "../../src/server/access/request-hash";

describe("M1 command request hashing", () => {
  test("is stable across object key order", () => {
    expect(
      hashCommandRequest({ name: "Jaboti", settings: { b: true, a: "BRL" } }),
    ).toEqual(
      hashCommandRequest({ settings: { a: "BRL", b: true }, name: "Jaboti" }),
    );
  });

  test("changes when a semantic argument changes", () => {
    expect(hashCommandRequest({ fieldEnabled: true })).not.toEqual(
      hashCommandRequest({ fieldEnabled: false }),
    );
  });
});
