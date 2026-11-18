import { recordLink } from "@/app/navigation-context";
import { OperationKey } from "@/app/components/operation-key";
import { CommandForm } from "@/app/components/command-form";
import { CreatePanel, SubmitButton } from "@/app/components/create-panel";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createQuoteAction } from "@/app/actions/quotes";
import { quoteErrorMessage } from "@/app/actions/quote-input";
import { quoteStatusLabel } from "@/app/components/quote-presentation";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { customerSearch } from "@/server/customers-sales/crm-queries";
import { quoteOpportunities } from "@/server/customers-sales/quote-queries";
import { formatBrl } from "@/server/files/quote-pdf";
import { getApplicationPool } from "@/server/db/pool";
export const dynamic = "force-dynamic";
export default async function QuotesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string; page?: string }>;
}) {
  const { slug } = await params,
    search = await searchParams,
    session = await requireVerifiedSession().catch(() => null);
  if (!session)
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/quotes`)}`);
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role !== "OWNER" && org.role !== "MANAGER")
    return (
      <main className="app-shell">
        <h1>Acesso negado</h1>
        <Link href={`/o/${org.slug}`}>Voltar</Link>
      </main>
    );
  const n = Number(search.page),
    page = Number.isSafeInteger(n) && n > 0 ? n : 1,
    identity = { organizationId: org.id, verifiedUserId: session.userId };
  const [quotes, customers] = await Promise.all([
    quoteOpportunities(pool, {
      ...identity,
      limit: 26,
      offset: (page - 1) * 25,
    }),
    customerSearch(pool, identity, { status: "ACTIVE" }),
  ]);
  const error = quoteErrorMessage(search.error);
  const base = `/o/${org.slug}`,
    listContext = `${base}/quotes?page=${page}`;
  return (
    <main className="app-shell">
      <ClientScopeCleaner scope={`${session.userId}:${org.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>Orçamentos</h1>
          <p className="supporting-copy">
            Uma oportunidade, com suas revisões e o aceite preservado.
          </p>
        </div>
        <Link href={`/o/${org.slug}`}>Voltar</Link>
      </header>

      {error ? (
        <p role="alert" className="form-message">
          {error}
        </p>
      ) : null}
      <CreatePanel title="Novo orçamento" trigger="Novo orçamento">
        {customers.items.length ? (
          <CommandForm
            messages={{}}
            action={createQuoteAction}
            className="stack-form"
          >
            <input type="hidden" name="slug" value={org.slug} />
            <OperationKey initialValue={crypto.randomUUID()} />
            <label htmlFor="customerId">Cliente</label>
            <select id="customerId" name="customerId" required>
              {customers.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name}
                </option>
              ))}
            </select>
            <label htmlFor="terms">Condições comerciais</label>
            <textarea id="terms" name="terms" maxLength={10000} />
            <SubmitButton>Criar orçamento</SubmitButton>
          </CommandForm>
        ) : (
          <p>
            <Link href={`/o/${org.slug}/customers`}>
              Cadastre um cliente para começar.
            </Link>
          </p>
        )}
      </CreatePanel>
      <section className="workspace-card" aria-labelledby="opportunities-title">
        <h2 id="opportunities-title">Oportunidades</h2>
        {quotes.length ? (
          <ul className="quote-items">
            {quotes.slice(0, 25).map((q) => (
              <li key={q.series_id}>
                <Link
                  href={recordLink(
                    `${base}/quotes/${q.quote_id}`,
                    listContext,
                    base,
                  )}
                >
                  {q.public_number} · {q.customer_name_snapshot}
                </Link>
                <p>
                  Revisão {q.revision_no} · {quoteStatusLabel(q.status)} ·{" "}
                  {formatBrl(q.total_minor)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>Nenhum orçamento nesta página.</p>
        )}
        <div className="quote-actions">
          {page > 1 ? <Link href={`?page=${page - 1}`}>Anterior</Link> : null}
          {quotes.length > 25 ? (
            <Link href={`?page=${page + 1}`}>Próxima</Link>
          ) : null}
        </div>
      </section>
    </main>
  );
}
