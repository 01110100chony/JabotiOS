import { expect, test } from "vitest";

test("keeps the controlled CI failure observable", () => {
  expect(process.env.M0_CONTROLLED_FAILURE ?? "0").toBe("0");
});
