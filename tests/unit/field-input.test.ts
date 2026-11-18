import { expect, test } from "vitest";
import {
  visitWindow,
  fieldId,
} from "../../src/server/execution/field-commands";
test("visit instants preserve explicit offset and reject invalid civil dates instead of silently rolling over", () => {
  expect(
    visitWindow("2026-10-20T10:00:00-03:00", "2026-10-20T11:00:00-03:00").map(
      (d) => d.toISOString(),
    ),
  ).toEqual(["2026-10-20T13:00:00.000Z", "2026-10-20T14:00:00.000Z"]);
  for (const [a, b] of [
    ["2026-02-30T10:00:00Z", "2026-03-03T11:00:00Z"],
    ["2026-10-20T24:00:00Z", "2026-10-22T11:00:00Z"],
    ["2026-10-20T10:00", "2026-10-20T11:00"],
    ["2026-10-20T11:00:00Z", "2026-10-20T11:00:00Z"],
  ])
    expect(() => visitWindow(a ?? "", b ?? "")).toThrow("INVALID_VISIT_WINDOW");
});
test("invalid aggregate identifiers fail before binding and valid UUID text normalizes without creating authority", () => {
  expect(fieldId("123E4567-E89B-42D3-A456-426614174000")).toBe(
    "123e4567-e89b-42d3-a456-426614174000",
  );
  for (const invalid of [
    "1",
    "",
    "not-a-uuid",
    "00000000-0000-0000-0000-000000000000",
  ])
    expect(() => fieldId(invalid)).toThrow("INVALID_ID_FORMAT");
});
