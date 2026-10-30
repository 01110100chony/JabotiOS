export function calendarDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value))
    throw Error("INVALID_CALENDAR_DATE");
  const date = new Date(`${value}T12:00:00Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value ||
    value < "2000-01-01" ||
    value > "9999-01-01"
  )
    throw Error("INVALID_CALENDAR_DATE");
  return value;
}
export function calendarDayOffset(day: string, offset: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function calendarMonth(day: string) {
  calendarDate(day);
  const start = `${day.slice(0, 7)}-01`,
    date = new Date(`${start}T12:00:00Z`);
  const endDate = new Date(date),
    previous = new Date(date);
  endDate.setUTCMonth(endDate.getUTCMonth() + 1);
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  const end = endDate.toISOString().slice(0, 10),
    firstCell = calendarDayOffset(start, -date.getUTCDay());
  return {
    start,
    end,
    previous: previous.toISOString().slice(0, 10),
    next: end,
    label: new Intl.DateTimeFormat("pt-BR", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(date),
    days: Array.from({ length: 42 }, (_, i) => calendarDayOffset(firstCell, i)),
  };
}
export function calendarDayLabel(day: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
}
export function overlapsDay(
  start: string,
  end: string,
  from: string,
  until: string,
): boolean {
  return (
    Date.parse(start) < Date.parse(until) && Date.parse(end) > Date.parse(from)
  );
}
