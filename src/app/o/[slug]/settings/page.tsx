import Link from "next/link";
import { redirect } from "next/navigation";

import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import {
  ownerOrganizationSettings,
  resolveOrganizationBySlug,
} from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";

type SettingsPageProps = Readonly<{
  params: Promise<{ slug: string }>;
}>;

export default async function SettingsPage({ params }: SettingsPageProps) {
  const session = await requireVerifiedSession().catch(() => null);
  const { slug } = await params;
  if (!session) {
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/settings`)}`);
  }

  const pool = getApplicationPool();
  const choice = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!choice) redirect("/organizations?error=membership_required");
  const settings = await ownerOrganizationSettings(
    pool,
    session.userId,
    choice.id,
  );
  if (!settings) redirect(`/o/${choice.slug}?error=owner_required`);

  return (
    <main className="app-shell">
      <ClientScopeCleaner scope={`${session.userId}:${settings.id}`} />
      <p className="eyebrow">Configurações</p>
      <h1>{settings.name}</h1>
      <section className="settings-grid">
        <dl className="workspace-card">
          <div>
            <dt>Slug</dt>
            <dd>{settings.slug}</dd>
          </div>
          <div>
            <dt>Timezone</dt>
            <dd>{settings.timezone}</dd>
          </div>
          <div>
            <dt>Moeda</dt>
            <dd>{settings.currency}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{settings.status}</dd>
          </div>
          <div>
            <dt>Field</dt>
            <dd>{settings.fieldEnabled ? "Ativo" : "Inativo"}</dd>
          </div>
          <div>
            <dt>Textile</dt>
            <dd>{settings.textileEnabled ? "Ativo" : "Inativo"}</dd>
          </div>
        </dl>
      </section>
      <Link className="text-link" href={`/o/${settings.slug}`}>
        Voltar à visão geral
      </Link>
    </main>
  );
}
