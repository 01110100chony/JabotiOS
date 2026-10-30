import type { Metric, MetricId, MetricUnit } from "@/server/analytics/model";
import { decimalUnits } from "@/server/analytics/presentation";
export type ChartEntry = Readonly<{ label: string; value: string | null }>;
export type ChartData = Readonly<{
  id: string;
  title: string;
  note: string;
  unit: MetricUnit;
  entries: readonly ChartEntry[];
}>;

/** Convert only a bounded geometric ratio to Number; financial values stay exact. */
export function chartGeometry(values: readonly (string | null)[]) {
  const numbers = values
    .filter((v): v is string => v !== null)
    .map(decimalUnits);
  const min = numbers.reduce((a, b) => (b < a ? b : a), 0n);
  const max = numbers.reduce((a, b) => (b > a ? b : a), 0n);
  const range = max - min;
  const position = (value: bigint) =>
    range === 0n ? 0 : Number(((value - min) * 10000n) / range) / 100;
  const zero = position(0n);
  return {
    zero,
    bar(value: string | null) {
      if (value === null) return null;
      const n = decimalUnits(value),
        end = position(n);
      return {
        left: Math.min(zero, end),
        width: Math.abs(end - zero),
        negative: n < 0n,
      };
    },
  };
}
export function percentageGeometry(value: string | null): number | null {
  if (value === null) return null;
  const n = decimalUnits(value);
  return Number(n < 0n ? 0n : n > 100000000n ? 100000000n : n) / 1000000;
}
export function dashboardCharts(metrics: readonly Metric[]): ChartData[] {
  const charts: ChartData[] = [];
  function group(
    id: string,
    title: string,
    note: string,
    ids: readonly MetricId[],
    unit: MetricUnit,
  ) {
    const selected = metrics.filter((m) => ids.includes(m.id));
    if (selected.length)
      charts.push({
        id,
        title,
        note,
        unit,
        entries: selected.map((m) => ({ label: m.label, value: m.value })),
      });
  }
  group(
    "financial-flow",
    "Movimento financeiro",
    "Fluxos do período selecionado. Leituras independentes; valores negativos são preservados.",
    ["MC-001", "MC-002", "MC-003", "MC-004", "MC-005", "MC-008"],
    "BRL_MINOR",
  );
  group(
    "financial-balance",
    "Posição a receber",
    "Saldos na data de corte. O vencido já faz parte do saldo a receber; as barras não devem ser somadas.",
    ["MC-006", "MC-007"],
    "BRL_MINOR",
  );
  group(
    "current-work",
    "Situação da operação",
    "Cada barra representa seu próprio indicador atual, no escopo do seu acesso.",
    ["MC-016", "MC-018", "MC-031"],
    "COUNT",
  );
  group(
    "work-period",
    "Atividade no período",
    "Indicadores independentes de serviços, visitas ou ocorrências; não representam uma soma de trabalhos.",
    ["MC-017", "MC-019", "MC-020", "MC-021", "MC-022", "MC-032", "MC-033"],
    "COUNT",
  );
  group(
    "commercial-events",
    "Movimento comercial",
    "Eventos com suas próprias datas e coortes. Esta comparação não é um funil nem uma taxa de conversão.",
    ["MC-009", "MC-010", "MC-011", "MC-012"],
    "COUNT",
  );
  for (const m of metrics) {
    if (m.id === "MC-024" || m.id === "MC-027" || m.id === "MC-028") {
      const key = m.id === "MC-024" ? "seconds" : "amount";
      const entries = m.rows
        .map((row, i) => ({
          label: row.label ?? `Registro ${i + 1}`,
          value: row[key] ?? null,
        }))
        .sort((a, b) => {
          const absolute = (v: string | null) => {
            const n = v === null ? 0n : decimalUnits(v);
            return n < 0n ? -n : n;
          };
          const x = absolute(a.value),
            y = absolute(b.value);
          return x > y ? -1 : x < y ? 1 : 0;
        });
      charts.push({
        id: m.id,
        title: m.label,
        note: `${m.basis}. Até 10 registros por magnitude; composição completa nos indicadores abaixo.`,
        unit: m.unit,
        entries: entries.slice(0, 10),
      });
    }
    if (m.id === "MC-035")
      charts.push({
        id: m.id,
        title: "Distribuição do principal líquido",
        note: "Posição no corte. Origem recorrente, outras origens e não alocado permanecem distintos.",
        unit: "BRL_MINOR",
        entries: [
          { label: "Origem recorrente", value: m.value },
          {
            label: "Outras origens",
            value: m.components.nonrecurrence ?? null,
          },
          { label: "Não alocado", value: m.components.unallocated ?? null },
        ],
      });
    if (["MC-039", "MC-041", "MC-042"].includes(m.id)) {
      const key =
        m.id === "MC-039" ? "total" : m.id === "MC-041" ? "ready" : "delivered";
      const units = new Set(
        m.rows.map((r) => r.unit).filter((v): v is string => Boolean(v)),
      );
      for (const unit of units)
        charts.push({
          id: `${m.id}-${encodeURIComponent(unit)}`,
          title: `${m.label} · ${unit}`,
          note: `${m.basis}. Cada barra corresponde a ${m.id === "MC-039" ? "um item e sua etapa" : "um item"}, sem somar unidades ou saídas de etapas. Até 10 registros.`,
          unit: "QUANTITY",
          entries: m.rows
            .map((r, i) => ({
              label:
                r.label ??
                (r.item_id
                  ? `Item ${r.item_id.slice(0, 8)}${m.id === "MC-039" && r.operation_id ? ` · Etapa ${r.operation_id.slice(0, 8)}` : ""}`
                  : `Registro ${i + 1}`),
              value: r[key] ?? null,
              unit: r.unit,
            }))
            .filter((r) => r.unit === unit)
            .slice(0, 10),
        });
    }
  }
  return charts;
}
