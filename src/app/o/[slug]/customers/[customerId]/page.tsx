import Link from "next/link";
import { redirect } from "next/navigation";

import {
  addContactAction,
  addServiceLocationAction,
  archiveContactAction,
  archiveCustomerAction,
  archiveServiceLocationAction,
  updateCustomerAction,
} from "@/app/actions/crm";
import { AppShell } from "@/app/components/app-shell";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { PageHeader } from "@/app/components/page-header";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import {
  customerContacts,
  customerHistory,
  customerLocations,
} from "@/server/customers-sales/crm-queries";
import { getApplicationPool } from "@/server/db/pool";

import ui from "@/app/components/workspace.module.css";
import styles from "./detail.module.css";

export const dynamic = "force-dynamic";

type CustomerDetailPageProps = Readonly<{
  params: Promise<{ slug: string; customerId: string }>;
  searchParams: Promise<{ error?: string }>;
}>;

export default async function CustomerDetailPage({
  params,
  searchParams,
}: CustomerDetailPageProps) {
  const session = await requireVerifiedSession().catch(() => null);
  const { slug, customerId } = await params;
  const { error } = await searchParams;

  if (!session) {
    redirect(
      `/login?next=${encodeURIComponent(`/o/${slug}/customers/${customerId}`)}`,
    );
  }

  const pool = getApplicationPool();
  const organization = await resolveOrganizationBySlug(
    pool,
    session.userId,
    slug,
  );
  if (!organization) redirect("/organizations?error=membership_required");

  if (organization.role !== "OWNER" && organization.role !== "MANAGER") {
    redirect(`/o/${encodeURIComponent(slug)}?error=unauthorized`);
  }

  const customer = await customerHistory(
    pool,
    {
      organizationId: organization.id,
      verifiedUserId: session.userId,
    },
    customerId,
  );

  if (!customer) {
    redirect(`/o/${encodeURIComponent(slug)}/customers?error=not_found`);
  }

  const contacts = await customerContacts(
    pool,
    {
      organizationId: organization.id,
      verifiedUserId: session.userId,
    },
    customerId,
  );

  const locations = await customerLocations(
    pool,
    {
      organizationId: organization.id,
      verifiedUserId: session.userId,
    },
    customerId,
  );

  return (
    <AppShell
      organization={organization}
      userEmail={session.email}
      currentPage="customers"
    >
      <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
      <PageHeader
        context="Clientes / Detalhe"
        title={customer.display_name}
        description={`${customer.kind === "BUSINESS" ? "Empresa" : "Pessoa física"} · Versão ${customer.version}`}
        action={
          <Link
            className={ui.secondaryButton}
            href={`/o/${organization.slug}/customers`}
          >
            Voltar à lista
          </Link>
        }
      />
      <div className={styles.identityStatus}>
        <span className={ui.statusNeutral}>
          {customer.status === "ACTIVE" ? "Ativo" : "Arquivado"}
        </span>
      </div>

      {error ? (
        <div className={ui.errorMessage} role="alert">
          Ocorreu um erro: {error}
        </div>
      ) : null}

      <section className={ui.section} aria-labelledby="edit-customer-title">
        <div className={ui.sectionHeader}>
          <div>
            <h2 id="edit-customer-title">Dados cadastrais</h2>
            <p>Informações principais deste cliente.</p>
          </div>
        </div>
        <dl className={styles.facts}>
          <div>
            <dt>Tipo</dt>
            <dd>
              {customer.kind === "BUSINESS" ? "Empresa" : "Pessoa física"}
            </dd>
          </div>
          <div>
            <dt>Documento</dt>
            <dd>{customer.document_number ?? "Não informado"}</dd>
          </div>
          <div>
            <dt>E-mail</dt>
            <dd>{customer.email ?? "Não informado"}</dd>
          </div>
          <div>
            <dt>Telefone</dt>
            <dd>{customer.phone ?? "Não informado"}</dd>
          </div>
        </dl>
        {customer.status === "ACTIVE" ? (
          <>
            <details className={ui.inlineDisclosure}>
              <summary>Editar dados do cliente</summary>
              <div className={ui.disclosureBody}>
                <form
                  action={updateCustomerAction}
                  className={`${ui.form} ${styles.formFields}`}
                >
                  <input type="hidden" name="slug" value={organization.slug} />
                  <input
                    type="hidden"
                    name="clientOperationId"
                    value={crypto.randomUUID()}
                  />
                  <input type="hidden" name="customerId" value={customer.id} />
                  <input
                    type="hidden"
                    name="expectedVersion"
                    value={customer.version}
                  />

                  <div>
                    <label htmlFor="displayName">Nome / Razão Social</label>
                    <input
                      id="displayName"
                      name="displayName"
                      type="text"
                      required
                      maxLength={200}
                      defaultValue={customer.display_name}
                    />
                  </div>

                  <div>
                    <label htmlFor="kind">Tipo</label>
                    <select id="kind" name="kind" defaultValue={customer.kind}>
                      <option value="BUSINESS">
                        Pessoa Jurídica (Empresa)
                      </option>
                      <option value="PERSON">Pessoa Física</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="email">E-mail</label>
                    <input
                      id="email"
                      name="email"
                      type="email"
                      defaultValue={customer.email ?? ""}
                    />
                  </div>

                  <div>
                    <label htmlFor="phone">Telefone</label>
                    <input
                      id="phone"
                      name="phone"
                      type="text"
                      defaultValue={customer.phone ?? ""}
                    />
                  </div>

                  <div>
                    <label htmlFor="documentNumber">CPF / CNPJ</label>
                    <input
                      id="documentNumber"
                      name="documentNumber"
                      type="text"
                      defaultValue={customer.document_number ?? ""}
                    />
                  </div>

                  <div className={ui.formActions}>
                    <button className={ui.primaryButton} type="submit">
                      Salvar alterações
                    </button>
                  </div>
                </form>
              </div>
            </details>

            <form
              action={archiveCustomerAction}
              className={styles.archiveAction}
            >
              <input type="hidden" name="slug" value={organization.slug} />
              <input
                type="hidden"
                name="clientOperationId"
                value={crypto.randomUUID()}
              />
              <input type="hidden" name="customerId" value={customer.id} />
              <input
                type="hidden"
                name="expectedVersion"
                value={customer.version}
              />
              <button className={ui.dangerButton} type="submit">
                Arquivar cliente
              </button>
            </form>
          </>
        ) : null}
      </section>

      <section className={ui.section} aria-labelledby="contacts-title">
        <div className={ui.sectionHeader}>
          <div>
            <h2 id="contacts-title">Contatos ({contacts.length})</h2>
            <p>Pessoas vinculadas ao cliente.</p>
          </div>
        </div>

        {customer.status === "ACTIVE" ? (
          <details className={ui.inlineDisclosure}>
            <summary>Adicionar contato</summary>
            <div className={ui.disclosureBody}>
              <form
                action={addContactAction}
                className={`${ui.form} ${styles.formFields}`}
              >
                <input type="hidden" name="slug" value={organization.slug} />
                <input
                  type="hidden"
                  name="clientOperationId"
                  value={crypto.randomUUID()}
                />
                <input type="hidden" name="customerId" value={customer.id} />

                <div>
                  <label htmlFor="contactName">Nome do contato *</label>
                  <input
                    id="contactName"
                    name="name"
                    type="text"
                    required
                    maxLength={200}
                    placeholder="Ex: João Silva"
                  />
                </div>

                <div>
                  <label htmlFor="contactEmail">E-mail</label>
                  <input
                    id="contactEmail"
                    name="email"
                    type="email"
                    placeholder="joao@empresa.com"
                  />
                </div>

                <div>
                  <label htmlFor="contactPhone">Telefone</label>
                  <input
                    id="contactPhone"
                    name="phone"
                    type="text"
                    placeholder="(43) 98888-7777"
                  />
                </div>

                <div className={styles.checkboxRow}>
                  <label>
                    <input
                      type="checkbox"
                      name="operationalVisible"
                      value="true"
                      defaultChecked
                    />{" "}
                    Visível para operação em campo
                  </label>
                </div>

                <div className={ui.formActions}>
                  <button className={ui.primaryButton} type="submit">
                    Adicionar contato
                  </button>
                </div>
              </form>
            </div>
          </details>
        ) : null}

        <div className={styles.relatedList}>
          {contacts.length === 0 ? (
            <p className={styles.emptyRelated}>Nenhum contato cadastrado.</p>
          ) : (
            contacts.map((contact) => (
              <article key={contact.id} className={styles.relatedItem}>
                <div className={styles.relatedHeading}>
                  <strong>{contact.name}</strong>
                  <span className={ui.statusNeutral}>
                    {contact.status === "ACTIVE" ? "Ativo" : "Arquivado"}
                  </span>
                </div>
                <div className={styles.relatedMeta}>
                  {contact.email ? <span>{contact.email} </span> : null}
                  {contact.phone ? <span>· {contact.phone}</span> : null}
                </div>
                {contact.status === "ACTIVE" ? (
                  <form
                    action={archiveContactAction}
                    className={styles.relatedAction}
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
                      name="customerId"
                      value={customer.id}
                    />
                    <input type="hidden" name="contactId" value={contact.id} />
                    <input
                      type="hidden"
                      name="expectedVersion"
                      value={contact.version}
                    />
                    <button className={ui.dangerButton} type="submit">
                      Arquivar contato
                    </button>
                  </form>
                ) : null}
              </article>
            ))
          )}
        </div>
      </section>

      <section className={ui.section} aria-labelledby="locations-title">
        <div className={ui.sectionHeader}>
          <div>
            <h2 id="locations-title">Locais de serviço ({locations.length})</h2>
            <p>Endereços usados na operação.</p>
          </div>
        </div>

        {customer.status === "ACTIVE" ? (
          <details className={ui.inlineDisclosure}>
            <summary>Adicionar local de serviço</summary>
            <div className={ui.disclosureBody}>
              <form
                action={addServiceLocationAction}
                className={`${ui.form} ${styles.formFields}`}
              >
                <input type="hidden" name="slug" value={organization.slug} />
                <input
                  type="hidden"
                  name="clientOperationId"
                  value={crypto.randomUUID()}
                />
                <input type="hidden" name="customerId" value={customer.id} />

                <div>
                  <label htmlFor="locationLabel">
                    Identificação / Rótulo *
                  </label>
                  <input
                    id="locationLabel"
                    name="label"
                    type="text"
                    required
                    placeholder="Ex: Matriz / Galpão 2"
                  />
                </div>

                <div>
                  <label htmlFor="addressLine">Endereço *</label>
                  <input
                    id="addressLine"
                    name="addressLine"
                    type="text"
                    required
                    placeholder="Rua das Indústrias, 500"
                  />
                </div>

                <div>
                  <label htmlFor="city">Cidade *</label>
                  <input
                    id="city"
                    name="city"
                    type="text"
                    required
                    defaultValue="Apucarana"
                  />
                </div>

                <div>
                  <label htmlFor="region">UF / Estado *</label>
                  <input
                    id="region"
                    name="region"
                    type="text"
                    required
                    defaultValue="PR"
                  />
                </div>

                <div>
                  <label htmlFor="postalCode">CEP</label>
                  <input
                    id="postalCode"
                    name="postalCode"
                    type="text"
                    placeholder="86800-000"
                  />
                </div>

                <div>
                  <label htmlFor="instructions">Instruções de acesso</label>
                  <input
                    id="instructions"
                    name="instructions"
                    type="text"
                    placeholder="Entrada pelo portão lateral"
                  />
                </div>

                <div className={ui.formActions}>
                  <button className={ui.primaryButton} type="submit">
                    Adicionar local
                  </button>
                </div>
              </form>
            </div>
          </details>
        ) : null}

        <div className={styles.relatedList}>
          {locations.length === 0 ? (
            <p className={styles.emptyRelated}>
              Nenhum local de serviço cadastrado.
            </p>
          ) : (
            locations.map((loc) => (
              <article key={loc.id} className={styles.relatedItem}>
                <div className={styles.relatedHeading}>
                  <strong>{loc.label}</strong>
                  <span className={ui.statusNeutral}>
                    {loc.status === "ACTIVE" ? "Ativo" : "Arquivado"}
                  </span>
                </div>
                <div className={styles.relatedMeta}>
                  {loc.address_line}, {loc.city} - {loc.region}
                  {loc.postal_code ? ` (CEP: ${loc.postal_code})` : ""}
                  {loc.instructions ? ` · Obs: ${loc.instructions}` : ""}
                </div>
                {loc.status === "ACTIVE" ? (
                  <form
                    action={archiveServiceLocationAction}
                    className={styles.relatedAction}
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
                      name="customerId"
                      value={customer.id}
                    />
                    <input type="hidden" name="locationId" value={loc.id} />
                    <input
                      type="hidden"
                      name="expectedVersion"
                      value={loc.version}
                    />
                    <button className={ui.dangerButton} type="submit">
                      Arquivar local
                    </button>
                  </form>
                ) : null}
              </article>
            ))
          )}
        </div>
      </section>
    </AppShell>
  );
}
