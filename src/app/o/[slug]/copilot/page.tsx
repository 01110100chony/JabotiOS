import { notFound, redirect } from "next/navigation";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";
import {
  availableProviders,
  defaultProvider,
  pilotEnabled,
} from "@/server/ai/config";
import { CopilotPanel } from "@/app/components/copilot-panel";
import { decisionConfigured } from "@/server/ai/decision";

export const dynamic = "force-dynamic";
export default async function CopilotPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  if (!pilotEnabled()) notFound();
  const { slug } = await params,
    session = await requireVerifiedSession().catch(() => null);
  if (!session)
    redirect(`/login?next=${encodeURIComponent(`/o/${slug}/copilot`)}`);
  const org = await resolveOrganizationBySlug(
    getApplicationPool(),
    session.userId,
    slug,
  );
  if (!org || org.role === "WORKER") notFound();
  return (
    <main className="app-shell copilot-page">
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name} · Piloto experimental</p>
          <h1>Copiloto operacional</h1>
          <p className="supporting-copy">
            Consulte sua operação e prepare um cadastro para revisar.
          </p>
        </div>
      </header>
      <CopilotPanel
        key={`${session.userId}:${org.id}`}
        slug={org.slug}
        providers={availableProviders()}
        initialProvider={defaultProvider()}
        decisionsEnabled={decisionConfigured()}
      />
    </main>
  );
}
