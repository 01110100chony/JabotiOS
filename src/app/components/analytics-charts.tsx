import type { Metric } from "@/server/analytics/model";
import { formatMetric } from "@/server/analytics/presentation";
import {
  chartGeometry,
  dashboardCharts,
  percentageGeometry,
  type ChartData,
} from "./analytics-chart-data";

function BarChart({ chart }: { chart: ChartData }) {
  const geometry = chartGeometry(chart.entries.map((entry) => entry.value));
  return (
    <figure
      className="dashboard-chart workspace-card"
      aria-labelledby={`chart-${chart.id}`}
    >
      <figcaption>
        <p className="eyebrow">Leitura visual</p>
        <h2 id={`chart-${chart.id}`}>{chart.title}</h2>
        <p className="supporting-copy">{chart.note}</p>
      </figcaption>
      {chart.entries.length ? (
        <ul className="chart-bars">
          {chart.entries.map((entry, i) => {
            const bar = geometry.bar(entry.value);
            return (
              <li key={`${entry.label}:${i}`}>
                <div className="chart-bar-label">
                  <span>{entry.label}</span>
                  <strong>{formatMetric(entry.value, chart.unit)}</strong>
                </div>
                <div
                  className={`chart-track ${bar === null ? "chart-no-base" : ""}`}
                  aria-hidden="true"
                >
                  <span
                    className="chart-zero"
                    style={{ left: `${geometry.zero}%` }}
                  />
                  {bar ? (
                    <span
                      className={`chart-bar ${bar.negative ? "chart-negative" : ""}`}
                      style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                    />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="chart-empty">
          Ainda não há registros para desenhar este gráfico no período.
        </p>
      )}
      <p className="chart-footnote">
        Escala própria deste gráfico · valores exatos nas legendas
      </p>
    </figure>
  );
}
export function AnalyticsCharts({ metrics }: { metrics: readonly Metric[] }) {
  const charts = dashboardCharts(metrics),
    rates = metrics.filter((m) => m.unit === "PERCENT");
  if (!charts.length && !rates.length) return null;
  return (
    <section
      className="dashboard-visuals"
      aria-label="Gráficos dos indicadores"
    >
      <div className="dashboard-charts-grid">
        {charts.map((chart) => (
          <BarChart key={chart.id} chart={chart} />
        ))}
        {rates.map((metric) => {
          const progress = percentageGeometry(metric.value);
          return (
            <figure
              className="dashboard-chart rate-chart workspace-card"
              key={metric.id}
              aria-labelledby={`chart-${metric.id}`}
            >
              <figcaption>
                <p className="eyebrow">Taxa da coorte</p>
                <h2 id={`chart-${metric.id}`}>{metric.label}</h2>
                <p className="supporting-copy">{metric.basis}</p>
              </figcaption>
              <div className="rate-visual">
                <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
                  <circle className="rate-track" cx="60" cy="60" r="49" />
                  <circle
                    className="rate-progress"
                    cx="60"
                    cy="60"
                    r="49"
                    pathLength="100"
                    strokeDasharray={`${progress ?? 0} 100`}
                    transform="rotate(-90 60 60)"
                  />
                </svg>
                <strong>{formatMetric(metric.value, metric.unit)}</strong>
              </div>
              {progress === null ? (
                <p className="chart-footnote">
                  Sem denominador: nenhuma taxa foi presumida.
                </p>
              ) : (
                <p className="chart-footnote">
                  Mesma coorte e denominador do indicador abaixo.
                </p>
              )}
            </figure>
          );
        })}
      </div>
    </section>
  );
}
