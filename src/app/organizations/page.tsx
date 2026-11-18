import Link from "next/link";
import { Brand, Icon } from "@/app/components/brand";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ACTIVE_ORGANIZATION_COOKIE } from "@/app/auth-constants";
import { chooseOrganizationAction } from "@/app/actions/organization";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { myOrganizationChoices } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";

type OrganizationsPageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export default async function OrganizationsPage({
  searchParams,
}: OrganizationsPageProps) {
  const session = await requireVerifiedSession().catch(() => null);
  if (!session) redirect("/login?next=/organizations");
  const choices = await myOrganizationChoices(
    getApplicationPool(),
    session.userId,
  );
  const activeId = (await cookies()).get(ACTIVE_ORGANIZATION_COOKIE)?.value;
  const parameters = await searchParams;

  return (
    <main className="selection-layout">
      <div className="selection-brand">
        <Link href="/" aria-label="jabotiOS — início">
          <Brand />
        </Link>
      </div>
      <ClientScopeCleaner scope={`${session.userId}:none`} />
      <section className="selection-card" aria-labelledby="organizations-title">
        <p className="eyebrow">Seu próximo bom dia começa aqui</p>
        <h1 id="organizations-title">Escolha onde trabalhar</h1>
        <p className="supporting-copy">
          Escolha sua equipe. A gente organiza o espaço para você.
        </p>
        {parameters.error ? (
          <p className="form-message" role="alert">
            O acesso a essa organization não está ativo.
          </p>
        ) : null}
        {choices.length === 0 ? (
          <div className="empty-state">
            <h2>Nenhuma organization disponível</h2>
            <p>
              Sua conta não possui membership ativa. Peça um convite ao owner da
              equipe.
            </p>
          </div>
        ) : (
          <div className="organization-list">
            {choices.map((choice) => (
              <form action={chooseOrganizationAction} key={choice.id}>
                <input name="organizationId" type="hidden" value={choice.id} />
                <button className="organization-option" type="submit">
                  <span>
                    <strong>{choice.name}</strong>
                    <small>
                      {choice.role} · {choice.timezone}
                    </small>
                  </span>
                  <span>
                    {choice.id === activeId ? "Atual" : "Abrir"}
                    <Icon name="arrow" size={18} />
                  </span>
                </button>
              </form>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
