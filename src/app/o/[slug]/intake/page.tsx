import Link from "next/link";
import { redirect } from "next/navigation";

import {
  closeRequestAction,
  createServiceRequestAction,
  qualifyRequestAction,
} from "@/app/actions/intake";
import { AppShell } from "@/app/components/app-shell";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { PageHeader } from "@/app/components/page-header";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import { openIntake } from "@/server/customers-sales/intake-queries";
import { getApplicationPool } from "@/server/db/pool";

import workspace from "@/app/components/workspace.module.css";
import styles from "./intake.module.css";

export const dynamic = "force-dynamic";

type IntakePageProps = Readonly<{
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ status?: string; page?: string; error?: string }>;
}>;

const PAGE_SIZE = 25;

function pageNumber(value: string | undefined): number {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

function sourceLabel(source: string): string {
  const labels: Record<string, string> = {
    WHATSAPP_LINK: "WhatsApp",
    PHONE: "Telefone",
    IN_PERSON: "Presencial",
    EMAIL: "E-mail",
    REFERRAL: "Indicação",
    MANUAL: "Manual / Balcão",
  };
  return labels[source] ?? source;
}

export default async function IntakePage({
  params,
  searchParams,
}: IntakePageProps) {
  const session = await requireVerifiedSession().catch(() => null);
  const { slug } = await params;
  const { status: statusFilter, page: pageParam, error } = await searchParams;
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
          Apenas OWNER e MANAGER possuem acesso ao módulo de demandas (intake).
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

  const requests = await openIntake(pool, {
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
    <AppShell
      organization={organization}
      userEmail={session.email}
      currentPage="intake"
    >
      <ClientScopeCleaner scope={session.userId + ":" + organization.id} />
      <PageHeader
        context="Relacionamento"
        title="Demandas"
        description="Registre, qualifique e acompanhe as demandas abertas."
      />
      {error ? (
        <div className={workspace.errorMessage} role="alert">
          Não foi possível processar a demanda. Revise os dados e tente
          novamente.
        </div>
      ) : null}

      <details
        className={workspace.disclosure}
        open={visibleRequests.length === 0}
      >
        <summary>Nova demanda</summary>
        <div className={workspace.disclosureBody}>
          <form action={createServiceRequestAction} className={workspace.form}>
            <input type="hidden" name="slug" value={organization.slug} />
            <input
              type="hidden"
              name="clientOperationId"
              value={crypto.randomUUID()}
            />
            <div className={workspace.fieldWide}>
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
            <div className={workspace.field}>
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
            <div className={workspace.field}>
              <label htmlFor="customerId">Cliente associado (opcional)</label>
              <select id="customerId" name="customerId" defaultValue="">
                <option value="">Demanda sem cliente identificado</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.display_name} ({customer.kind})
                  </option>
                ))}
              </select>
            </div>
            <div className={workspace.formActions}>
              <button className={workspace.primaryButton} type="submit">
                Registrar demanda
              </button>
            </div>
          </form>
        </div>
      </details>

      <section
        className={workspace.section}
        aria-labelledby="intake-list-title"
      >
        <div className={workspace.sectionHeader}>
          <div>
            <h2 id="intake-list-title">Demandas abertas</h2>
            <p>{visibleRequests.length} nesta página</p>
          </div>
          <nav className={workspace.filterNav} aria-label="Filtrar demandas">
            <Link
              className={
                workspace.filterLink +
                (!filterParam ? " " + workspace.filterActive : "")
              }
              href={"/o/" + organization.slug + "/intake"}
              aria-current={!filterParam ? "page" : undefined}
            >
              Todas abertas
            </Link>
            <Link
              className={
                workspace.filterLink +
                (filterParam === "OPEN" ? " " + workspace.filterActive : "")
              }
              href={"/o/" + organization.slug + "/intake?status=OPEN"}
              aria-current={filterParam === "OPEN" ? "page" : undefined}
            >
              Novas
            </Link>
            <Link
              className={
                workspace.filterLink +
                (filterParam === "QUALIFIED"
                  ? " " + workspace.filterActive
                  : "")
              }
              href={"/o/" + organization.slug + "/intake?status=QUALIFIED"}
              aria-current={filterParam === "QUALIFIED" ? "page" : undefined}
            >
              Qualificadas
            </Link>
          </nav>
        </div>

        {visibleRequests.length === 0 ? (
          <div className={workspace.emptyState}>
            <h3>
              {filterParam
                ? "Nenhuma demanda neste filtro"
                : "Nenhuma demanda aberta"}
            </h3>
            <p>
              {filterParam
                ? "Escolha outro filtro para ver as demandas abertas."
                : "Registre a primeira demanda para começar."}
            </p>
          </div>
        ) : (
          <div className={styles.requestList}>
            {visibleRequests.map((request) => (
              <article key={request.id} className={styles.request}>
                <div className={styles.requestHeader}>
                  <span
                    className={
                      request.status === "OPEN"
                        ? workspace.statusNeutral
                        : workspace.statusInfo
                    }
                  >
                    {request.status === "OPEN" ? "Nova" : "Qualificada"}
                  </span>
                  <span className={styles.source}>
                    {sourceLabel(request.source)}
                  </span>
                  <span className={styles.date}>
                    {new Date(request.createdAt).toLocaleDateString("pt-BR")}
                  </span>
                </div>
                <h3>{request.description}</h3>
                <p className={styles.meta}>
                  {request.customerDisplayName
                    ? "Cliente: " + request.customerDisplayName
                    : "Cliente ainda não identificado"}
                  {" · "}Versão {request.version}
                  {request.qualifiedAt
                    ? " · Qualificada em " +
                      new Date(request.qualifiedAt).toLocaleDateString("pt-BR")
                    : null}
                </p>
                <details className={workspace.inlineDisclosure}>
                  <summary>Gerenciar demanda</summary>
                  <div className={workspace.disclosureBody}>
                    {request.status === "OPEN" ? (
                      <form
                        action={qualifyRequestAction}
                        className={workspace.form}
                      >
                        <input
                          type="hidden"
                          name="slug"
                          value={organization.slug}
                        />
                        <input
                          type="hidden"
                          name="clientOperationId"
                          value={crypto.randomUUID()}
                        />
                        <input
                          type="hidden"
                          name="requestId"
                          value={request.id}
                        />
                        <input
                          type="hidden"
                          name="expectedVersion"
                          value={request.version}
                        />
                        {!request.customerId ? (
                          <div className={workspace.fieldWide}>
                            <label htmlFor={"qualify-customer-" + request.id}>
                              Associar cliente para qualificar
                            </label>
                            <select
                              id={"qualify-customer-" + request.id}
                              name="customerId"
                              defaultValue=""
                            >
                              <option value="">Selecione um cliente</option>
                              {customers.map((customer) => (
                                <option key={customer.id} value={customer.id}>
                                  {customer.display_name}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : null}
                        <div className={workspace.formActions}>
                          <button
                            className={workspace.primaryButton}
                            type="submit"
                          >
                            Qualificar demanda
                          </button>
                        </div>
                      </form>
                    ) : null}
                    <details className={styles.closeDisclosure}>
                      <summary>Encerrar demanda</summary>
                      <form
                        action={closeRequestAction}
                        className={styles.closeForm}
                      >
                        <input
                          type="hidden"
                          name="slug"
                          value={organization.slug}
                        />
                        <input
                          type="hidden"
                          name="clientOperationId"
                          value={crypto.randomUUID()}
                        />
                        <input
                          type="hidden"
                          name="requestId"
                          value={request.id}
                        />
                        <input
                          type="hidden"
                          name="expectedVersion"
                          value={request.version}
                        />
                        <label htmlFor={"close-reason-" + request.id}>
                          Motivo do encerramento (opcional)
                        </label>
                        <input
                          id={"close-reason-" + request.id}
                          name="reason"
                          type="text"
                          placeholder="Descreva o motivo, se necessário"
                        />
                        <button
                          className={workspace.dangerButton}
                          type="submit"
                        >
                          Fechar demanda
                        </button>
                      </form>
                    </details>
                  </div>
                </details>
              </article>
            ))}
          </div>
        )}
        {page > 1 || hasNext ? (
          <nav
            className={workspace.pagination}
            aria-label="Paginação de demandas"
          >
            {page > 1 ? (
              <Link
                className={workspace.secondaryButton}
                href={pageHref(page - 1)}
              >
                Página anterior
              </Link>
            ) : null}
            <span>Página {page}</span>
            {hasNext ? (
              <Link
                className={workspace.secondaryButton}
                href={pageHref(page + 1)}
              >
                Próxima página
              </Link>
            ) : null}
          </nav>
        ) : null}
      </section>
    </AppShell>
  );
}
