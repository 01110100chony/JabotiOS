import { expect, test } from "vitest";
import {
  brlInput,
  parseCivilInput,
  civilInput,
} from "../../src/app/actions/quote-input";
test("quote UI transports exact BRL minor units without Number coercion or rounding", () => {
  expect(brlInput("1234,56")).toBe("123456");
  expect(brlInput("90000000000000,00")).toBe("9000000000000000");
  for (const value of [
    "1,001",
    "1.234,56",
    "1e3",
    "NaN",
    "-1",
    "90000000000000,01",
  ])
    expect(() => brlInput(value)).toThrow();
});
test("quote civil validity uses organization timezone and rejects nonexistent/ambiguous local clocks", () => {
  expect(parseCivilInput("2026-10-16T09:00", "America/Sao_Paulo")).toBe(
    "2026-10-16T12:00:00.000Z",
  );
  expect(
    civilInput(new Date("2026-10-16T12:00:00.000Z"), "America/Sao_Paulo"),
  ).toBe("2026-10-16T09:00");
  expect(() => parseCivilInput("2026-03-29T01:30", "Europe/London")).toThrow(
    "INVALID_LOCAL_TIME",
  );
  expect(() => parseCivilInput("2026-10-25T01:30", "Europe/London")).toThrow(
    "AMBIGUOUS_LOCAL_TIME",
  );
  expect(() => parseCivilInput("2026-02-31T12:00", "UTC")).toThrow();
});
