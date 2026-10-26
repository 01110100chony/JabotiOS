import Link from "next/link";
import type {
  CustomerContext,
  CustomerHistoryFilter,
  CustomerRecord,
} from "@/server/customers-sales/customer-context";
import { formatMoneyMinor } from "@/server/finance/money";
import { recordLink } from "../navigation-context";
import { fieldStatusLabel } from "./field-controls";
import { textileStatus } from "./textile-controls";
import { quoteStatusLabel } from "./quote-presentation";

const filters: Record<CustomerHistoryFilter, string> = {
  all: "Todos os registros",
  field: "Serviços de campo",
  textile: "Ordens têxteis",
  requests: "Demandas",
  quotes: "Orçamentos e revisões",
  finance: "Obrigações financeiras",
  recurrence: "Ocorrências de recorrência",
  "active-field": "Serviços de campo em andamento",
  "active-textile": "Ordens têxteis em andamento",
  completed: "Conclusões operacionais",
  returns: "Retornos técnicos",
  sent: "Orçamentos aguardando resposta",
  accepted: "Aceites sem conversão",
  drafts: "Rascunhos atuais",
  outstanding: "Obrigações com saldo aberto",
  due: "Recorrências para tratar",
};
const types: Record<CustomerRecord["kind"], string> = {
  job: "Serviço de campo",
  order: "Ordem têxtil",
  request: "Demanda",
  quote: "Orçamento",
  receivable: "Obrigação financeira",
  recurrence: "Recorrência",
};
function status(r: CustomerRecord) {
  if (r.kind === "job") return fieldStatusLabel(r.status);
  if (r.kind === "order") return textileStatus(r.status);
  if (r.kind === "quote") return quoteStatusLabel(r.status);
  if (r.kind === "receivable" && r.status === "OPEN") return "Em aberto";
  if (r.kind === "recurrence" && r.status === "DUE") return "Pendente";
  const labels: Record<string, string> = {
    OPEN: "Nova",
    QUALIFIED: "Qualificada",
    CONVERTED: "Convertida",
    CLOSED: "Encerrada",
    DUE: "A tratar",
    SNOOZED: "Adiada",
    DISMISSED: "Dispensada",
    OUTSTANDING: "Em aberto",
    PARTIALLY_PAID: "Parcialmente recebida",
    PAID: "Quitada",
    SETTLED: "Quitada",
    CANCELLED: "Cancelada",
    WRITTEN_OFF: "Baixada",
  };
  return labels[r.status] ?? "Situação registrada";
}
function civil(value: string) {
  return value.split("-").reverse().join("/");
}
function destination(r: CustomerRecord, base: string) {
  if (r.kind === "request")
    return `${base}/intake?request=${r.id}#request-${r.id}`;
  if (r.kind === "recurrence")
    return `${base}/recurrence?occurrence=${r.id}#occurrence-${r.id}`;
  return `${base}/${{ job: "jobs", order: "orders", quote: "quotes", receivable: "receivables" }[r.kind]}/${r.id}`;
}
function Records({
  rows,
  base,
  current,
  timezone,
}: {
  rows: CustomerRecord[];
  base: string;
  current: string;
  timezone: string;
}) {
  return (
    <ul className="customer-records">
      {rows.map((r) => (
        <li key={`${r.kind}:${r.id}`}>
          <div>
            <p className="eyebrow">
              {types[r.kind]}
              {r.reference ? ` · ${r.reference}` : ""}
            </p>
            <strong>{r.title}</strong>
            <p>{status(r)}</p>
          </div>
          <p>
            {r.date_label}:{" "}
            {new Date(r.at).toLocaleString("pt-BR", {
              timeZone: r.timezone ?? timezone,
            })}
          </p>
          {r.civil_date ? (
            <p>
              {r.kind === "receivable" ? "Vencimento" : "Tratamento previsto"}:{" "}
              {civil(r.civil_date)} · {r.timezone}
              {r.overdue
                ? " · Data ultrapassada"
                : r.kind === "recurrence" && r.relevant === "due"
                  ? " · Para tratar hoje"
                  : ""}
            </p>
          ) : null}
          {r.amount_minor !== null ? (
            <p>
              {r.kind === "receivable"
                ? "Saldo ainda em aberto"
                : "Valor desta revisão"}
              : <strong>R$ {formatMoneyMinor(r.amount_minor)}</strong> · BRL
            </p>
          ) : null}
          {r.previous_job_id ? (
            <p>
              Retorno técnico de{" "}
              <Link
                href={recordLink(
                  `${base}/jobs/${r.previous_job_id}`,
                  current,
                  base,
                )}
              >
                {r.previous_reference ?? "serviço anterior"}
              </Link>
            </p>
          ) : null}
          {r.kind === "receivable" ? (
            <p>
              Origem:{" "}
              {r.origin_id &&
              r.origin_kind &&
              ["QUOTE", "JOB", "PRODUCTION_ORDER"].includes(r.origin_kind) ? (
                <Link
                  href={recordLink(
                    `${base}/${r.origin_kind === "QUOTE" ? "quotes" : r.origin_kind === "JOB" ? "jobs" : "orders"}/${r.origin_id}`,
                    current,
                    base,
                  )}
                >
                  {r.origin_kind === "QUOTE"
                    ? "Orçamento aceito"
                    : r.origin_kind === "JOB"
                      ? "Serviço de campo"
                      : "Ordem têxtil"}
                </Link>
              ) : (
                "Emissão manual"
              )}
              . Saldo considera os ajustes e recebimentos alocados registrados.
            </p>
          ) : null}
          <Link
            className="record-link"
            href={recordLink(destination(r, base), current, base)}
          >
            Abrir {types[r.kind].toLocaleLowerCase("pt-BR")}
          </Link>
        </li>
      ))}
    </ul>
  );
}
export function CustomerMemory({
  context: c,
  base,
  current,
  timezone,
  customerId,
  returnTo,
}: {
  context: CustomerContext;
  base: string;
  current: string;
  timezone: string;
  customerId: string;
  returnTo?: string | undefined;
}) {
  const historyUrl = (filter: CustomerHistoryFilter, after?: string) => {
    const p = new URLSearchParams({ historyType: filter });
    if (after) p.set("historyAfter", after);
    return recordLink(
      `${base}/customers/${customerId}?${p}#customer-history`,
      returnTo,
      base,
    );
  };
  const list = (rows: CustomerRecord[]) => (
    <Records rows={rows} base={base} current={current} timezone={timezone} />
  );
  const preview = (
    title: string,
    rows: CustomerRecord[],
    filter: CustomerHistoryFilter,
    empty: string,
  ) => (
    <div className="customer-memory-group">
      <h3>{title}</h3>
      {rows.length ? list(rows.slice(0, 5)) : <p>{empty}</p>}
      {rows.length > 5 ? (
        <Link className="record-link" href={historyUrl(filter)}>
          Ver todos: {title.toLocaleLowerCase("pt-BR")}
        </Link>
      ) : null}
    </div>
  );
  return (
    <div className="customer-memory">
      <section aria-labelledby="customer-recent-title">
        <h2 id="customer-recent-title">Últimas conclusões</h2>
        <p>
          Até três conclusões, da mais recente para a anterior. Conta a
          conclusão do serviço de campo ou o encerramento integral da entrega
          têxtil.
        </p>
        {c.recent.length ? (
          list(c.recent)
        ) : (
          <p>
            Ainda não há serviço concluído ou ordem com entrega encerrada para
            este cliente.
          </p>
        )}
        <Link className="record-link" href={historyUrl("completed")}>
          Consultar todas as conclusões
        </Link>
      </section>
      <section aria-labelledby="customer-work-title">
        <h2 id="customer-work-title">Trabalho em andamento e retornos</h2>
        <p>
          Preparação e execução aparecem com suas situações próprias. Entrega e
          recebimento são acompanhados separadamente.
        </p>
        {preview(
          "Serviços de campo em andamento",
          c.activeField,
          "active-field",
          "Nenhum serviço de campo em andamento.",
        )}
        {preview(
          "Ordens têxteis em andamento",
          c.activeTextile,
          "active-textile",
          "Nenhuma ordem têxtil em andamento.",
        )}
        {preview(
          "Retornos técnicos",
          c.returns,
          "returns",
          "Nenhum retorno técnico registrado.",
        )}
      </section>
      <section aria-labelledby="customer-quotes-title">
        <h2 id="customer-quotes-title">Negociações relevantes</h2>
        <p>
          Aguardando resposta mostra apenas revisões enviadas ainda válidas e
          elegíveis. Rascunhos atuais e aceites sem conversão têm
          encaminhamentos próprios.
        </p>
        {preview(
          "Aceitos, sem conversão",
          c.accepted,
          "accepted",
          "Nenhum aceite aguardando conversão.",
        )}
        {preview(
          "Aguardando resposta",
          c.sent,
          "sent",
          "Nenhuma revisão enviada ainda elegível para resposta.",
        )}
        {preview(
          "Rascunhos atuais",
          c.drafts,
          "drafts",
          "Nenhum rascunho atual.",
        )}
        <Link className="record-link" href={historyUrl("quotes")}>
          Consultar orçamentos e revisões anteriores
        </Link>
      </section>
      <section aria-labelledby="customer-finance-title">
        <h2 id="customer-finance-title">Compromissos financeiros em aberto</h2>
        <p>
          Obrigações emitidas com saldo positivo. Uma conclusão operacional não
          cria uma obrigação automaticamente. A data de vencimento usa{" "}
          {timezone}; vencimento hoje ainda não é atraso.
        </p>
        {c.outstanding.length ? (
          list(c.outstanding.slice(0, 5))
        ) : (
          <p>Nenhuma obrigação emitida com saldo em aberto.</p>
        )}
        {c.outstanding.length > 5 ? (
          <Link className="record-link" href={historyUrl("outstanding")}>
            Ver todas as obrigações em aberto deste cliente
          </Link>
        ) : null}
      </section>
      <section aria-labelledby="customer-recurrence-title">
        <h2 id="customer-recurrence-title">Recorrências registradas</h2>
        <h3>Próxima ocorrência existente</h3>
        <p>
          A primeira data futura entre ocorrências pendentes já registradas,
          considerando o fuso de cada ocorrência. Esta consulta não cria
          previsões.
        </p>
        {c.next ? (
          list([c.next])
        ) : (
          <p>Nenhuma ocorrência futura pendente registrada.</p>
        )}
        {preview(
          "Para tratar",
          c.due,
          "due",
          "Nenhuma ocorrência de hoje ou vencida pendente de tratamento.",
        )}
      </section>
      <section id="customer-history" aria-labelledby="customer-history-title">
        <h2 id="customer-history-title">Histórico e registros de origem</h2>
        <p>
          Registros pela data indicada, mais recentes primeiro; empate por tipo
          e identificador. Cada linha abre sua origem. As situações são atuais;
          isto não substitui os detalhes nem representa todas as mudanças de
          situação.
        </p>
        <form
          method="get"
          action={`${base}/customers/${customerId}#customer-history`}
          className="filter-row"
        >
          <label htmlFor="customer-history-filter">Mostrar no histórico</label>
          <select
            id="customer-history-filter"
            name="historyType"
            defaultValue={c.filter}
          >
            {Object.entries(filters).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {returnTo ? (
            <input type="hidden" name="returnTo" value={returnTo} />
          ) : null}
          <button type="submit">Consultar histórico</button>
        </form>
        {c.history.length ? (
          list(c.history)
        ) : (
          <p>Nenhum registro para este filtro.</p>
        )}
        <nav aria-label="Páginas do histórico do cliente">
          <Link className="record-link" href={historyUrl(c.filter)}>
            Início do histórico
          </Link>
          {c.nextCursor ? (
            <Link
              className="record-link"
              href={historyUrl(c.filter, c.nextCursor)}
            >
              Próximos registros do histórico
            </Link>
          ) : null}
        </nav>
      </section>
    </div>
  );
}
