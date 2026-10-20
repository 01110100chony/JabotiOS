import type { AnalyticsReport } from "./report";
function cell(value: string | null): string {
  if (value === null) return '"sem base"';
  // Spreadsheet formula injection protection, preserving exact numeric text.
  const safe =
    /^[\s]*[=+@-]/u.test(value) && !/^-[0-9]+(?:\.[0-9]+)?$/u.test(value)
      ? `'${value}`
      : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function analyticsCsv(report: AnalyticsReport): string {
  const rows: (string | null)[][] = [
    ["jabotiOS", "Relatório operacional"],
    ...Object.entries(report.parameters).map(([k, v]) => [k, v]),
    [
      "contract",
      "label",
      "basis",
      "unit",
      "value",
      "component",
      "dimension",
      "detail",
    ],
  ];
  for (const m of report.metrics) {
    rows.push([m.id, m.label, m.basis, m.unit, m.value, "total", "", ""]);
    for (const [k, v] of Object.entries(m.components))
      rows.push([m.id, m.label, m.basis, m.unit, v, k, "", ""]);
    for (const [i, row] of m.rows.entries())
      for (const [k, v] of Object.entries(row))
        rows.push([
          m.id,
          m.label,
          m.basis,
          m.unit,
          v,
          "detail",
          String(i + 1),
          k,
        ]);
  }
  return (
    "\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n"
  );
}
