import Link from "next/link";
import { redirect } from "next/navigation";

import {
  archiveCatalogItemAction,
  createCatalogItemAction,
  updateCatalogItemAction,
} from "@/app/actions/catalog";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { activeCatalog } from "@/server/customers-sales/catalog-queries";
import { getApplicationPool } from "@/server/db/pool";
import { formatMoneyMinor } from "@/server/finance/money";

export const dynamic = "force-dynamic";

type CatalogPageProps = Readonly<{
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    q?: string;
    kind?: string;
    page?: string;
    error?: string;
  }>;
}>;

const PAGE_SIZE = 25;

function pageNumber(value: string | undefined): number {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export default async function CatalogPage({
  params,
  searchParams,
}: CatalogPageProps) {
  const session = await requireVerifiedSession().catch(() => null);
  const { slug } = await params;
  const { q, kind: kindFilter, page: pageParam, error } = await searchParams;
  const page = pageNumber(pageParam);

  if (!session) {
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/catalog`)}`);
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
          Apenas OWNER e MANAGER possuem acesso ao catálogo de serviços e
          materiais.
        </p>
        <Link className="text-link" href={`/o/${organization.slug}`}>
          Voltar à visão geral
        </Link>
      </main>
    );
  }

  const kindParam =
    kindFilter === "SERVICE" || kindFilter === "MATERIAL"
      ? kindFilter
      : undefined;

  const items = await activeCatalog(pool, {
    organizationId: organization.id,
    verifiedUserId: session.userId,
    ...(kindParam ? { kind: kindParam } : {}),
    ...(q ? { searchPrefix: q } : {}),
    limit: PAGE_SIZE + 1,
    offset: (page - 1) * PAGE_SIZE,
  });
  const hasNext = items.length > PAGE_SIZE;
  const visibleItems = items.slice(0, PAGE_SIZE);
  const pageHref = (targetPage: number) => {
    const query = new URLSearchParams({ page: String(targetPage) });
    if (q) query.set("q", q);
    if (kindParam) query.set("kind", kindParam);
    return `/o/${organization.slug}/catalog?${query.toString()}`;
  };

  return (
    <main className="app-shell">
      <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">Catálogo · Serviços e Materiais</p>
          <h1>Catálogo</h1>
          <p className="supporting-copy">
            {organization.name} · {visibleItems.length} item(ns) ativo(s)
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
          Ocorreu um erro: {error}
        </div>
      ) : null}

      {/* Novo Item do Catálogo */}
      <section className="workspace-card" aria-labelledby="new-item-title">
        <h2 id="new-item-title">Novo item do catálogo</h2>
        <form action={createCatalogItemAction} className="stack-form">
          <input type="hidden" name="slug" value={organization.slug} />
          <input
            type="hidden"
            name="clientOperationId"
            value={crypto.randomUUID()}
          />

          <div>
            <label htmlFor="code">Código de referência *</label>
            <input
              id="code"
              name="code"
              type="text"
              required
              maxLength={64}
              placeholder="Ex: SRV-COSTURA-01"
            />
          </div>

          <div>
            <label htmlFor="name">Nome do item *</label>
            <input
              id="name"
              name="name"
              type="text"
              required
              maxLength={200}
              placeholder="Ex: Costura Reta Industrial"
            />
          </div>

          <div>
            <label htmlFor="kind">Tipo *</label>
            <select id="kind" name="kind" defaultValue="SERVICE">
              <option value="SERVICE">Serviço</option>
              <option value="MATERIAL">Material descritivo</option>
            </select>
          </div>

          <div>
            <label htmlFor="unit">Unidade de medida *</label>
            <input
              id="unit"
              name="unit"
              type="text"
              required
              maxLength={32}
              defaultValue="UN"
              placeholder="UN, M, KG, H..."
            />
          </div>

          <div>
            <label htmlFor="quantityScale">
              Casas decimais da quantidade (0 a 6) *
            </label>
            <input
              id="quantityScale"
              name="quantityScale"
              type="number"
              min={0}
              max={6}
              defaultValue={0}
              required
            />
          </div>

          <div>
            <label htmlFor="defaultUnitPriceMinor">
              Preço padrão em centavos (opcional)
            </label>
            <input
              id="defaultUnitPriceMinor"
              name="defaultUnitPriceMinor"
              type="number"
              min={0}
              placeholder="Ex: 5000 para R$ 50,00"
            />
          </div>

          <div>
            <label htmlFor="templateConfig">
              Configuração / Checklist JSON (opcional)
            </label>
            <input
              id="templateConfig"
              name="templateConfig"
              type="text"
              defaultValue="{}"
              placeholder="{}"
            />
          </div>

          <button type="submit">Cadastrar no catálogo</button>
        </form>
      </section>

      {/* Lista de itens ativos com busca e filtro */}
      <section className="workspace-card" aria-labelledby="catalog-list-title">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "1rem",
          }}
        >
          <h2 id="catalog-list-title">Itens ativos</h2>
          <div className="action-row">
            <Link
              className={`badge ${!kindFilter ? "badge-qualified" : ""}`}
              href={`/o/${organization.slug}/catalog`}
            >
              Todos
            </Link>
            <Link
              className={`badge ${kindFilter === "SERVICE" ? "badge-open" : ""}`}
              href={`/o/${organization.slug}/catalog?kind=SERVICE`}
            >
              Apenas Serviços
            </Link>
            <Link
              className={`badge ${kindFilter === "MATERIAL" ? "badge-open" : ""}`}
              href={`/o/${organization.slug}/catalog?kind=MATERIAL`}
            >
              Apenas Materiais
            </Link>
          </div>
        </div>

        <form method="GET" className="inline-form">
          {kindParam ? (
            <input type="hidden" name="kind" value={kindParam} />
          ) : null}
          <div>
            <label htmlFor="q">Buscar por nome</label>
            <input
              id="q"
              name="q"
              type="text"
              defaultValue={q ?? ""}
              placeholder="Digite o nome..."
            />
          </div>
          <button type="submit">Buscar</button>
        </form>

        <div className="entity-list">
          {visibleItems.length === 0 ? (
            <p className="empty-state">Nenhum item cadastrado no catálogo.</p>
          ) : (
            visibleItems.map((item) => (
              <article key={item.id} className="entity-card">
                <div>
                  <span className="badge">{item.code}</span>
                  <span
                    className={`badge ${item.kind === "SERVICE" ? "badge-qualified" : "badge-open"}`}
                  >
                    {item.kind}
                  </span>
                  <strong>{item.name}</strong>
                </div>

                <div className="supporting-copy">
                  Unidade: <strong>{item.unit}</strong> (escala{" "}
                  {item.quantityScale}) ·{" "}
                  {item.defaultUnitPriceMinor !== null ? (
                    <span>
                      Preço padrão: R${" "}
                      {formatMoneyMinor(item.defaultUnitPriceMinor)} ·{" "}
                    </span>
                  ) : (
                    <span>Sem preço fixado · </span>
                  )}
                  Template v{item.templateVersion} · Versão {item.version}
                </div>

                {/* Formulário para atualizar nome e arquivar */}
                <details style={{ marginTop: "0.5rem" }}>
                  <summary style={{ cursor: "pointer", fontWeight: 700 }}>
                    Editar / Arquivar
                  </summary>
                  <form
                    action={updateCatalogItemAction}
                    className="stack-form"
                    style={{ marginTop: "0.5rem" }}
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
                    <input type="hidden" name="itemId" value={item.id} />
                    <input
                      type="hidden"
                      name="expectedVersion"
                      value={item.version}
                    />
                    <input type="hidden" name="kind" value={item.kind} />
                    <input type="hidden" name="unit" value={item.unit} />
                    <input
                      type="hidden"
                      name="quantityScale"
                      value={item.quantityScale}
                    />

                    <div>
                      <label>Nome</label>
                      <input
                        name="name"
                        type="text"
                        required
                        defaultValue={item.name}
                      />
                    </div>

                    <div>
                      <label>Preço padrão em centavos</label>
                      <input
                        name="defaultUnitPriceMinor"
                        type="number"
                        min={0}
                        defaultValue={item.defaultUnitPriceMinor ?? ""}
                      />
                    </div>

                    <div className="action-row">
                      <button
                        type="submit"
                        style={{
                          fontSize: "0.85rem",
                          minHeight: "2.2rem",
                          padding: "0.3rem 0.8rem",
                        }}
                      >
                        Salvar alterações
                      </button>
                    </div>
                  </form>

                  <form
                    action={archiveCatalogItemAction}
                    className="inline-form"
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
                    <input type="hidden" name="itemId" value={item.id} />
                    <input
                      type="hidden"
                      name="expectedVersion"
                      value={item.version}
                    />
                    <button
                      className="secondary-button"
                      type="submit"
                      style={{
                        fontSize: "0.85rem",
                        minHeight: "2.2rem",
                        padding: "0.3rem 0.8rem",
                        color: "#c5221f",
                      }}
                    >
                      Arquivar item
                    </button>
                  </form>
                </details>
              </article>
            ))
          )}
        </div>
        {page > 1 || hasNext ? (
          <nav className="action-row" aria-label="Paginação de catálogo">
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
