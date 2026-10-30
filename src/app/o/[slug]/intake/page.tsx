import { RecordBack } from "@/app/components/work-relations";
import { recordLink } from "@/app/navigation-context";
import { OperationKey } from "@/app/components/operation-key";
import { CommandForm } from "@/app/components/command-form";
import { textileErrors } from "@/app/components/textile-controls";
import { CreatePanel, SubmitButton } from "@/app/components/create-panel";
import Link from "next/link";
import { convertRequestToQuoteAction } from "@/app/actions/quotes";
import { convertRequestToFieldAction } from "@/app/actions/field";
import { convertRequestToTextileAction } from "@/app/actions/textile";
import {
  TextileHidden,
  TextileItemFields,
  TextileRouteFields,
} from "@/app/components/textile-controls";
import { redirect } from "next/navigation";

import {
  closeRequestAction,
  createServiceRequestAction,
  qualifyRequestAction,
} from "@/app/actions/intake";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import {
  openIntake,
  serviceRequestById,
} from "@/server/customers-sales/intake-queries";
import { getApplicationPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";

type IntakePageProps = Readonly<{
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    status?: string;
    page?: string;
    error?: string;
    request?: string;
    returnTo?: string;
  }>;
}>;

const PAGE_SIZE = 25;

function pageNumber(value: string | undefined): number {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export default async function IntakePage({
  params,
  searchParams,
}: IntakePageProps) {
  const session = await requireVerifiedSession().catch(() => null);
  const { slug } = await params;
  const {
    status: statusFilter,
    page: pageParam,
    error,
    request,
    returnTo,
  } = await searchParams;
  const page = pageNumber(pageParam);

  if (!session) {
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/intake`)}`);
  }

  const pool = getApplicationPool();
  const organization = await resolveOrganizationBySlug(
    pool,
    session.userId,
    slug,
  );
  if (!organization) redirect("/organizations?error=membership_required");

  if (organization.role !== "OWNER" && organization.role !== "MANAGER") {
    return (
      <main className="app-shell">
        <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
        <p className="eyebrow">Acesso restrito</p>
        <h1>Acesso negado</h1>
        <p className="supporting-copy">
          A gestão da organização pode consultar e encaminhar as demandas.
        </p>
        <Link className="text-link" href={`/o/${organization.slug}`}>
          Voltar à visão geral
        </Link>
      </main>
    );
  }

  const filterParam =
    statusFilter === "OPEN"
      ? "OPEN"
      : statusFilter === "QUALIFIED"
        ? "QUALIFIED"
        : undefined;

  const validRequest =
    typeof request === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(request);
  const focused =
    request && validRequest
      ? await serviceRequestById(pool, {
          organizationId: organization.id,
          verifiedUserId: session.userId,
          requestId: request,
        })
      : null;
  const requests = request
    ? focused
      ? [focused]
      : []
    : await openIntake(pool, {
        organizationId: organization.id,
        verifiedUserId: session.userId,
        ...(filterParam ? { status: filterParam } : {}),
        limit: PAGE_SIZE + 1,
        offset: (page - 1) * PAGE_SIZE,
      });
  const hasNext = requests.length > PAGE_SIZE;
  const visibleRequests = requests.slice(0, PAGE_SIZE);
  const pageHref = (targetPage: number) => {
    const query = new URLSearchParams({ page: String(targetPage) });
    if (filterParam) query.set("status", filterParam);
    return `/o/${organization.slug}/intake?${query.toString()}`;
  };

  const base = `/o/${organization.slug}`,
    current = recordLink(
      validRequest ? `${base}/intake?request=${request}` : pageHref(page),
      returnTo,
      base,
    );
  // Load active customers for selection dropdown
  const { items: customers } = await customerSearch(
    pool,
    {
      organizationId: organization.id,
      verifiedUserId: session.userId,
    },
    { status: "ACTIVE" },
  );

  return (
    <main className="app-shell">
      <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">Atendimento · Demandas</p>
          <h1>Demandas de serviço</h1>
          <p className="supporting-copy">
            {organization.name} · {visibleRequests.length} demanda(s) listada(s)
          </p>
        </div>
        <Link className="secondary-button" href={`/o/${organization.slug}`}>
          Voltar
        </Link>
      </header>

      <RecordBack
        base={base}
        returnTo={returnTo}
        fallback={base}
        label="Voltar à visão geral"
      />
      {request ? (
        <p>
          <Link href={`${base}/intake`}>Ver demandas em aberto</Link>
        </p>
      ) : null}
      {error ? (
        <div className="form-message" role="alert">
          Ocorreu um erro: {error}
        </div>
      ) : null}

      {/* Formulário de nova demanda */}
      <CreatePanel title="Nova demanda" trigger="Nova demanda">
        <CommandForm
          messages={{}}
          action={createServiceRequestAction}
          className="stack-form"
        >
          <input type="hidden" name="slug" value={organization.slug} />
          <OperationKey initialValue={crypto.randomUUID()} />

          <div>
            <label htmlFor="description">Descrição da demanda *</label>
            <input
              id="description"
              name="description"
              type="text"
              required
              maxLength={10000}
              placeholder="Ex: Confecção de 500 camisetas em malha PV com estampa frontal"
            />
          </div>

          <div>
            <label htmlFor="source">Canal de origem *</label>
            <select id="source" name="source" defaultValue="WHATSAPP_LINK">
              <option value="WHATSAPP_LINK">WhatsApp Link</option>
              <option value="PHONE">Telefone</option>
              <option value="IN_PERSON">Presencial</option>
              <option value="EMAIL">E-mail</option>
              <option value="REFERRAL">Indicação</option>
              <option value="MANUAL">Manual / Balcão</option>
            </select>
          </div>

          <div>
            <label htmlFor="customerId">Cliente associado (opcional)</label>
            <select id="customerId" name="customerId" defaultValue="">
              <option value="">-- Demanda sem cliente identificado --</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name} ({c.kind})
                </option>
              ))}
            </select>
          </div>

          <SubmitButton>Registrar demanda</SubmitButton>
        </CommandForm>
      </CreatePanel>

      {/* Lista de demandas com filtro de status */}
      <section className="workspace-card" aria-labelledby="list-title">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "1rem",
          }}
        >
          <h2 id="list-title">
            {request ? "Demanda selecionada" : "Lista de demandas"}
          </h2>
          <div className="action-row">
            <Link
              className={`badge ${!statusFilter ? "badge-qualified" : ""}`}
              href={`/o/${organization.slug}/intake`}
            >
              Em aberto
            </Link>
            <Link
              className={`badge ${statusFilter === "OPEN" ? "badge-open" : ""}`}
              href={`/o/${organization.slug}/intake?status=OPEN`}
            >
              Novas
            </Link>
            <Link
              className={`badge ${statusFilter === "QUALIFIED" ? "badge-qualified" : ""}`}
              href={`/o/${organization.slug}/intake?status=QUALIFIED`}
            >
              Qualificadas
            </Link>
          </div>
        </div>

        <div className="entity-list">
          {visibleRequests.length === 0 ? (
            <p className="empty-state">
              {request
                ? validRequest
                  ? "Esta demanda não está disponível no seu acesso."
                  : "A referência desta demanda é inválida."
                : "Nenhuma demanda encontrada."}
            </p>
          ) : (
            visibleRequests.map((req) => (
              <article
                key={req.id}
                className="entity-card"
                id={`request-${req.id}`}
                tabIndex={request === req.id ? -1 : undefined}
              >
                <div>
                  <span
                    className={`badge ${req.status === "OPEN" ? "badge-open" : req.status === "QUALIFIED" ? "badge-qualified" : "badge-closed"}`}
                  >
                    {
                      {
                        OPEN: "Nova",
                        QUALIFIED: "Qualificada",
                        CONVERTED: "Convertida",
                        CLOSED: "Encerrada",
                      }[req.status]
                    }
                  </span>
                  <span className="badge">
                    {
                      {
                        PHONE: "Telefone",
                        IN_PERSON: "Presencial",
                        EMAIL: "E-mail",
                        WHATSAPP_LINK: "WhatsApp",
                        REFERRAL: "Indicação",
                        MANUAL: "Balcão",
                        RECURRENCE: "Recorrência",
                        IMPORT: "Importação",
                      }[req.source]
                    }
                  </span>
                  <strong>{req.description}</strong>
                </div>

                <div className="supporting-copy">
                  {req.customerDisplayName ? (
                    <span>
                      Cliente: <strong>{req.customerDisplayName}</strong> ·{" "}
                    </span>
                  ) : (
                    <span>Cliente ainda não identificado · </span>
                  )}
                  <span>
                    Criada em{" "}
                    {new Date(req.createdAt).toLocaleDateString("pt-BR", {
                      timeZone: organization.timezone,
                    })}
                  </span>
                  {req.qualifiedAt ? (
                    <span>
                      {" "}
                      · Qualificada em{" "}
                      {new Date(req.qualifiedAt).toLocaleDateString("pt-BR", {
                        timeZone: organization.timezone,
                      })}
                    </span>
                  ) : null}
                </div>

                <nav className="action-row" aria-label="Registros da demanda">
                  {req.occurrenceId ? (
                    <Link
                      href={recordLink(
                        `${base}/recurrence?occurrence=${req.occurrenceId}#occurrence-${req.occurrenceId}`,
                        current,
                        base,
                      )}
                    >
                      Abrir recorrência de origem
                    </Link>
                  ) : null}
                  {req.customerId ? (
                    <Link
                      href={recordLink(
                        `${base}/customers/${req.customerId}`,
                        current,
                        base,
                      )}
                    >
                      Abrir cliente
                    </Link>
                  ) : null}
                  {req.convertedQuoteId ? (
                    <Link
                      href={recordLink(
                        `${base}/quotes/${req.convertedQuoteId}`,
                        current,
                        base,
                      )}
                    >
                      Abrir orçamento da demanda
                    </Link>
                  ) : null}
                  {req.convertedJobId ? (
                    <Link
                      href={recordLink(
                        `${base}/jobs/${req.convertedJobId}`,
                        current,
                        base,
                      )}
                    >
                      Abrir serviço da demanda
                    </Link>
                  ) : null}
                  {req.convertedOrderId ? (
                    <Link
                      href={recordLink(
                        `${base}/orders/${req.convertedOrderId}`,
                        current,
                        base,
                      )}
                    >
                      Abrir ordem da demanda
                    </Link>
                  ) : null}
                </nav>
                {/* Ações disponíveis: Qualificar (se OPEN) e Fechar */}
                <div className="action-row">
                  {req.status === "OPEN" ? (
                    <CommandForm
                      messages={{}}
                      action={qualifyRequestAction}
                      className="inline-form"
                    >
                      <input
                        type="hidden"
                        name="slug"
                        value={organization.slug}
                      />
                      <OperationKey initialValue={crypto.randomUUID()} />
                      <input type="hidden" name="requestId" value={req.id} />
                      <input
                        type="hidden"
                        name="expectedVersion"
                        value={req.version}
                      />
                      {!req.customerId ? (
                        <select
                          aria-label="Cliente para qualificar a demanda"
                          name="customerId"
                          defaultValue=""
                          style={{
                            minHeight: "2.2rem",
                            fontSize: "0.85rem",
                            padding: "0.2rem 0.5rem",
                          }}
                        >
                          <option value="">Associar cliente...</option>
                          {customers.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.display_name}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      <button
                        type="submit"
                        style={{
                          fontSize: "0.85rem",
                          minHeight: "2.2rem",
                          padding: "0.3rem 0.8rem",
                        }}
                      >
                        Qualificar demanda
                      </button>
                    </CommandForm>
                  ) : null}

                  {req.status === "QUALIFIED" ? (
                    <CommandForm
                      messages={{}}
                      action={convertRequestToQuoteAction}
                      className="inline-form"
                    >
                      <input
                        type="hidden"
                        name="slug"
                        value={organization.slug}
                      />
                      <input type="hidden" name="requestId" value={req.id} />
                      <input
                        type="hidden"
                        name="expectedVersion"
                        value={req.version}
                      />
                      <OperationKey initialValue={crypto.randomUUID()} />
                      {!req.customerId ? (
                        <>
                          <label htmlFor={`quote-customer-${req.id}`}>
                            Cliente do orçamento
                          </label>
                          <select
                            id={`quote-customer-${req.id}`}
                            name="customerId"
                            required
                          >
                            {customers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.display_name}
                              </option>
                            ))}
                          </select>
                        </>
                      ) : null}
                      <button type="submit">Criar orçamento da demanda</button>
                    </CommandForm>
                  ) : null}
                  {req.status === "QUALIFIED" ? (
                    <details>
                      <summary>Criar produção têxtil da demanda</summary>
                      <CommandForm
                        messages={textileErrors}
                        action={convertRequestToTextileAction}
                        className="stack-form"
                      >
                        <TextileHidden
                          slug={organization.slug}
                          version={req.version}
                        />
                        <input type="hidden" name="requestId" value={req.id} />
                        {!req.customerId ? (
                          <>
                            <label htmlFor={`textile-customer-${req.id}`}>
                              Cliente da produção
                            </label>
                            <select
                              id={`textile-customer-${req.id}`}
                              name="customerId"
                              required
                            >
                              {customers.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.display_name}
                                </option>
                              ))}
                            </select>
                          </>
                        ) : null}
                        <label htmlFor={`textile-title-${req.id}`}>
                          Título da produção
                        </label>
                        <input
                          id={`textile-title-${req.id}`}
                          name="title"
                          defaultValue={req.description.slice(0, 200)}
                          maxLength={200}
                          required
                        />
                        <label htmlFor={`textile-due-${req.id}`}>
                          Prazo da produção
                        </label>
                        <input
                          id={`textile-due-${req.id}`}
                          name="dueDate"
                          type="date"
                          required
                        />
                        <TextileItemFields prefix={`request-${req.id}`} />
                        <TextileRouteFields prefix={`request-${req.id}`} />
                        <button>Criar ordem da demanda</button>
                      </CommandForm>
                    </details>
                  ) : null}
                  {req.status === "OPEN" || req.status === "QUALIFIED" ? (
                    req.status === "QUALIFIED" ? (
                      <details className="inline-disclosure">
                        <summary>Preparar serviço da demanda</summary>
                        <CommandForm
                          messages={{}}
                          action={convertRequestToFieldAction}
                          className="stack-form"
                        >
                          <input
                            type="hidden"
                            name="slug"
                            value={organization.slug}
                          />
                          <input
                            type="hidden"
                            name="requestId"
                            value={req.id}
                          />
                          <input
                            type="hidden"
                            name="expectedVersion"
                            value={req.version}
                          />
                          <OperationKey initialValue={crypto.randomUUID()} />
                          {!req.customerId ? (
                            <>
                              <label htmlFor={`field-customer-${req.id}`}>
                                Cliente do serviço
                              </label>
                              <select
                                id={`field-customer-${req.id}`}
                                name="customerId"
                                required
                              >
                                {customers.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.display_name}
                                  </option>
                                ))}
                              </select>
                            </>
                          ) : null}
                          <label htmlFor={`field-title-${req.id}`}>
                            Título do serviço
                          </label>
                          <input
                            id={`field-title-${req.id}`}
                            name="title"
                            required
                            defaultValue={req.description.slice(0, 200)}
                            maxLength={200}
                          />
                          <label htmlFor={`field-address-${req.id}`}>
                            Endereço do serviço
                          </label>
                          <textarea
                            id={`field-address-${req.id}`}
                            name="addressSnapshot"
                            maxLength={10000}
                          />
                          <button>Criar serviço da demanda</button>
                        </CommandForm>
                      </details>
                    ) : null
                  ) : null}
                  {req.status === "OPEN" || req.status === "QUALIFIED" ? (
                    <details className="inline-disclosure">
                      <summary>Encerrar demanda</summary>
                      <CommandForm
                        messages={{}}
                        action={closeRequestAction}
                        className="inline-form"
                      >
                        <input
                          type="hidden"
                          name="slug"
                          value={organization.slug}
                        />
                        <OperationKey initialValue={crypto.randomUUID()} />
                        <input type="hidden" name="requestId" value={req.id} />
                        <input
                          type="hidden"
                          name="expectedVersion"
                          value={req.version}
                        />
                        <input
                          name="reason"
                          type="text"
                          placeholder="Motivo do encerramento (opcional)"
                          style={{
                            minHeight: "2.2rem",
                            fontSize: "0.85rem",
                            padding: "0.2rem 0.5rem",
                          }}
                        />
                        <button
                          className="secondary-button"
                          type="submit"
                          style={{
                            fontSize: "0.85rem",
                            minHeight: "2.2rem",
                            padding: "0.3rem 0.8rem",
                            color: "var(--negative)",
                          }}
                        >
                          Fechar
                        </button>
                      </CommandForm>
                    </details>
                  ) : null}
                </div>
              </article>
            ))
          )}
        </div>
        {page > 1 || hasNext ? (
          <nav className="action-row" aria-label="Paginação de demandas">
            {page > 1 ? (
              <Link className="secondary-button" href={pageHref(page - 1)}>
                Página anterior
              </Link>
            ) : null}
            <span className="supporting-copy">Página {page}</span>
            {hasNext ? (
              <Link className="secondary-button" href={pageHref(page + 1)}>
                Próxima página
              </Link>
            ) : null}
          </nav>
        ) : null}
      </section>
    </main>
  );
}
