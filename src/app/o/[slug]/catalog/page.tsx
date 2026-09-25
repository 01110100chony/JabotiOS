import Link from "next/link";
import { redirect } from "next/navigation";

import {
  archiveCatalogItemAction,
  createCatalogItemAction,
  updateCatalogItemAction,
} from "@/app/actions/catalog";
import { AppShell } from "@/app/components/app-shell";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { PageHeader } from "@/app/components/page-header";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { activeCatalog } from "@/server/customers-sales/catalog-queries";
import { getApplicationPool } from "@/server/db/pool";
import { formatMoneyMinor } from "@/server/finance/money";

import workspace from "@/app/components/workspace.module.css";
import styles from "./catalog.module.css";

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

function formatBrlMinor(value: string): string {
  const [major = "0", cents = "00"] = formatMoneyMinor(value).split(",");
  return "R$ " + major.replace(/\B(?=(\d{3})+(?!\d))/gu, ".") + "," + cents;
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

  const kindHref = (kind: "SERVICE" | "MATERIAL" | undefined) => {
    const base = "/o/" + organization.slug + "/catalog";
    return kind ? base + "?kind=" + kind : base;
  };

  return (
    <AppShell
      organization={organization}
      userEmail={session.email}
      currentPage="catalog"
    >
      <ClientScopeCleaner scope={session.userId + ":" + organization.id} />
      <PageHeader
        context="Gestão"
        title="Catálogo"
        description="Serviços e materiais descritivos ativos."
      />
      {error ? (
        <div className={workspace.errorMessage} role="alert">
          Não foi possível processar o item. Revise os dados e tente novamente.
        </div>
      ) : null}

      <details
        className={workspace.disclosure}
        open={visibleItems.length === 0 && !q}
      >
        <summary>Novo item do catálogo</summary>
        <div className={workspace.disclosureBody}>
          <form action={createCatalogItemAction} className={workspace.form}>
            <input type="hidden" name="slug" value={organization.slug} />
            <input
              type="hidden"
              name="clientOperationId"
              value={crypto.randomUUID()}
            />
            <div className={workspace.field}>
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
            <div className={workspace.field}>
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
            <div className={workspace.field}>
              <label htmlFor="kind">Tipo *</label>
              <select id="kind" name="kind" defaultValue="SERVICE">
                <option value="SERVICE">Serviço</option>
                <option value="MATERIAL">Material descritivo</option>
              </select>
            </div>
            <div className={workspace.field}>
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
            <div className={workspace.field}>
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
              <p className={workspace.fieldHelp}>
                UN: 0 · M e KG: 3 · H: 2. Outras unidades: escolha de 0 a 6.
              </p>
            </div>
            <div className={workspace.field}>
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
              <p className={workspace.fieldHelp}>
                Valor de entrada em centavos de BRL.
              </p>
            </div>
            <div className={workspace.fieldWide}>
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
            <div className={workspace.formActions}>
              <button className={workspace.primaryButton} type="submit">
                Cadastrar no catálogo
              </button>
            </div>
          </form>
        </div>
      </details>

      <section
        className={workspace.section}
        aria-labelledby="catalog-list-title"
      >
        <div className={workspace.sectionHeader}>
          <div>
            <h2 id="catalog-list-title">Itens ativos</h2>
            <p>{visibleItems.length} nesta página</p>
          </div>
          <nav className={workspace.filterNav} aria-label="Filtrar catálogo">
            <Link
              className={
                workspace.filterLink +
                (!kindParam ? " " + workspace.filterActive : "")
              }
              href={kindHref(undefined)}
              aria-current={!kindParam ? "page" : undefined}
            >
              Todos
            </Link>
            <Link
              className={
                workspace.filterLink +
                (kindParam === "SERVICE" ? " " + workspace.filterActive : "")
              }
              href={kindHref("SERVICE")}
              aria-current={kindParam === "SERVICE" ? "page" : undefined}
            >
              Serviços
            </Link>
            <Link
              className={
                workspace.filterLink +
                (kindParam === "MATERIAL" ? " " + workspace.filterActive : "")
              }
              href={kindHref("MATERIAL")}
              aria-current={kindParam === "MATERIAL" ? "page" : undefined}
            >
              Materiais
            </Link>
          </nav>
        </div>
        <form method="GET" className={styles.searchForm} role="search">
          {kindParam ? (
            <input type="hidden" name="kind" value={kindParam} />
          ) : null}
          <label htmlFor="q">Buscar por nome</label>
          <div className={styles.searchControls}>
            <input
              id="q"
              name="q"
              type="search"
              defaultValue={q ?? ""}
              placeholder="Digite o início do nome"
            />
            <button className={workspace.secondaryButton} type="submit">
              Buscar
            </button>
          </div>
        </form>

        {visibleItems.length === 0 ? (
          <div className={workspace.emptyState}>
            <h3>
              {q || kindParam ? "Nenhum item encontrado" : "Catálogo vazio"}
            </h3>
            <p>
              {q || kindParam
                ? "Ajuste a busca ou o filtro para ver outros itens."
                : "Cadastre o primeiro serviço ou material descritivo."}
            </p>
          </div>
        ) : (
          <div
            className={styles.table}
            role="table"
            aria-label="Itens ativos do catálogo"
          >
            <div className={styles.tableHeader} role="row">
              <span role="columnheader">Código / Nome</span>
              <span role="columnheader">Tipo</span>
              <span role="columnheader">Unidade</span>
              <span role="columnheader">Preço padrão</span>
              <span role="columnheader">Ações</span>
            </div>
            {visibleItems.map((item) => (
              <article key={item.id} className={styles.item} role="row">
                <div className={styles.identity} role="cell">
                  <span className={styles.code}>{item.code}</span>
                  <strong>{item.name}</strong>
                </div>
                <div className={styles.kind} role="cell">
                  <span className={workspace.statusNeutral}>
                    {item.kind === "SERVICE" ? "Serviço" : "Material"}
                  </span>
                </div>
                <div className={styles.unit} role="cell">
                  {item.unit}
                  <span> · escala {item.quantityScale}</span>
                </div>
                <div className={styles.price} role="cell">
                  {item.defaultUnitPriceMinor === null
                    ? "Sem preço fixado"
                    : formatBrlMinor(item.defaultUnitPriceMinor)}
                </div>
                <div className={styles.actions} role="cell">
                  <details className={styles.editDisclosure}>
                    <summary>Editar</summary>
                    <div className={styles.editor}>
                      <p className={styles.version}>
                        Template v{item.templateVersion} · Versão {item.version}
                      </p>
                      <form
                        action={updateCatalogItemAction}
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
                        <div className={workspace.field}>
                          <label htmlFor={"edit-name-" + item.id}>Nome</label>
                          <input
                            id={"edit-name-" + item.id}
                            name="name"
                            type="text"
                            required
                            defaultValue={item.name}
                          />
                        </div>
                        <div className={workspace.field}>
                          <label htmlFor={"edit-price-" + item.id}>
                            Preço padrão em centavos
                          </label>
                          <input
                            id={"edit-price-" + item.id}
                            name="defaultUnitPriceMinor"
                            type="number"
                            min={0}
                            defaultValue={item.defaultUnitPriceMinor ?? ""}
                          />
                        </div>
                        <div className={workspace.formActions}>
                          <button
                            className={workspace.primaryButton}
                            type="submit"
                          >
                            Salvar alterações
                          </button>
                        </div>
                      </form>
                      <details className={styles.archiveDisclosure}>
                        <summary>Arquivar item</summary>
                        <form action={archiveCatalogItemAction}>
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
                            className={workspace.dangerButton}
                            type="submit"
                          >
                            Confirmar arquivamento
                          </button>
                        </form>
                      </details>
                    </div>
                  </details>
                </div>
              </article>
            ))}
          </div>
        )}

        {page > 1 || hasNext ? (
          <nav
            className={workspace.pagination}
            aria-label="Paginação de catálogo"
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
