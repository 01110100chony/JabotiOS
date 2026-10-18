import Link from "next/link";
import { redirect } from "next/navigation";

import { logoutAction } from "@/app/actions/auth";
import { chooseOrganizationAction } from "@/app/actions/organization";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import {
  myOrganizationChoices,
  resolveOrganizationBySlug,
} from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";

type OrganizationPageProps = Readonly<{
  params: Promise<{ slug: string }>;
}>;

export default async function OrganizationPage({
  params,
}: OrganizationPageProps) {
  const session = await requireVerifiedSession().catch(() => null);
  const { slug } = await params;
  if (!session) redirect(`/login?next=${encodeURIComponent(`/o/${slug}`)}`);

  const pool = getApplicationPool();
  const organization = await resolveOrganizationBySlug(
    pool,
    session.userId,
    slug,
  );
  if (!organization) redirect("/organizations?error=membership_required");
  const choices = await myOrganizationChoices(pool, session.userId);

  return (
    <main className="app-shell">
      <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
      <header className="shell-header">
        <div>
          <p className="eyebrow">Organization ativa</p>
          <h1>{organization.name}</h1>
          <p className="supporting-copy">
            {organization.role} · {organization.timezone}
          </p>
        </div>
        <form action={logoutAction}>
          <button className="secondary-button" type="submit">
            Sair
          </button>
        </form>
      </header>

      <nav className="shell-nav" aria-label="Navegação principal">
        <Link href={`/o/${organization.slug}`}>Visão geral</Link>
        <Link href={`/o/${organization.slug}/jobs`}>Serviços</Link>
        <Link href={`/o/${organization.slug}/orders`}>Produção têxtil</Link>
        <Link href={`/o/${organization.slug}/calendar`}>Agenda</Link>
        {organization.role === "OWNER" || organization.role === "MANAGER" ? (
          <>
            <Link href={`/o/${organization.slug}/customers`}>Clientes</Link>
            <Link href={`/o/${organization.slug}/intake`}>Demandas</Link>
            <Link href={`/o/${organization.slug}/catalog`}>Catálogo</Link>
            <Link href={`/o/${organization.slug}/quotes`}>Orçamentos</Link>
            <Link href={`/o/${organization.slug}/receivables`}>
              Contas a receber
            </Link>
            <Link href={`/o/${organization.slug}/payments`}>Recebimentos</Link>
          </>
        ) : null}
        {organization.role === "OWNER" ? (
          <Link href={`/o/${organization.slug}/settings`}>Configurações</Link>
        ) : null}
      </nav>

      <section className="workspace-card">
        <h2>Área de trabalho pronta</h2>
        <p>
          O acesso foi revalidado para esta organization. Os módulos de negócio
          entram nos próximos milestones.
        </p>
      </section>

      {choices.length > 1 ? (
        <section className="workspace-card" aria-labelledby="switch-title">
          <h2 id="switch-title">Trocar de organization</h2>
          <form action={chooseOrganizationAction} className="inline-form">
            <label htmlFor="organizationId">Organization</label>
            <select
              defaultValue={organization.id}
              id="organizationId"
              name="organizationId"
            >
              {choices.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.name}
                </option>
              ))}
            </select>
            <button type="submit">Trocar</button>
          </form>
        </section>
      ) : null}
    </main>
  );
}
