import { redirect } from "next/navigation";

import { chooseOrganizationAction } from "@/app/actions/organization";
import { AppShell } from "@/app/components/app-shell";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { PageHeader } from "@/app/components/page-header";
import {
  myOrganizationChoices,
  resolveOrganizationBySlug,
} from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";

import styles from "./overview.module.css";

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
    <AppShell
      organization={organization}
      userEmail={session.email}
      currentPage="overview"
    >
      <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
      <PageHeader
        context="Início"
        title={organization.name}
        description={`${organization.role} · ${organization.timezone}`}
      />
      <section className={styles.section}>
        <h2>Área de trabalho pronta</h2>
        <p>
          O acesso foi revalidado para esta organization. Os módulos de negócio
          entram nos próximos milestones.
        </p>
      </section>

      {choices.length > 1 ? (
        <section className={styles.section} aria-labelledby="switch-title">
          <h2 id="switch-title">Trocar de organization</h2>
          <form action={chooseOrganizationAction} className={styles.switchForm}>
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
            <button className={styles.switchButton} type="submit">
              Trocar
            </button>
          </form>
        </section>
      ) : null}
    </AppShell>
  );
}
