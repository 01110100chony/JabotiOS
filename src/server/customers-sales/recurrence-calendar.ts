export type IntervalUnit = "DAY" | "WEEK" | "MONTH";
export function recurrenceDate(value: string): string {
  if (
    !/^\d{4}-\d{2}-\d{2}$/u.test(value) ||
    value < "0001-01-01" ||
    !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
  )
    throw Error("INVALID_RECURRENCE_DATE");
  return value;
}
export function addCivilDays(value: string, days: number): string {
  const d = new Date(`${recurrenceDate(value)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return recurrenceDate(d.toISOString().slice(0, 10));
}
export function nominalDates(input: {
  anchorDate: string;
  intervalUnit: IntervalUnit;
  intervalCount: number;
  from: string;
  through: string;
}): string[] {
  const anchor = recurrenceDate(input.anchorDate),
    from = recurrenceDate(input.from),
    through = recurrenceDate(input.through),
    count = input.intervalCount;
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > 2147483647 ||
    !["DAY", "WEEK", "MONTH"].includes(input.intervalUnit)
  )
    throw Error("INVALID_RECURRENCE_INTERVAL");
  if (from > through || anchor > through) return [];
  const start = new Date(`${anchor}T00:00:00Z`),
    lower = new Date(`${from}T00:00:00Z`);
  let index: number;
  const step = count * (input.intervalUnit === "WEEK" ? 7 : 1);
  if (input.intervalUnit === "MONTH")
    index = Math.max(
      0,
      Math.floor(
        ((lower.getUTCFullYear() - start.getUTCFullYear()) * 12 +
          lower.getUTCMonth() -
          start.getUTCMonth()) /
          count,
      ),
    );
  else
    index = Math.max(
      0,
      Math.ceil((lower.getTime() - start.getTime()) / 86400000 / step),
    );
  const result: string[] = [];
  for (; ; index++) {
    let date: string;
    if (input.intervalUnit === "MONTH") {
      const month = start.getUTCMonth() + index * count,
        year = start.getUTCFullYear() + Math.floor(month / 12);
      if (year > 9999) break;
      const d = new Date(start);
      d.setUTCDate(1);
      d.setUTCFullYear(year, month % 12, 1);
      const last = new Date(d);
      last.setUTCMonth(last.getUTCMonth() + 1, 0);
      d.setUTCDate(Math.min(start.getUTCDate(), last.getUTCDate()));
      date = d.toISOString().slice(0, 10);
    } else {
      const milliseconds = start.getTime() + index * step * 86400000;
      if (milliseconds > Date.parse("9999-12-31T00:00:00Z")) break;
      date = new Date(milliseconds).toISOString().slice(0, 10);
    }
    if (date > through) break;
    if (date >= from) result.push(date);
    if (result.length > 1000) throw Error("RECURRENCE_GENERATION_LIMIT");
  }
  return result;
}
