import { expect, test } from "vitest";
import {
  calendarDate,
  calendarMonth,
  calendarDayOffset,
  overlapsDay,
} from "../../src/app/components/calendar-dates";
import {
  chartGeometry,
  percentageGeometry,
  dashboardCharts,
} from "../../src/app/components/analytics-chart-data";
import { metric } from "../../src/server/analytics/model";
import { formatMetric } from "../../src/server/analytics/presentation";
test("monthly navigation handles leap years, previous years and invalid dates without silent rounding", () => {
  expect(calendarMonth("2028-02-29")).toMatchObject({
    start: "2028-02-01",
    end: "2028-03-01",
    previous: "2028-01-01",
  });
  expect(calendarMonth("2026-01-01").previous).toBe("2025-12-01");
  expect(calendarMonth("2026-12-30").next).toBe("2027-01-01");
  expect(calendarMonth("2026-10-18").days).toHaveLength(42);
  expect(calendarDayOffset("2028-02-28", 1)).toBe("2028-02-29");
  expect(() => calendarDate(["2026-10-18"])).toThrow();
  for (const value of [
    "2026-02-29",
    "2026-02-31",
    "2026-13-01",
    "2026-1-01",
    "no-date",
  ])
    expect(() => calendarDate(value)).toThrow();
});
test("overlap is half-open, including overnight but excluding exact midnight end from the next day", () => {
  expect(
    overlapsDay(
      "2026-10-18T23:00:00-03:00",
      "2026-10-19T00:00:00-03:00",
      "2026-10-19T00:00:00-03:00",
      "2026-10-20T00:00:00-03:00",
    ),
  ).toBe(false);
  expect(
    overlapsDay(
      "2026-10-18T23:00:00-03:00",
      "2026-10-19T01:00:00-03:00",
      "2026-10-19T00:00:00-03:00",
      "2026-10-20T00:00:00-03:00",
    ),
  ).toBe(true);
});
test("chart geometry keeps huge minor-unit labels exact, signs visible and unknown distinct from zero", () => {
  const values = ["900000000000000001", "-900000000000000001", "0", null];
  const chart = chartGeometry(values);
  expect(chart.zero).toBe(50);
  expect(chart.bar(values[0] ?? null)).toEqual({
    left: 50,
    width: 50,
    negative: false,
  });
  expect(chart.bar(values[1] ?? null)).toEqual({
    left: 0,
    width: 50,
    negative: true,
  });
  expect(chart.bar(null)).toBeNull();
  expect(chart.bar("0")?.width).toBe(0);
  expect(formatMetric(values[0] ?? null, "BRL_MINOR")).toBe(
    "R$ 9.000.000.000.000.000,01",
  );
  expect(percentageGeometry(null)).toBeNull();
  expect(percentageGeometry("33.33")).toBe(33.33);
});
test("charts separate financial flows from balance subsets and do not replace fee coverage nulls", () => {
  const charts = dashboardCharts([
    metric("MC-004", "-100"),
    metric("MC-005", null),
    metric("MC-006", "300"),
    metric("MC-007", "200"),
  ]);
  expect(
    charts.find((c) => c.id === "financial-flow")?.entries.map((e) => e.value),
  ).toEqual(["-100", null]);
  expect(
    charts
      .find((c) => c.id === "financial-balance")
      ?.entries.map((e) => e.value),
  ).toEqual(["300", "200"]);
  const textile = dashboardCharts([
    metric("MC-041", null, {}, [
      { unit: "UN", ready: "2" },
      { unit: "KG", ready: "3" },
    ]),
  ]);
  expect(textile).toHaveLength(2);
  expect(textile.map((c) => c.entries.length)).toEqual([1, 1]);
  expect(
    dashboardCharts([
      metric("MC-041", null, {}, [{ unit: "metro quadrado", ready: "2" }]),
    ])[0]?.id,
  ).not.toMatch(/\s/u);
  const losses = dashboardCharts([
    metric("MC-039", null, {}, [
      {
        item_id: "item-001",
        operation_id: "cutting-01",
        unit: "UN",
        total: "2",
      },
      {
        item_id: "item-001",
        operation_id: "sewing-02",
        unit: "UN",
        total: "1",
      },
    ]),
  ]);
  expect(losses[0]?.entries.map((e) => e.label)).toEqual([
    "Item item-001 · Etapa cutting-",
    "Item item-001 · Etapa sewing-0",
  ]);
  expect(losses[0]?.note).toContain("item e sua etapa");
});
