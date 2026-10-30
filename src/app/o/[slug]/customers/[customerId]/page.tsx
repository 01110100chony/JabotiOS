import { CustomerMemory } from "@/app/components/customer-memory";
import { customerContext } from "@/server/customers-sales/customer-context";
import { recordLink, recordReturnPath } from "@/app/navigation-context";
import { RecordBack } from "@/app/components/work-relations";
import { OperationKey } from "@/app/components/operation-key";
import { CommandForm } from "@/app/components/command-form";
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
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import {
  customerContacts,
  customerHistory,
  customerLocations,
} from "@/server/customers-sales/crm-queries";
import { getApplicationPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";

type CustomerDetailPageProps = Readonly<{
  params: Promise<{ slug: string; customerId: string }>;
  searchParams: Promise<{
    error?: string;
    returnTo?: string;
    historyType?: string;
    historyAfter?: string;
  }>;
}>;

export default async function CustomerDetailPage({
  params,
  searchParams,
}: CustomerDetailPageProps) {
  const session = await requireVerifiedSession().catch(() => null);
  const { slug, customerId } = await params;
  const search = await searchParams;
  const { error, returnTo } = search;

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

  const base = `/o/${organization.slug}`;
  const cleanReturn = recordReturnPath(returnTo, base) ?? undefined;
  const memoryParams = new URLSearchParams();
  if (search.historyType) memoryParams.set("historyType", search.historyType);
  if (search.historyAfter)
    memoryParams.set("historyAfter", search.historyAfter);
  const current = recordLink(
    `${base}/customers/${customerId}${memoryParams.size ? `?${memoryParams}` : ""}`,
    cleanReturn,
    base,
  );
  let memory: Awaited<ReturnType<typeof customerContext>> = null;
  let historyError = false;
  try {
    memory = await customerContext(pool, {
      organizationId: organization.id,
      verifiedUserId: session.userId,
      customerId,
      ...(search.historyType ? { filter: search.historyType } : {}),
      ...(search.historyAfter ? { cursor: search.historyAfter } : {}),
    });
  } catch (cause) {
    if (
      cause instanceof Error &&
      [
        "INVALID_CUSTOMER_HISTORY_FILTER",
        "INVALID_CUSTOMER_HISTORY_CURSOR",
      ].includes(cause.message)
    )
      historyError = true;
    else throw cause;
  }
  return (
    <main className="app-shell detail-page customer-detail">
      <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">Cliente · Contexto e histórico</p>
          <h1>{customer.display_name}</h1>
          <p className="supporting-copy">
            {customer.kind === "BUSINESS" ? "Empresa" : "Pessoa física"} ·{" "}
            <span
              className={`badge ${customer.status === "ACTIVE" ? "badge-open" : "badge-closed"}`}
            >
              {customer.status === "ACTIVE"
                ? "Ativo"
                : customer.status === "ARCHIVED"
                  ? "Arquivado"
                  : "Anonimizado"}
            </span>
          </p>
        </div>
        <Link
          className="secondary-button"
          href={`/o/${organization.slug}/customers`}
        >
          Voltar à lista
        </Link>
      </header>

      <RecordBack
        base={`/o/${organization.slug}`}
        returnTo={returnTo}
        fallback={`/o/${organization.slug}/customers`}
        label="Voltar aos clientes"
      />
      {error ? (
        <div className="form-message" role="alert">
          Ocorreu um erro: {error}
        </div>
      ) : null}

      <section
        className="workspace-card"
        aria-labelledby="customer-contact-summary-title"
      >
        <h2 id="customer-contact-summary-title">
          Antes do próximo atendimento
        </h2>
        {customer.phone ? (
          <p>
            Telefone do cadastro:{" "}
            <a
              className="record-link"
              href={`tel:${customer.phone.replace(/[^+0-9]/gu, "")}`}
            >
              {customer.phone}
            </a>
          </p>
        ) : null}
        {customer.email ? (
          <p>
            E-mail do cadastro:{" "}
            <a
              className="record-link"
              href={`mailto:${encodeURIComponent(customer.email)}`}
            >
              {customer.email}
            </a>
          </p>
        ) : null}
        {!customer.phone && !customer.email ? (
          <p>
            O cadastro principal ainda não tem telefone nem e-mail. Consulte os
            contatos abaixo.
          </p>
        ) : null}
        <a className="record-link" href="#customer-registration">
          Consultar ou editar cadastro, contatos e locais
        </a>
      </section>
      {memory ? (
        <CustomerMemory
          context={memory}
          base={base}
          current={current}
          timezone={organization.timezone}
          customerId={customerId}
          returnTo={cleanReturn}
        />
      ) : null}
      {historyError ? (
        <section className="workspace-card" role="alert">
          <h2>Histórico não consultado</h2>
          <p>
            O filtro ou a página informada é inválida. Os dados cadastrais
            continuam disponíveis.
          </p>
          <Link
            className="record-link"
            href={recordLink(
              `${base}/customers/${customerId}#customer-history`,
              cleanReturn,
              base,
            )}
          >
            Reabrir o histórico do cliente
          </Link>
        </section>
      ) : null}
      <details id="customer-registration" className="customer-registration">
        <summary>Dados cadastrais, contatos e locais</summary>
        {customer.status === "ACTIVE" ? (
          <section
            className="workspace-card"
            aria-labelledby="edit-customer-title"
          >
            <h2 id="edit-customer-title">Editar dados do cliente</h2>
            <CommandForm
              messages={{}}
              action={updateCustomerAction}
              className="stack-form"
            >
              <input type="hidden" name="slug" value={organization.slug} />
              <OperationKey initialValue={crypto.randomUUID()} />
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

              <div className="action-row">
                <button type="submit">Salvar alterações</button>
              </div>
            </CommandForm>

            <CommandForm
              messages={{}}
              action={archiveCustomerAction}
              className="inline-form"
            >
              <input type="hidden" name="slug" value={organization.slug} />
              <OperationKey initialValue={crypto.randomUUID()} />
              <input type="hidden" name="customerId" value={customer.id} />
              <input
                type="hidden"
                name="expectedVersion"
                value={customer.version}
              />
              <button
                className="secondary-button"
                type="submit"
                style={{ color: "var(--negative)" }}
              >
                Arquivar cliente
              </button>
            </CommandForm>
          </section>
        ) : null}

        {/* Contatos */}
        <section className="workspace-card" aria-labelledby="contacts-title">
          <h2 id="contacts-title">Contatos ({contacts.length})</h2>

          {customer.status === "ACTIVE" ? (
            <CommandForm
              messages={{}}
              action={addContactAction}
              className="stack-form"
            >
              <input type="hidden" name="slug" value={organization.slug} />
              <OperationKey initialValue={crypto.randomUUID()} />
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

              <div>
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

              <button type="submit">Adicionar contato</button>
            </CommandForm>
          ) : null}

          <div className="entity-list">
            {contacts.length === 0 ? (
              <p className="empty-state">Nenhum contato cadastrado.</p>
            ) : (
              contacts.map((contact) => (
                <article key={contact.id} className="entity-card">
                  <div>
                    <strong>{contact.name}</strong>
                    <span
                      className={`badge ${contact.status === "ACTIVE" ? "badge-open" : "badge-closed"}`}
                    >
                      {contact.status}
                    </span>
                  </div>
                  <div className="supporting-copy">
                    {contact.email ? <span>{contact.email} </span> : null}
                    {contact.phone ? <span>· {contact.phone}</span> : null}
                  </div>
                  {contact.status === "ACTIVE" ? (
                    <CommandForm
                      messages={{}}
                      action={archiveContactAction}
                      className="inline-form"
                    >
                      <input
                        type="hidden"
                        name="slug"
                        value={organization.slug}
                      />
                      <OperationKey initialValue={crypto.randomUUID()} />
                      <input
                        type="hidden"
                        name="customerId"
                        value={customer.id}
                      />
                      <input
                        type="hidden"
                        name="contactId"
                        value={contact.id}
                      />
                      <input
                        type="hidden"
                        name="expectedVersion"
                        value={contact.version}
                      />
                      <button
                        className="secondary-button"
                        type="submit"
                        style={{ fontSize: "0.8rem", minHeight: "2rem" }}
                      >
                        Arquivar contato
                      </button>
                    </CommandForm>
                  ) : null}
                </article>
              ))
            )}
          </div>
        </section>

        {/* Locais de Serviço */}
        <section className="workspace-card" aria-labelledby="locations-title">
          <h2 id="locations-title">Locais de Serviço ({locations.length})</h2>

          {customer.status === "ACTIVE" ? (
            <CommandForm
              messages={{}}
              action={addServiceLocationAction}
              className="stack-form"
            >
              <input type="hidden" name="slug" value={organization.slug} />
              <OperationKey initialValue={crypto.randomUUID()} />
              <input type="hidden" name="customerId" value={customer.id} />

              <div>
                <label htmlFor="locationLabel">Identificação / Rótulo *</label>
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

              <button type="submit">Adicionar local</button>
            </CommandForm>
          ) : null}

          <div className="entity-list">
            {locations.length === 0 ? (
              <p className="empty-state">Nenhum local de serviço cadastrado.</p>
            ) : (
              locations.map((loc) => (
                <article key={loc.id} className="entity-card">
                  <div>
                    <strong>{loc.label}</strong>
                    <span
                      className={`badge ${loc.status === "ACTIVE" ? "badge-open" : "badge-closed"}`}
                    >
                      {loc.status}
                    </span>
                  </div>
                  <div className="supporting-copy">
                    {loc.address_line}, {loc.city} - {loc.region}
                    {loc.postal_code ? ` (CEP: ${loc.postal_code})` : ""}
                    {loc.instructions ? ` · Obs: ${loc.instructions}` : ""}
                  </div>
                  {loc.status === "ACTIVE" ? (
                    <CommandForm
                      messages={{}}
                      action={archiveServiceLocationAction}
                      className="inline-form"
                    >
                      <input
                        type="hidden"
                        name="slug"
                        value={organization.slug}
                      />
                      <OperationKey initialValue={crypto.randomUUID()} />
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
                      <button
                        className="secondary-button"
                        type="submit"
                        style={{ fontSize: "0.8rem", minHeight: "2rem" }}
                      >
                        Arquivar local
                      </button>
                    </CommandForm>
                  ) : null}
                </article>
              ))
            )}
          </div>
        </section>
      </details>
    </main>
  );
}
