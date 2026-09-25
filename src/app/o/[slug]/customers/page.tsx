import Link from "next/link";
import { redirect } from "next/navigation";

import { createCustomerAction } from "@/app/actions/crm";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import { getApplicationPool } from "@/server/db/pool";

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
  const pageHref = (targetPage: number) => {
    const query = new URLSearchParams({ page: String(targetPage) });
    if (q) query.set("q", q);
    return `/o/${organization.slug}/customers?${query.toString()}`;
  };

  return (
    <main className="app-shell">
      <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">CRM · Clientes</p>
          <h1>Clientes</h1>
          <p className="supporting-copy">
            {organization.name} · {customers.length} cliente(s) encontrado(s)
          </p>
        </div>
        <Link className="secondary-button" href={`/o/${organization.slug}`}>
          Voltar
        </Link>
      </header>

      <nav className="shell-nav" aria-label="Navegação principal">
        <Link href={`/o/${organization.slug}`}>Visão geral</Link>
        <Link href={`/o/${organization.slug}/customers`}>Clientes</Link>
        <Link href={`/o/${organization.slug}/intake`}>Demandas</Link>
        <Link href={`/o/${organization.slug}/catalog`}>Catálogo</Link>
        {organization.role === "OWNER" ? (
          <Link href={`/o/${organization.slug}/settings`}>Configurações</Link>
        ) : null}
      </nav>

      {error ? (
        <div className="form-message" role="alert">
          Ocorreu um erro ao processar o cliente ({error}).
        </div>
      ) : null}

      <section className="workspace-card" aria-labelledby="new-customer-title">
        <h2 id="new-customer-title">Novo cliente</h2>
        <form action={createCustomerAction} className="stack-form">
          <input type="hidden" name="slug" value={organization.slug} />
          <input
            type="hidden"
            name="clientOperationId"
            value={crypto.randomUUID()}
          />

          <div>
            <label htmlFor="displayName">Nome / Razão Social *</label>
            <input
              id="displayName"
              name="displayName"
              type="text"
              required
              maxLength={200}
              placeholder="Ex: Confecções Estrela Ltda"
            />
          </div>

          <div>
            <label htmlFor="kind">Tipo *</label>
            <select id="kind" name="kind" defaultValue="BUSINESS">
              <option value="BUSINESS">Pessoa Jurídica (Empresa)</option>
              <option value="PERSON">Pessoa Física</option>
            </select>
          </div>

          <div>
            <label htmlFor="email">E-mail</label>
            <input
              id="email"
              name="email"
              type="email"
              placeholder="contato@empresa.com"
            />
          </div>

          <div>
            <label htmlFor="phone">Telefone</label>
            <input
              id="phone"
              name="phone"
              type="text"
              placeholder="(43) 99999-0000"
            />
          </div>

          <div>
            <label htmlFor="documentNumber">CPF / CNPJ</label>
            <input
              id="documentNumber"
              name="documentNumber"
              type="text"
              placeholder="00.000.000/0001-00"
            />
          </div>

          <button type="submit">Cadastrar cliente</button>
        </form>
      </section>

      <section className="workspace-card" aria-labelledby="search-title">
        <h2 id="search-title">Buscar clientes</h2>
        <form method="GET" className="inline-form">
          <div>
            <label htmlFor="q">Buscar por nome</label>
            <input
              id="q"
              name="q"
              type="text"
              defaultValue={q ?? ""}
              placeholder="Digite as iniciais..."
            />
          </div>
          <button type="submit">Buscar</button>
        </form>

        <div className="entity-list">
          {customers.length === 0 ? (
            <p className="empty-state">Nenhum cliente cadastrado ainda.</p>
          ) : (
            customers.map((c) => (
              <article key={c.id} className="entity-card">
                <div>
                  <strong>
                    <Link
                      className="text-link"
                      href={`/o/${organization.slug}/customers/${c.id}`}
                    >
                      {c.display_name}
                    </Link>
                  </strong>
                  <span className="badge">{c.kind}</span>
                  <span
                    className={`badge ${c.status === "ACTIVE" ? "badge-open" : "badge-closed"}`}
                  >
                    {c.status}
                  </span>
                </div>
                <div className="supporting-copy">
                  {c.email ? <span>{c.email} </span> : null}
                  {c.phone ? <span>· {c.phone} </span> : null}
                  {c.document_number ? (
                    <span>· {c.document_number}</span>
                  ) : null}
                </div>
              </article>
            ))
          )}
        </div>
        {page > 1 || hasNext ? (
          <nav className="action-row" aria-label="Paginação de clientes">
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
