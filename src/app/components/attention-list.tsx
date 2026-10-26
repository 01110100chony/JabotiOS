import Link from "next/link";
import { recordLink } from "../navigation-context";
import type {
  AttentionGroup,
  AttentionKind,
  AttentionRow,
} from "@/server/execution/attention-queries";

export const attentionLabels: Record<
  AttentionKind,
  { title: string; date: string; action: string }
> = {
  recurrence: {
    title: "Recorrências para tratar",
    date: "Data de tratamento",
    action: "Tratar ocorrência",
  },
  acceptance: {
    title: "Aceites para encaminhar",
    date: "Aceito em",
    action: "Encaminhar orçamento",
  },
  field: {
    title: "Serviços para conferir",
    date: "Último encerramento ou início sem visita",
    action: "Conferir serviço",
  },
  partial: {
    title: "Entregas parciais para acompanhar",
    date: "Última entrega",
    action: "Conferir entrega",
  },
  checklist: {
    title: "Meu checklist para continuar",
    date: "Início do trabalho",
    action: "Continuar checklist",
  },
  rework: {
    title: "Meu retrabalho para tratar",
    date: "Início da etapa",
    action: "Abrir minha etapa",
  },
};
function destination(base: string, kind: AttentionKind, row: AttentionRow) {
  switch (kind) {
    case "recurrence":
      return `${base}/recurrence?occurrence=${row.aggregate_id}#occurrence-${row.id}`;
    case "acceptance":
      return `${base}/quotes/${row.aggregate_id}#quote-conversion`;
    case "field":
      return `${base}/jobs/${row.aggregate_id}#readiness`;
    case "partial":
      return `${base}/orders/${row.aggregate_id}`;
    case "checklist":
      return `${base}/jobs/${row.aggregate_id}#${row.focus_id ?? "checklist-title"}`;
    case "rework":
      return `${base}/orders/${row.aggregate_id}#operation-${row.focus_id}`;
  }
}
export function AttentionList({
  group,
  base,
  timezone,
  preview = false,
  from,
}: {
  group: AttentionGroup;
  base: string;
  timezone: string;
  preview?: boolean;
  from?: string;
}) {
  const labels = attentionLabels[group.kind];
  return (
    <section
      className="attention-group"
      aria-labelledby={`attention-${group.kind}`}
    >
      <div className="section-heading">
        <h2 id={`attention-${group.kind}`}>{labels.title}</h2>
        {preview && group.hasMore ? (
          <Link href={`${base}/attention?type=${group.kind}`}>Ver todas</Link>
        ) : null}
      </div>
      {group.items.length ? (
        <ul className="attention-list">
          {group.items.map((row) => (
            <li key={row.id}>
              <div className="attention-context">
                <p className="eyebrow">{row.customer_name}</p>
                <h3>
                  {row.reference} · {row.title}
                </h3>
                <p>{row.reason}</p>
                <p className="attention-date">
                  {labels.date}:{" "}
                  {row.display_date ??
                    new Date(row.sort_at).toLocaleString("pt-BR", {
                      timeZone: timezone,
                    })}
                </p>
              </div>
              <Link
                className="button button-outline"
                href={recordLink(
                  destination(base, group.kind, row),
                  from ?? base,
                  base,
                )}
              >
                {labels.action}
                <span className="sr-only">
                  {" "}
                  · {row.customer_name} · {row.reference}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="supporting-copy">
          Nenhuma situação atende a este critério no seu acesso.
        </p>
      )}
      {preview && group.hasMore ? (
        <p className="attention-limit">
          Mostrando as três primeiras situações deste grupo.{" "}
          <Link href={`${base}/attention?type=${group.kind}`}>
            Continuar pela lista completa
          </Link>
          .
        </p>
      ) : null}
    </section>
  );
}
