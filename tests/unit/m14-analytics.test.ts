import { expect, test } from "vitest";
import { divide, percentage, metric } from "../../src/server/analytics/model";
import {
  formatMetric,
  decimalUnits,
} from "../../src/server/analytics/presentation";
import { analyticsCsv } from "../../src/server/analytics/export";
import { reportOptions } from "../../src/server/analytics/report";
test("M14 exact HALF_UP ratios/averages never convert money to binary float", () => {
  expect(percentage("2", "3")).toBe("66.67");
  expect(percentage("0", "0")).toBeNull();
  expect(divide("1", "2", 0)).toBe("1");
  expect(divide("-1", "2", 0)).toBe("-1");
  expect(divide("18014398509481987", "2", 0)).toBe("9007199254740994");
  expect(formatMetric("9007199254740994", "BRL_MINOR")).toBe(
    "R$ 90.071.992.547.409,94",
  );
  expect(decimalUnits("0.000001")).toBe(1n);
  expect(formatMetric("172800.000000", "SECONDS")).toBe("48,00 h");
});
test("M14 transport rejects extra authority, duplicate parameters and unknown groups", () => {
  for (const q of [
    { organizationId: "forged" },
    { start: ["2026-01-01", "2026-01-02"] },
    { group: "unknown" },
  ])
    expect(() => reportOptions(q)).toThrow("INVALID_ANALYTICS_PARAMETERS");
});
test("M14 CSV preserves exact parameters labels/null and prevents spreadsheet formula injection", () => {
  const csv = analyticsCsv({
    parameters: {
      start: "2026-09-01",
      end: "2026-10-01",
      startAt: "2026-09-01T03:00:00Z",
      endAt: "2026-10-01T03:00:00Z",
      snapshotAt: "2026-09-30T23:00:00Z",
      knowledgeAt: "2026-10-01T03:00:00Z",
      timezone: "America/Sao_Paulo",
      generatedAt: "2026-10-01T03:00:00Z",
      operationalSnapshotAt: "2026-10-01T03:00:00Z",
      scope: "ORGANIZATION",
      currency: "BRL",
    },
    metrics: [
      metric("MC-013", null, {}, [{ label: '=HYPERLINK("bad")' }]),
      metric("MC-004", "-3000"),
    ],
  });
  expect(csv).toContain('"knowledgeAt";"2026-10-01T03:00:00Z"');
  expect(csv).toContain('"sem base"');
  expect(csv).toContain("'=HYPERLINK");
  expect(csv).toContain('"-3000"');
  expect(csv).toContain("America/Sao_Paulo");
});
