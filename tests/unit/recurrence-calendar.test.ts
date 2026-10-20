import { expect, test } from "vitest";
import { nominalDates } from "../../src/server/customers-sales/recurrence-calendar";
test("MONTH clamps to each month's last day, keeps original anchor and leap years without drift", () => {
  expect(
    nominalDates({
      anchorDate: "2028-01-31",
      intervalUnit: "MONTH",
      intervalCount: 1,
      from: "2028-01-01",
      through: "2028-05-31",
    }),
  ).toEqual([
    "2028-01-31",
    "2028-02-29",
    "2028-03-31",
    "2028-04-30",
    "2028-05-31",
  ]);
  expect(
    nominalDates({
      anchorDate: "2027-01-31",
      intervalUnit: "MONTH",
      intervalCount: 2,
      from: "2027-02-01",
      through: "2027-07-31",
    }),
  ).toEqual(["2027-03-31", "2027-05-31", "2027-07-31"]);
});
test("WEEK means seven civil dates across DST changes, half-open cursor and exact cutoff", () => {
  expect(
    nominalDates({
      anchorDate: "2026-03-01",
      intervalUnit: "WEEK",
      intervalCount: 1,
      from: "2026-03-02",
      through: "2026-03-22",
    }),
  ).toEqual(["2026-03-08", "2026-03-15", "2026-03-22"]);
});
test("invalid dates/intervals and unbounded work fail instead of silently rounding", () => {
  for (const anchorDate of ["2027-02-29", "2026-13-01", "0000-01-01"])
    expect(() =>
      nominalDates({
        anchorDate,
        intervalUnit: "DAY",
        intervalCount: 1,
        from: "2026-01-01",
        through: "2026-12-31",
      }),
    ).toThrow();
  for (const intervalCount of [0, -1, 1.5])
    expect(() =>
      nominalDates({
        anchorDate: "2026-01-01",
        intervalUnit: "DAY",
        intervalCount,
        from: "2026-01-01",
        through: "2026-12-31",
      }),
    ).toThrow();
  expect(() =>
    nominalDates({
      anchorDate: "2020-01-01",
      intervalUnit: "DAY",
      intervalCount: 1,
      from: "2020-01-01",
      through: "2026-01-01",
    }),
  ).toThrow("RECURRENCE_GENERATION_LIMIT");
});
