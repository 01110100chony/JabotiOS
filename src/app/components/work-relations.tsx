import Link from "next/link";
import type {
  WorkContext,
  WorkRelation,
} from "@/server/execution/work-context";
import { formatMoneyMinor } from "@/server/finance/money";
import { fieldStatusLabel } from "./field-controls";
import { textileStatus } from "./textile-controls";
import { quoteStatusLabel } from "./quote-presentation";
import {
  recordLink,
  recordReturnPath,
  recordReturnLabel,
} from "../navigation-context";

export function RecordBack({
  base,
  returnTo,
  fallback,
  label,
  worker = false,
}: {
  base: string;
  returnTo?: string | undefined;
  fallback: string;
  label: string;
  worker?: boolean;
}) {
  const candidate = recordReturnPath(returnTo, base);
  const back =
    candidate &&
    (!worker ||
      new URL(candidate, "http://navigation.invalid").pathname === base ||
      /^\/(?:jobs|orders|attention)(?:\/|$)/u.test(
        new URL(candidate, "http://navigation.invalid").pathname.slice(
          base.length,
        ),
      ))
      ? candidate
      : null;
  return (
    <Link className="record-back" href={back ?? fallback}>
      {back ? recordReturnLabel(back, base) : label}
    </Link>
  );
}
const titles: Record<WorkRelation["kind"], string> = {
  customer: "Cliente",
  request: "Demanda",
  quote: "Orçamento",
  job: "Serviço de campo",
  order: "Ordem têxtil",
  recurrence: "Recorrência",
};
const labels: Record<string, string> = {
  ACTIVE: "Ativo",
  ARCHIVED: "Arquivado",
  ANONYMIZED: "Anonimizado",
  OPEN: "Nova",
  QUALIFIED: "Qualificada",
  CONVERTED: "Convertida",
  CLOSED: "Encerrada",
  DUE: "A tratar",
  SNOOZED: "Adiada",
  DISMISSED: "Dispensada",
};
function state(r: WorkRelation) {
  if (!r.status) return null;
  if (r.kind === "job") return fieldStatusLabel(r.status);
  if (r.kind === "order") return textileStatus(r.status);
  if (r.kind === "quote") return quoteStatusLabel(r.status);
  return labels[r.status] ?? "Situação registrada";
}
function path(base: string, r: WorkRelation) {
  if (r.kind === "request")
    return `${base}/intake?request=${r.id}#request-${r.id}`;
  if (r.kind === "recurrence")
    return `${base}/recurrence?occurrence=${r.id}#occurrence-${r.id}`;
  const moduleName = {
    customer: "customers",
    quote: "quotes",
    job: "jobs",
    order: "orders",
  }[r.kind];
  return `${base}/${moduleName}/${r.id}`;
}
export function WorkRelations({
  context: c,
  base,
  current,
}: {
  context: WorkContext;
  base: string;
  current: string;
}) {
  return (
    <section
      className="workspace-card work-context"
      aria-labelledby="work-context-title"
    >
      <h2 id="work-context-title">Contexto deste trabalho</h2>
      <ul className="work-relations">
        {c.relations.map((r) => {
          const to = path(base, r),
            same =
              new URL(to, "http://navigation.invalid").pathname ===
              new URL(current, "http://navigation.invalid").pathname;
          return (
            <li key={`${r.kind}:${r.id}`}>
              <span className="eyebrow">{titles[r.kind]}</span>
              <strong>{r.label}</strong>
              <span>
                {state(r)}
                {same ? " · Você está aqui" : ""}
              </span>
              {r.note ? <p>{r.note}</p> : null}
              {!same ? (
                <Link href={recordLink(to, current, base)}>
                  Abrir {titles[r.kind].toLocaleLowerCase("pt-BR")}
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
      {c.origin ? (
        <div className="work-finance">
          <h3>Obrigações emitidas</h3>
          {c.receivables.length ? (
            <ul>
              {c.receivables.map((r) => (
                <li key={r.id}>
                  <Link
                    href={recordLink(
                      `${base}/receivables/${r.id}`,
                      current,
                      base,
                    )}
                  >
                    {r.label}
                  </Link>{" "}
                  · Saldo exigível: R$ {formatMoneyMinor(r.outstanding_minor)} ·{" "}
                  {(
                    {
                      OPEN: "Em aberto",
                      PARTIALLY_PAID: "Parcialmente pago",
                      PAID: "Pago",
                      WRITTEN_OFF: "Liquidado com baixa",
                      CANCELLED: "Cancelado comercialmente",
                    } as Record<string, string>
                  )[r.status] ?? "Situação registrada"}
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {c.origin
                ? "Nenhuma obrigação emitida para este compromisso."
                : "Não há compromisso financeiro aceito vinculado a este registro."}
            </p>
          )}
          {c.moreReceivables && c.origin ? (
            <Link
              href={recordLink(
                `${base}/receivables?originKind=${c.origin.kind}&originId=${c.origin.id}`,
                current,
                base,
              )}
            >
              Ver todas as parcelas deste compromisso
            </Link>
          ) : null}
          <p className="supporting-copy">
            Entrega e recebimento têm situações próprias. Concluir o trabalho
            não emite uma obrigação automaticamente.
          </p>
        </div>
      ) : null}
    </section>
  );
}
