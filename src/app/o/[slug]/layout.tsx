import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/components/workspace-shell";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";
import { pilotEnabled } from "@/server/ai/config";

export default async function OrganizationLayout({
  children,
  params,
}: Readonly<{ children: React.ReactNode; params: Promise<{ slug: string }> }>) {
  const { slug } = await params;
  const session = await requireVerifiedSession().catch(() => null);
  if (!session) redirect(`/login?next=${encodeURIComponent(`/o/${slug}`)}`);
  const organization = await resolveOrganizationBySlug(
    getApplicationPool(),
    session.userId,
    slug,
  );
  if (!organization) redirect("/organizations?error=membership_required");
  const dateLabel = new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "long",
    timeZone: organization.timezone,
  }).format(new Date());
  return (
    <WorkspaceShell
      organization={organization}
      dateLabel={dateLabel}
      copilotEnabled={pilotEnabled()}
    >
      <ClientScopeCleaner scope={`${session.userId}:${organization.id}`} />
      {children}
    </WorkspaceShell>
  );
}
