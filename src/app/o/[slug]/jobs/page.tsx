import { recordLink } from "@/app/navigation-context";
import { OperationKey } from "@/app/components/operation-key";
import { CommandForm } from "@/app/components/command-form";
import { CreatePanel, SubmitButton } from "@/app/components/create-panel";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { assignedJobs, jobHistory } from "@/server/execution/field-queries";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import { createJobAction } from "@/app/actions/field";
import {
  fieldStatusLabel,
  fieldErrorMessage,
} from "@/app/components/field-controls";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
export const dynamic = "force-dynamic";
export default async function JobsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string; customer?: string; page?: string }>;
}) {
  const { slug } = await params,
    filter = await searchParams,
    session = await requireVerifiedSession().catch(() => null);
  if (!session)
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/jobs`)}`);
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  const identity = { organizationId: org.id, verifiedUserId: session.userId },
    management = org.role !== "WORKER",
    page = Math.max(1, Math.floor(Number(filter.page) || 1)),
    jobs = filter.customer
      ? await jobHistory(pool, { ...identity, customerId: filter.customer })
      : await assignedJobs(pool, {
          ...identity,
          limit: 25,
          offset: (page - 1) * 25,
        }),
    customers = management
      ? await customerSearch(pool, identity, { status: "ACTIVE", limit: 100 })
      : { items: [], total: 0 },
    error = fieldErrorMessage(filter.error);
  const base = `/o/${org.slug}`,
    listContext = `${base}/jobs?page=${page}${filter.customer ? `&customer=${encodeURIComponent(filter.customer)}` : ""}`;
  return (
    <main className="app-shell">
      <ClientScopeCleaner scope={`${session.userId}:${org.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>{management ? "Serviços de campo" : "Meus serviços"}</h1>
          <p>{org.timezone}</p>
        </div>
        <Link href={`/o/${org.slug}`}>Início</Link>
      </header>

      {error ? (
        <p role="alert" className="error-message">
          {error}
        </p>
      ) : null}
      <section className="workspace-card" aria-labelledby="jobs-title">
        <h2 id="jobs-title">
          {filter.customer ? "Histórico do cliente" : "Serviços abertos"}
        </h2>
        {jobs.length ? (
          <ul className="entity-list">
            {jobs.map((j) => (
              <li key={j.id} className="entity-card">
                <Link
                  href={recordLink(`${base}/jobs/${j.id}`, listContext, base)}
                >
                  <strong>{j.title}</strong>
                </Link>
                <span>
                  {j.public_number} · {fieldStatusLabel(j.status)}
                </span>
                <p>{j.address_snapshot}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p>Nenhum serviço disponível neste escopo.</p>
        )}
        {!filter.customer ? (
          <div className="action-row">
            {page > 1 ? (
              <Link href={`?page=${page - 1}`}>Página anterior</Link>
            ) : null}
            {jobs.length === 25 ? (
              <Link href={`?page=${page + 1}`}>Próxima página</Link>
            ) : null}
          </div>
        ) : null}
      </section>
      {management ? (
        <CreatePanel title="Novo serviço" trigger="Novo serviço">
          <CommandForm
            messages={{}}
            action={createJobAction}
            className="stack-form"
          >
            <input type="hidden" name="slug" value={org.slug} />
            <OperationKey initialValue={crypto.randomUUID()} />
            <label htmlFor="customerId">Cliente</label>
            <select id="customerId" name="customerId" required>
              <option value="">Selecione</option>
              {customers.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name}
                </option>
              ))}
            </select>
            <label htmlFor="title">Título do serviço</label>
            <input id="title" name="title" required maxLength={200} />
            <label htmlFor="description">Descrição operacional</label>
            <textarea id="description" name="description" maxLength={10000} />
            <label htmlFor="addressSnapshot">Endereço do atendimento</label>
            <textarea
              id="addressSnapshot"
              name="addressSnapshot"
              maxLength={10000}
            />
            <label htmlFor="evidenceRequiredCount">
              Evidências obrigatórias
            </label>
            <input
              id="evidenceRequiredCount"
              name="evidenceRequiredCount"
              type="number"
              min="0"
              max="50"
              defaultValue="0"
              required
            />
            <SubmitButton>Criar serviço</SubmitButton>
          </CommandForm>
          {customers.total > 100 ? (
            <p>
              Exibindo os primeiros 100 clientes ativos. Abra uma demanda do
              cliente para converter em serviço.
            </p>
          ) : null}
        </CreatePanel>
      ) : null}
    </main>
  );
}
