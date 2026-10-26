import { RecordBack } from "@/app/components/work-relations";
import { recordLink } from "@/app/navigation-context";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import {
  recurrenceRules,
  dueRecurrences,
  occurrenceById,
} from "@/server/customers-sales/recurrence-queries";
import {
  addCivilDays,
  recurrenceDate,
} from "@/server/customers-sales/recurrence-calendar";
import {
  createRecurrenceRuleAction,
  editFutureRecurrenceRuleAction,
  disableRecurrenceRuleAction,
  generateOccurrencesAction,
  snoozeOccurrenceAction,
  dismissOccurrenceAction,
  convertOccurrenceAction,
} from "@/app/actions/recurrence";
import { OperationKey } from "@/app/components/operation-key";
import { CommandForm } from "@/app/components/command-form";
import { CreatePanel, SubmitButton } from "@/app/components/create-panel";
import type { RuleRow } from "@/server/customers-sales/recurrence-commands";
export const dynamic = "force-dynamic";
const messages: Record<string, string> = {
  STALE_VERSION:
    "Esta informação mudou. Atualize a página e confira novamente.",
  INVALID_FORM_PAYLOAD: "Os dados enviados não correspondem a esta operação.",
  INVALID_RECURRENCE_DATE: "Confira as datas informadas.",
  INVALID_PROSPECTIVE_EDIT:
    "A alteração precisa vigorar a partir de hoje ou de uma data futura.",
  INVALID_SNOOZE_DATE:
    "O adiamento deve ser igual ou posterior à data nominal.",
  RECURRENCE_GENERATION_LIMIT:
    "Escolha um período menor para gerar as ocorrências.",
};
function Identity({
  slug,
  id,
  version,
  kind = "rule",
}: {
  slug: string;
  id?: string;
  version?: string;
  kind?: "rule" | "occurrence";
}) {
  return (
    <>
      <input type="hidden" name="slug" value={slug} />
      <OperationKey initialValue={randomUUID()} />
      {id ? <input type="hidden" name={`${kind}Id`} value={id} /> : null}
      {version ? (
        <input type="hidden" name="expectedVersion" value={version} />
      ) : null}
    </>
  );
}
function RuleFields({ rule, today }: { rule?: RuleRow; today: string }) {
  return (
    <>
      <label>
        Descrição
        <input
          name="description"
          required
          maxLength={10000}
          defaultValue={rule?.description}
        />
      </label>
      <div className="recurrence-fields">
        <label>
          Intervalo
          <input
            name="intervalCount"
            type="number"
            min="1"
            max="2147483647"
            required
            defaultValue={rule?.interval_count ?? 1}
          />
        </label>
        <label>
          Unidade
          <select
            name="intervalUnit"
            defaultValue={rule?.interval_unit ?? "MONTH"}
          >
            <option value="DAY">Dias</option>
            <option value="WEEK">Semanas</option>
            <option value="MONTH">Meses</option>
          </select>
        </label>
        <label>
          Data âncora
          <input
            name="anchorDate"
            type="date"
            required
            defaultValue={rule?.anchor_date ?? today}
          />
        </label>
        <label>
          Vigência a partir de
          <input
            name="effectiveFrom"
            type="date"
            required
            min={rule ? today : undefined}
            defaultValue={today}
          />
        </label>
      </div>
    </>
  );
}
export default async function RecurrencePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    occurrence?: string;
    returnTo?: string;
    through?: string;
    rulesAfter?: string;
    occurrencesAfter?: string;
    customer?: string;
    result?: string;
  }>;
}) {
  const session = await requireVerifiedSession(),
    { slug } = await params,
    p = await searchParams,
    pool = getApplicationPool();
  const org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  const identity = { organizationId: org.id, verifiedUserId: session.userId },
    today = new Intl.DateTimeFormat("en-CA", {
      timeZone: org.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  let through = addCivilDays(today, 90);
  if (p.through) through = recurrenceDate(p.through);
  const validOccurrence =
    typeof p.occurrence === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(p.occurrence);
  const [rules, pendingOccurrences, customers, focusedOccurrence] =
    await Promise.all([
      recurrenceRules(pool, {
        ...identity,
        ...(p.rulesAfter ? { afterId: p.rulesAfter } : {}),
      }),
      p.occurrence
        ? Promise.resolve([])
        : dueRecurrences(pool, {
            ...identity,
            throughDate: through,
            ...(p.occurrencesAfter ? { afterId: p.occurrencesAfter } : {}),
          }),
      customerSearch(pool, identity, {
        status: "ACTIVE",
        ...(p.customer ? { prefix: p.customer } : {}),
        limit: 100,
      }),
      p.occurrence && validOccurrence
        ? occurrenceById(pool, {
            ...identity,
            occurrenceId: p.occurrence,
          })
        : Promise.resolve(null),
    ]);
  const occurrences = p.occurrence
    ? focusedOccurrence
      ? [focusedOccurrence]
      : []
    : pendingOccurrences;
  const base = `/o/${org.slug}/recurrence`,
    orgBase = `/o/${org.slug}`,
    current = recordLink(
      validOccurrence ? `${base}?occurrence=${p.occurrence}` : base,
      p.returnTo,
      orgBase,
    );
  return (
    <main className="app-shell recurrence-page">
      <header className="shell-header">
        <div>
          <p className="eyebrow">Relacionamento · Recorrência</p>
          <h1>Recorrências</h1>
          <p className="supporting-copy">
            Planeje a próxima manutenção ou recompra. Cada ocorrência pode
            originar uma demanda para orçamento ou execução.
          </p>
        </div>
        <CreatePanel title="Nova recorrência" trigger="Nova recorrência">
          <CommandForm
            action={createRecurrenceRuleAction}
            messages={messages}
            className="stack-form"
            aria-label="Nova recorrência"
          >
            <Identity slug={org.slug} />
            <label>
              Cliente
              <select name="customerId" required>
                <option value="">Selecione</option>
                {customers.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name}
                  </option>
                ))}
              </select>
            </label>
            <RuleFields today={today} />
            <SubmitButton>Novo planejamento</SubmitButton>
          </CommandForm>
        </CreatePanel>
      </header>
      <RecordBack
        base={orgBase}
        returnTo={p.returnTo}
        fallback={orgBase}
        label="Voltar à visão geral"
      />
      {p.result === "recorded" ? (
        <p role="status" className="success-message">
          Operação registrada.
        </p>
      ) : null}
      <form method="get" className="recurrence-filter">
        <label>
          Ocorrências até
          <input name="through" type="date" required defaultValue={through} />
        </label>
        <label>
          Buscar cliente para nova regra
          <input name="customer" defaultValue={p.customer} />
        </label>
        <button type="submit" className="secondary-button">
          Filtrar
        </button>
      </form>
      <section className="workspace-card">
        <h2>Regras de recorrência</h2>
        {rules.length === 0 ? (
          <p className="supporting-copy">
            Crie uma regra para planejar as próximas datas.
          </p>
        ) : (
          rules.slice(0, 50).map((r) => (
            <article
              key={r.id}
              className="recurrence-item"
              data-testid={`recurrence-rule-${r.id}`}
            >
              <h3>{r.description}</h3>
              <p>
                A cada {r.interval_count}{" "}
                {r.interval_unit === "MONTH"
                  ? "mês(es)"
                  : r.interval_unit === "WEEK"
                    ? "semana(s)"
                    : "dia(s)"}{" "}
                · âncora {r.anchor_date} · {r.timezone} · revisão{" "}
                {r.revision_no}
              </p>
              <span className="badge">
                {r.status === "ACTIVE" ? "Ativa" : "Desativada"}
              </span>
              <details>
                <summary>Alterar próximas gerações</summary>
                <p>
                  Ocorrências já geradas conservam suas datas e descrições. A
                  nova revisão considera a vigência informada.
                </p>
                <CommandForm
                  action={editFutureRecurrenceRuleAction}
                  messages={messages}
                  className="stack-form"
                  aria-label={`Alterar ${r.description}`}
                >
                  <Identity slug={org.slug} id={r.id} version={r.version} />
                  <RuleFields rule={r} today={today} />
                  <SubmitButton>Salvar nova revisão</SubmitButton>
                </CommandForm>
              </details>
              {r.status === "ACTIVE" ? (
                <div className="action-row">
                  <CommandForm
                    action={generateOccurrencesAction}
                    messages={messages}
                    aria-label={`Gerar ${r.description}`}
                  >
                    <Identity slug={org.slug} id={r.id} />
                    <label>
                      Gerar até
                      <input
                        type="date"
                        name="throughDate"
                        required
                        defaultValue={through}
                      />
                    </label>
                    <SubmitButton>Gerar ocorrências</SubmitButton>
                  </CommandForm>
                  <CommandForm
                    action={disableRecurrenceRuleAction}
                    messages={messages}
                    aria-label={`Desativar ${r.description}`}
                  >
                    <Identity slug={org.slug} id={r.id} version={r.version} />
                    <SubmitButton>Desativar regra</SubmitButton>
                  </CommandForm>
                </div>
              ) : (
                <p>Pendências anteriores continuam disponíveis.</p>
              )}
            </article>
          ))
        )}
      </section>
      {rules.length > 50 ? (
        <Link
          className="text-link"
          href={`${base}?rulesAfter=${rules[49]?.id}&through=${through}`}
        >
          Próximas regras
        </Link>
      ) : null}
      <section className="workspace-card">
        <h2>
          {p.occurrence ? "Ocorrência selecionada" : "Ocorrências pendentes"}
        </h2>
        {p.occurrence ? (
          <p>
            <Link href={base}>Ver todas as ocorrências</Link> ·{" "}
            <Link href={`/o/${org.slug}`}>Voltar à visão geral</Link>
          </p>
        ) : null}
        {occurrences.length === 0 ? (
          <p className="supporting-copy">
            {p.occurrence
              ? validOccurrence
                ? "Esta ocorrência não está disponível no seu acesso."
                : "A referência desta ocorrência é inválida."
              : "Nenhuma ocorrência pendente neste período."}
          </p>
        ) : (
          occurrences.slice(0, 50).map((o) => (
            <article
              key={o.id}
              className="recurrence-item"
              id={`occurrence-${o.id}`}
              tabIndex={p.occurrence === o.id ? -1 : undefined}
              data-testid={`recurrence-occurrence-${o.id}`}
            >
              <h3>{o.description_snapshot}</h3>
              <p>
                Situação:{" "}
                {
                  {
                    DUE: "A tratar",
                    SNOOZED: "Adiada",
                    CONVERTED: "Convertida em trabalho",
                    DISMISSED: "Dispensada",
                  }[o.status]
                }
              </p>
              <nav className="action-row" aria-label="Registros da ocorrência">
                <Link
                  href={recordLink(
                    `${orgBase}/customers/${o.customer_id}`,
                    current,
                    orgBase,
                  )}
                >
                  Abrir cliente
                </Link>
                {o.converted_request_id ? (
                  <Link
                    href={recordLink(
                      `${orgBase}/intake?request=${o.converted_request_id}#request-${o.converted_request_id}`,
                      current,
                      orgBase,
                    )}
                  >
                    Abrir demanda criada
                  </Link>
                ) : null}
                {o.converted_job_id ? (
                  <Link
                    href={recordLink(
                      `${orgBase}/jobs/${o.converted_job_id}`,
                      current,
                      orgBase,
                    )}
                  >
                    Abrir serviço criado
                  </Link>
                ) : null}
                {o.converted_order_id ? (
                  <Link
                    href={recordLink(
                      `${orgBase}/orders/${o.converted_order_id}`,
                      current,
                      orgBase,
                    )}
                  >
                    Abrir ordem criada
                  </Link>
                ) : null}
              </nav>
              <p>
                Data nominal: {o.nominal_due_date}
                {o.snoozed_until ? ` · Adiada para ${o.snoozed_until}` : ""} ·
                revisão {o.rule_revision_no}
              </p>
              {o.status === "DUE" || o.status === "SNOOZED" ? (
                <>
                  <CommandForm
                    action={convertOccurrenceAction}
                    messages={messages}
                    aria-label={`Converter ocorrência ${o.nominal_due_date}`}
                  >
                    <Identity
                      slug={org.slug}
                      id={o.id}
                      version={o.version}
                      kind="occurrence"
                    />
                    <SubmitButton>Criar demanda</SubmitButton>
                  </CommandForm>
                  <details>
                    <summary>Adiar ou dispensar</summary>
                    <CommandForm
                      action={snoozeOccurrenceAction}
                      messages={messages}
                      className="stack-form"
                      aria-label={`Adiar ocorrência ${o.nominal_due_date}`}
                    >
                      <Identity
                        slug={org.slug}
                        id={o.id}
                        version={o.version}
                        kind="occurrence"
                      />
                      <label>
                        Adiar até
                        <input
                          type="date"
                          name="snoozedUntil"
                          required
                          min={o.nominal_due_date}
                          defaultValue={o.snoozed_until ?? o.nominal_due_date}
                        />
                      </label>
                      <SubmitButton>Adiar ocorrência</SubmitButton>
                    </CommandForm>
                    <CommandForm
                      action={dismissOccurrenceAction}
                      messages={messages}
                      className="stack-form"
                      aria-label={`Dispensar ocorrência ${o.nominal_due_date}`}
                    >
                      <Identity
                        slug={org.slug}
                        id={o.id}
                        version={o.version}
                        kind="occurrence"
                      />
                      <label>
                        Motivo da dispensa
                        <input name="reason" required maxLength={10000} />
                      </label>
                      <SubmitButton>Dispensar ocorrência</SubmitButton>
                    </CommandForm>
                  </details>
                </>
              ) : null}
            </article>
          ))
        )}
      </section>
      {occurrences.length > 50 ? (
        <Link
          className="text-link"
          href={`${base}?occurrencesAfter=${occurrences[49]?.id}&through=${through}`}
        >
          Próximas ocorrências
        </Link>
      ) : null}
    </main>
  );
}
