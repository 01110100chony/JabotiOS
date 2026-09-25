import Link from "next/link";
import { redirect } from "next/navigation";

import { createCustomerAction } from "@/app/actions/crm";
import { AppShell } from "@/app/components/app-shell";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { PageHeader } from "@/app/components/page-header";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import { getApplicationPool } from "@/server/db/pool";

import styles from "./customers.module.css";

export const dynamic = "force-dynamic";

type CustomersPageProps = Readonly<{
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string; page?: string; error?: string }>;
}>;

const PAGE_SIZE = 25;

function pageNumber(value: string | undefined): number {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export default async function CustomersPage({
  params,
  searchParams,
}: CustomersPageProps) {
  const session = await requireVerifiedSession().catch(() => null);
  const { slug } = await params;
  const { q, page: pageParam, error } = await searchParams;
  const page = pageNumber(pageParam);

  if (!session) {
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/customers`)}`);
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
          Apenas OWNER e MANAGER possuem acesso amplo ao CRM.
        </p>
        <Link className="text-link" href={`/o/${organization.slug}`}>
          Voltar à visão geral
        </Link>
      </main>
    );
  }

  const { items: customers, total } = await customerSearch(
    pool,
    {
      organizationId: organization.id,
      verifiedUserId: session.userId,
    },
    {
      ...(q ? { prefix: q } : {}),
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    },
  );
  const hasNext = page * PAGE_SIZE < total;
  const errorMessage =
    error === "not_found"
      ? "Cliente não encontrado. Volte à lista e tente novamente."
      : error === "missing_fields"
        ? "Preencha os campos obrigatórios e tente novamente."
        : "Não foi possível processar o cliente. Tente novamente.";
  const pageHref = (targetPage: number) => {
    const query = new URLSearchParams({ page: String(targetPage) });
    if (q) query.set("q", q);
    return `/o/${organization.slug}/customers?${query.toString()}`;
  };

  return (
    <AppShell
      organization={organization}
      userEmail={session.email}
      currentPage="customers"
    >
      <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
      <PageHeader
        context="Relacionamento"
        title="Clientes"
        description={
          total === 1 ? "1 cliente encontrado" : `${total} clientes encontrados`
        }
      />

      {error ? (
        <div className={styles.errorMessage} role="alert">
          {errorMessage}
        </div>
      ) : null}

      <details className={styles.createDisclosure} open={total === 0 && !q}>
        <summary>Novo cliente</summary>
        <div className={styles.createBody}>
          <p className={styles.formHelp}>
            Preencha os campos obrigatórios. E-mail e telefone são opcionais.
          </p>
          <form action={createCustomerAction} className={styles.createForm}>
            <input type="hidden" name="slug" value={organization.slug} />
            <input
              type="hidden"
              name="clientOperationId"
              value={crypto.randomUUID()}
            />
            <div className={styles.fieldWide}>
              <label htmlFor="displayName">Nome / Razão Social *</label>
              <input
                id="displayName"
                name="displayName"
                type="text"
                required
                maxLength={200}
                autoComplete="organization"
                placeholder="Ex: Confecções Estrela Ltda"
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="kind">Tipo *</label>
              <select id="kind" name="kind" defaultValue="BUSINESS">
                <option value="BUSINESS">Pessoa Jurídica (Empresa)</option>
                <option value="PERSON">Pessoa Física</option>
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="documentNumber">CPF / CNPJ</label>
              <input
                id="documentNumber"
                name="documentNumber"
                type="text"
                placeholder="00.000.000/0001-00"
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="email">E-mail</label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="contato@empresa.com"
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="phone">Telefone</label>
              <input
                id="phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                placeholder="(43) 99999-0000"
              />
            </div>
            <div className={styles.formActions}>
              <button className={styles.primaryButton} type="submit">
                Cadastrar cliente
              </button>
            </div>
          </form>
        </div>
      </details>

      <section
        className={styles.listSection}
        aria-labelledby="customer-list-title"
      >
        <div className={styles.listHeading}>
          <div>
            <h2 id="customer-list-title">Lista de clientes</h2>
            <p>Encontre clientes pelo início do nome.</p>
          </div>
        </div>
        <form method="GET" className={styles.searchForm}>
          <div className={styles.searchField}>
            <label htmlFor="q">Buscar por nome</label>
            <input
              id="q"
              name="q"
              type="search"
              defaultValue={q ?? ""}
              placeholder="Digite as iniciais..."
            />
          </div>
          <button className={styles.searchButton} type="submit">
            Buscar
          </button>
        </form>

        {customers.length === 0 ? (
          <div className={styles.emptyState}>
            <h3>
              {q
                ? "Nenhum cliente encontrado para esta busca"
                : total === 0
                  ? "Nenhum cliente cadastrado"
                  : "Nenhum cliente nesta página"}
            </h3>
            <p>
              {q
                ? "Tente buscar por outro início de nome."
                : total === 0
                  ? "Use Novo cliente para iniciar o cadastro."
                  : "Volte à página anterior para consultar os registros."}
            </p>
          </div>
        ) : (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.customerTable}>
                <thead>
                  <tr>
                    <th scope="col">Cliente</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Contato</th>
                    <th scope="col">Documento</th>
                    <th scope="col">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((customer) => (
                    <tr key={customer.id}>
                      <td>
                        <Link
                          className={styles.customerLink}
                          href={`/o/${organization.slug}/customers/${customer.id}`}
                        >
                          {customer.display_name}
                        </Link>
                      </td>
                      <td>
                        {customer.kind === "BUSINESS"
                          ? "Empresa"
                          : "Pessoa física"}
                      </td>
                      <td>
                        <span className={styles.contact}>
                          {customer.email ? (
                            <span>{customer.email}</span>
                          ) : null}
                          {customer.phone ? (
                            <span>{customer.phone}</span>
                          ) : null}
                          {!customer.email && !customer.phone ? "—" : null}
                        </span>
                      </td>
                      <td>{customer.document_number ?? "—"}</td>
                      <td>
                        <span className={styles.statusBadge}>
                          {customer.status === "ACTIVE" ? "Ativo" : "Arquivado"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className={styles.mobileList}>
              {customers.map((customer) => (
                <li key={customer.id} className={styles.mobileItem}>
                  <div className={styles.mobileItemTop}>
                    <Link
                      className={styles.customerLink}
                      href={`/o/${organization.slug}/customers/${customer.id}`}
                    >
                      {customer.display_name}
                    </Link>
                    <span className={styles.statusBadge}>
                      {customer.status === "ACTIVE" ? "Ativo" : "Arquivado"}
                    </span>
                  </div>
                  <p>
                    {customer.kind === "BUSINESS" ? "Empresa" : "Pessoa física"}
                    {customer.document_number
                      ? ` · ${customer.document_number}`
                      : ""}
                  </p>
                  {customer.email ? <p>{customer.email}</p> : null}
                  {customer.phone ? <p>{customer.phone}</p> : null}
                </li>
              ))}
            </ul>
          </>
        )}

        {page > 1 || hasNext ? (
          <nav className={styles.pagination} aria-label="Paginação de clientes">
            {page > 1 ? (
              <Link className={styles.pageLink} href={pageHref(page - 1)}>
                Página anterior
              </Link>
            ) : null}
            <span>Página {page}</span>
            {hasNext ? (
              <Link className={styles.pageLink} href={pageHref(page + 1)}>
                Próxima página
              </Link>
            ) : null}
          </nav>
        ) : null}
      </section>
    </AppShell>
  );
}
