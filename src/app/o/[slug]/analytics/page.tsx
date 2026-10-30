import Link from "next/link";
import { redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  analyticsReport,
  reportOptions,
  type AnalyticsReport,
} from "@/server/analytics/report";
import {
  detailLabels,
  formatMetric,
  groupLabels,
} from "@/server/analytics/presentation";
import type { Detail, Metric } from "@/server/analytics/model";
import { AnalyticsCharts } from "@/app/components/analytics-charts";
export const dynamic = "force-dynamic";
const numericDetails = new Set([
  "input",
  "good",
  "loss",
  "pending",
  "unclassified",
  "wip",
  "original",
  "agreed",
  "processing_loss",
  "final_loss",
  "total",
  "passes",
  "ready",
  "final_good",
  "delivered",
  "amount",
  "last_service",
  "seconds",
]);
const moneyComponents = new Set([
  "principal",
  "debits",
  "credits",
  "cancellations",
  "nonmonetary_correction_bridge",
  "refund",
  "chargeback",
  "other",
  "gross_reversals",
  "restorations",
  "known_fee",
  "coverage_amount",
  "cohort_amount",
  "known_subtotal",
  "gross_writeoff",
  "reversals",
  "total_minor",
  "unattributed",
  "nonrecurrence",
  "unallocated",
  "net_principal",
]);
function Breakdown({
  rows,
  unit,
}: {
  rows: readonly Detail[];
  unit: Metric["unit"];
}) {
  return (
    <ul className="analytics-breakdown">
      {rows.map((row, i) => (
        <li key={i}>
          <strong>
            {row.label ?? `Item ${i + 1}`}
            {row.unit ? ` · ${row.unit}` : ""}
            {row.component === "operation_good"
              ? " · Saída boa da etapa"
              : row.component === "final_good"
                ? " · Produção final boa"
                : row.component === "pending"
                  ? " · Pendência atual"
                  : row.component === "passes"
                    ? " · Passagens no período"
                    : ""}
            {row.operation_label ? ` · ${row.operation_label}` : ""}
          </strong>
          <dl>
            {Object.entries(row)
              .filter(([key]) => numericDetails.has(key))
              .map(([key, value]) => (
                <div key={key}>
                  <dt>{detailLabels[key] ?? key}</dt>
                  <dd>
                    {key === "amount" && unit === "BRL_MINOR"
                      ? formatMetric(value, "BRL_MINOR")
                      : (value ?? "Sem base")}
                  </dd>
                </div>
              ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}
function Card({ m }: { m: Metric }) {
  return (
    <article className="metric-card analytics-card">
      <span>{m.label}</span>
      <strong>
        {m.id === "MC-036"
          ? `${m.components.orders_wip ?? "0"} ordens`
          : formatMetric(m.value, m.unit)}
      </strong>
      <small>{m.basis}</small>
      {m.rows.length || Object.keys(m.components).length ? (
        <details>
          <summary>Ver composição</summary>
          <dl className="analytics-components">
            {Object.entries(m.components).map(([key, value]) => (
              <div key={key}>
                <dt>{detailLabels[key] ?? key}</dt>
                <dd>
                  {value !== null && moneyComponents.has(key)
                    ? formatMetric(value, "BRL_MINOR")
                    : (value ?? "Sem base")}
                </dd>
              </div>
            ))}
          </dl>
          {m.rows.length ? <Breakdown rows={m.rows} unit={m.unit} /> : null}
        </details>
      ) : null}
    </article>
  );
}
export default async function AnalyticsPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const { slug } = await params,
    session = await requireVerifiedSession().catch(() => null);
  if (!session)
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/analytics`)}`);
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  const query = await searchParams,
    worker = org.role === "WORKER";
  let report: AnalyticsReport | undefined, error: string | undefined;
  try {
    report = await analyticsReport(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      ...reportOptions(query),
    });
  } catch (e) {
    if (
      e instanceof Error &&
      [
        "INVALID_ANALYTICS_PARAMETERS",
        "INVALID_RECURRENCE_DATE",
        "ANALYTICS_CURRENT_SNAPSHOT_REQUIRED",
        "FORBIDDEN",
      ].includes(e.message)
    )
      error = e.message;
    else throw e;
  }
  const base = `/o/${slug}/analytics`,
    selected = typeof query.group === "string" ? query.group : "pilot";
  const links = worker
    ? ["pilot", "field", "textile"]
    : [
        "pilot",
        "finance",
        "commercial",
        "field",
        "customers",
        "recurrence",
        "textile",
      ];
  function href(group: string) {
    const p = new URLSearchParams();
    p.set("group", group);
    for (const key of ["start", "end", "z"]) {
      const value = query[key];
      if (typeof value === "string") p.set(key, value);
    }
    return `${base}?${p}`;
  }
  const exportQuery = new URLSearchParams();
  for (const [key, v] of Object.entries(query))
    if (typeof v === "string") exportQuery.set(key, v);
  return (
    <main className="app-shell analytics-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">
            {worker ? "Seu trabalho atribuído" : "Um olhar para o piloto"}
          </p>
          <h1>{worker ? "Meus indicadores" : "Indicadores"}</h1>
          <p className="supporting-copy">
            {worker
              ? "Somente serviços, visitas e operações disponíveis para você."
              : "Poucos números para decidir o próximo passo. Abra os detalhes quando precisar."}
          </p>
        </div>
      </header>
      <nav className="analytics-tabs" aria-label="Grupos de indicadores">
        {links.map((group) => (
          <Link
            key={group}
            href={href(group)}
            aria-current={selected === group ? "page" : undefined}
          >
            {Object.hasOwn(groupLabels, group)
              ? Object.entries(groupLabels).find(([key]) => key === group)?.[1]
              : group}
          </Link>
        ))}
      </nav>
      <form className="analytics-filters" method="get">
        <input type="hidden" name="group" value={selected} />
        <label>
          Início (inclusive)
          <input
            type="date"
            name="start"
            required
            defaultValue={
              report?.parameters.start ??
              (typeof query.start === "string" ? query.start : "")
            }
          />
        </label>
        <label>
          Fim (não incluído)
          <input
            type="date"
            name="end"
            required
            defaultValue={
              report?.parameters.end ??
              (typeof query.end === "string" ? query.end : "")
            }
          />
        </label>
        <button className="button" type="submit">
          Aplicar período
        </button>
      </form>
      {error ? (
        <p className="error-message" role="alert">
          {error === "FORBIDDEN"
            ? "Este grupo de indicadores não está disponível no seu escopo."
            : error === "ANALYTICS_CURRENT_SNAPSHOT_REQUIRED"
              ? "Este grupo mostra a situação atual. Use o grupo financeiro para cortes históricos de conhecimento."
              : "Confira as datas e os parâmetros. Escolha um período de até 366 dias."}
        </p>
      ) : null}
      {report ? (
        <>
          <p className="analytics-context">
            {report.parameters.start.split("-").reverse().join("/")} até{" "}
            {report.parameters.end.split("-").reverse().join("/")} (fim não
            incluído) · {report.parameters.timezone}
            <br />
            Saldos em{" "}
            {new Intl.DateTimeFormat("pt-BR", {
              dateStyle: "short",
              timeStyle: "short",
              timeZone: report.parameters.timezone,
            }).format(new Date(report.parameters.snapshotAt))}
            . Situação operacional atual.{" "}
            {report.parameters.scope === "ASSIGNED"
              ? "Seu escopo atribuído."
              : "Escopo da organização."}
          </p>
          <section
            className="overview-metrics analytics-metrics"
            aria-label="Indicadores selecionados"
          >
            {report.metrics.map((m) => (
              <Card key={m.id} m={m} />
            ))}
          </section>
          <AnalyticsCharts metrics={report.metrics} />
          <footer className="analytics-footer">
            <a
              className="button button-outline"
              href={`${base}/export?${exportQuery}`}
            >
              Exportar esta seleção em CSV
            </a>
            <p>
              O arquivo inclui período, fuso, cortes, escopo e composição.
              Recebimento é fluxo; a receber é saldo. Quantidades de itens e
              unidades diferentes permanecem separadas.
            </p>
          </footer>
        </>
      ) : null}
    </main>
  );
}
