import { RecordBack } from "@/app/components/work-relations";
import { recordLink } from "@/app/navigation-context";
import { CommandForm } from "@/app/components/command-form";
import { OperationKey } from "@/app/components/operation-key";
import { PinReceivableOrigin } from "@/app/components/pin-receivable-origin";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  receivables,
  issueSourceContext,
  customerOutstanding,
} from "@/server/finance/receivable-queries";
import type { ReceivableSource } from "@/server/finance/receivables";
import { formatMoneyMinor } from "@/server/finance/money";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import { issueReceivableAction } from "@/app/actions/finance";
export const dynamic = "force-dynamic";
const reais = (value: string) => `R$ ${formatMoneyMinor(value)}`;
const errors: Record<string, string> = {
  COMMERCIAL_ORIGIN_CONFLICT:
    "Esta parcela já foi emitida com outro valor, vencimento ou descrição.",
  INSTALLMENT_AGREEMENT_REQUIRED:
    "Informe o acordo explícito para emitir outra parcela.",
  INVALID_COMMERCIAL_ORIGIN: "A origem comercial não corresponde ao cliente.",
  IDEMPOTENCY_HASH_MISMATCH:
    "Esta operação já foi enviada com outros dados. Atualize a página.",
  IDEMPOTENCY_CONFLICT:
    "Esta operação já foi enviada com outros dados. Confira o lançamento existente antes de emitir outra obrigação.",
  INVALID_DATE: "Informe uma data válida.",
  INVALID_AMOUNT: "Informe um valor positivo em centavos.",
  COMMAND_FAILED:
    "Não foi possível emitir. Confira os dados e tente novamente.",
};
export default async function ReceivablesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    error?: string;
    returnTo?: string;
    originKind?: string;
    originId?: string;
    issued?: string;
    offset?: string;
    overdue?: string;
    sourceKind?: string;
    sourceId?: string;
    customerQuery?: string;
    customerOffset?: string;
    customerId?: string;
    originKey?: string;
    retryOperation?: string;
  }>;
}) {
  const session = await requireVerifiedSession(),
    { slug } = await params,
    s = await searchParams,
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  const q = { organizationId: org.id, verifiedUserId: session.userId },
    offset = s.offset && /^\d{1,6}$/u.test(s.offset) ? Number(s.offset) : 0,
    customerOffset =
      s.customerOffset && /^\d{1,6}$/u.test(s.customerOffset)
        ? Number(s.customerOffset)
        : 0;
  const source: ReceivableSource =
    s.sourceId &&
    (s.sourceKind === "QUOTE" ||
      s.sourceKind === "JOB" ||
      s.sourceKind === "PRODUCTION_ORDER")
      ? { kind: s.sourceKind, id: s.sourceId }
      : {
          kind: "MANUAL",
          key:
            s.originKey &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
              s.originKey,
            )
              ? s.originKey
              : randomUUID(),
        };
  const operationId =
    s.retryOperation &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      s.retryOperation,
    )
      ? s.retryOperation
      : randomUUID();
  const retryParams =
    source.kind === "MANUAL"
      ? `&originKey=${encodeURIComponent(source.key)}&retryOperation=${operationId}`
      : "";
  const sourceContext =
    source.kind !== "MANUAL"
      ? await issueSourceContext(pool, { ...q, source })
      : null;
  if (source.kind !== "MANUAL" && !sourceContext)
    redirect(`/o/${org.slug}/receivables?error=INVALID_COMMERCIAL_ORIGIN`);
  const [rows, customers] = await Promise.all([
    receivables(pool, {
      ...q,
      limit: 25,
      offset,
      overdueOnly: s.overdue === "1",
      ...(s.customerId ? { customerId: s.customerId } : {}),
      ...(s.originId &&
      (s.originKind === "QUOTE" ||
        s.originKind === "JOB" ||
        s.originKind === "PRODUCTION_ORDER")
        ? { origin: { kind: s.originKind, id: s.originId } }
        : {}),
    }),
    customerSearch(pool, q, {
      status: "ACTIVE",
      prefix: s.customerQuery ?? "",
      limit: 50,
      offset: customerOffset,
    }),
  ]);
  const summary = s.customerId
    ? await customerOutstanding(pool, { ...q, customerId: s.customerId })
    : null;
  const base = `/o/${org.slug}/receivables`;
  const listHref = (nextOffset: number) => {
    const params = new URLSearchParams({ offset: String(nextOffset) });
    for (const key of [
      "customerId",
      "originKind",
      "originId",
      "overdue",
      "returnTo",
    ] as const)
      if (s[key]) params.set(key, s[key]);
    return `${base}?${params}`;
  };
  return (
    <main className="app-shell finance-page">
      {source.kind === "MANUAL" ? (
        <PinReceivableOrigin originKey={source.key} operationId={operationId} />
      ) : null}
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>Contas a receber</h1>
          <p>Obrigações emitidas e vencimentos por cliente.</p>
        </div>
        <Link href={`/o/${org.slug}`}>Início</Link>
      </header>
      <RecordBack
        base={`/o/${org.slug}`}
        returnTo={s.returnTo}
        fallback={`/o/${org.slug}`}
        label="Voltar à visão geral"
      />
      {s.originId ? (
        <p>
          Obrigações do compromisso selecionado.{" "}
          <Link href={base}>Ver todas</Link>
        </p>
      ) : null}
      {s.error ? (
        <p role="alert">
          {errors[s.error] ?? "Não foi possível emitir. Confira os dados."}
        </p>
      ) : null}
      {s.issued ? <p role="status">Obrigação emitida.</p> : null}
      <section className="workspace-card">
        <h2>Obrigações</h2>
        <Link href={`/o/${org.slug}/payments`}>
          Registrar ou alocar recebimento
        </Link>
        <nav className="shell-nav">
          <Link href={base}>Todas</Link>
          <Link href={`${base}?overdue=1`}>Vencidas</Link>
        </nav>
        {summary ? (
          <p>
            Saldo do cliente: {reais(summary.outstanding_minor)} · Vencido:{" "}
            {reais(summary.overdue_minor)}
          </p>
        ) : null}
        {rows.length ? (
          <ol className="quote-items">
            {rows.map((r) => (
              <li key={r.id}>
                <strong>{r.description}</strong>
                <p>
                  {r.customer_name_snapshot} · Parcela {r.installment_no}
                </p>
                <p>
                  Emitido: {reais(r.principal_minor)} · Saldo:{" "}
                  {reais(r.outstanding_minor)} · Vencimento {r.due_date}
                  {r.overdue ? " · Vencida" : ""}
                </p>
                <p>
                  {{
                    OPEN: "Em aberto",
                    PARTIALLY_PAID: "Parcialmente pago",
                    PAID: "Pago",
                    WRITTEN_OFF: "Liquidado com baixa",
                    CANCELLED: "Cancelado comercialmente",
                  }[r.status] ?? r.status}{" "}
                  · {r.public_number}
                </p>
                <Link href={`${base}?customerId=${r.customer_id}`}>
                  Saldo do cliente
                </Link>
                {" · "}
                <Link
                  href={recordLink(
                    `${base}/${r.id}`,
                    listHref(offset),
                    `/o/${org.slug}`,
                  )}
                >
                  Ajustes e histórico
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <p>Nenhuma obrigação encontrada.</p>
        )}
        <nav className="shell-nav">
          {offset > 0 ? (
            <Link href={listHref(Math.max(0, offset - 25))}>Anteriores</Link>
          ) : null}
          {rows.length === 25 ? (
            <Link href={listHref(offset + 25)}>Próximas</Link>
          ) : null}
        </nav>
      </section>
      <section className="workspace-card">
        <h2>Emitir obrigação</h2>
        <p>
          A emissão é uma decisão explícita. O valor e o vencimento ficam
          preservados.
        </p>
        {sourceContext ? (
          <p>Origem: {sourceContext.label}</p>
        ) : (
          <form method="get">
            {source.kind === "MANUAL" ? (
              <>
                <input type="hidden" name="originKey" value={source.key} />
                <input
                  type="hidden"
                  name="retryOperation"
                  value={operationId}
                />
              </>
            ) : null}
            <label htmlFor="customerQuery">Buscar cliente</label>
            <input
              id="customerQuery"
              name="customerQuery"
              defaultValue={s.customerQuery ?? ""}
            />
            <button type="submit">Buscar</button>
          </form>
        )}
        {source.kind === "MANUAL" ? (
          <nav className="shell-nav">
            {customerOffset > 0 ? (
              <Link
                href={`${base}?customerQuery=${encodeURIComponent(s.customerQuery ?? "")}&customerOffset=${Math.max(0, customerOffset - 50)}${retryParams}`}
              >
                Clientes anteriores
              </Link>
            ) : null}
            {customerOffset + customers.items.length < customers.total ? (
              <Link
                href={`${base}?customerQuery=${encodeURIComponent(s.customerQuery ?? "")}&customerOffset=${customerOffset + 50}${retryParams}`}
              >
                Mais clientes
              </Link>
            ) : null}
          </nav>
        ) : null}
        <CommandForm
          key={source.kind === "MANUAL" ? source.key : source.id}
          action={issueReceivableAction}
          messages={errors}
        >
          <input type="hidden" name="slug" value={org.slug} />
          <OperationKey initialValue={operationId} />
          <input type="hidden" name="sourceKind" value={source.kind} />
          {source.kind === "MANUAL" ? (
            <input type="hidden" name="originKey" value={source.key} />
          ) : (
            <input type="hidden" name="sourceId" value={source.id} />
          )}
          {sourceContext ? (
            <input
              type="hidden"
              name="customerId"
              value={sourceContext.customer_id}
            />
          ) : (
            <>
              <label htmlFor="customerId">Cliente</label>
              <select
                id="customerId"
                name="customerId"
                required
                defaultValue=""
              >
                <option value="" disabled>
                  Selecione
                </option>
                {customers.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name}
                  </option>
                ))}
              </select>
            </>
          )}
          <label htmlFor="description">Descrição da obrigação</label>
          <input
            id="description"
            name="description"
            required
            maxLength={10000}
            defaultValue={sourceContext?.label ?? ""}
          />
          <label htmlFor="principalMinor">Valor em centavos (BRL)</label>
          <input
            id="principalMinor"
            name="principalMinor"
            inputMode="numeric"
            pattern="[0-9]+"
            required
          />
          <p>Exemplo: 10000 corresponde a R$ 100,00.</p>
          <label htmlFor="dueDate">Vencimento</label>
          <input type="date" id="dueDate" name="dueDate" required />
          <label htmlFor="installmentNo">Número da parcela</label>
          <input
            type="number"
            id="installmentNo"
            name="installmentNo"
            min="1"
            step="1"
            defaultValue="1"
            required
          />
          <label htmlFor="installmentAgreementReason">
            Acordo de parcelamento (obrigatório após a primeira)
          </label>
          <textarea
            id="installmentAgreementReason"
            name="installmentAgreementReason"
            rows={3}
            style={{ display: "block", width: "100%" }}
            maxLength={10000}
          />
          <button type="submit">Emitir obrigação</button>
        </CommandForm>
      </section>
    </main>
  );
}
