import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AttentionList,
  attentionLabels,
} from "@/app/components/attention-list";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { requireVerifiedSession } from "@/server/auth/session";
import { getApplicationPool } from "@/server/db/pool";
import {
  attentionList,
  managementAttentionKinds,
  workerAttentionKinds,
} from "@/server/execution/attention-queries";
export const dynamic = "force-dynamic";
export default async function AttentionPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    type?: string | string[];
    cursor?: string | string[];
  }>;
}) {
  const { slug } = await params,
    p = await searchParams,
    session = await requireVerifiedSession();
  const pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  const base = `/o/${org.slug}`,
    kinds =
      org.role === "WORKER" ? workerAttentionKinds : managementAttentionKinds;
  const kind = p.type ?? kinds[0];
  if (
    typeof kind !== "string" ||
    (p.cursor !== undefined && typeof p.cursor !== "string")
  )
    return (
      <main className="app-shell">
        <h1>Confira o filtro da lista</h1>
        <Link href={`${base}/attention`}>Voltar ao início da lista</Link>
      </main>
    );
  let group: Awaited<ReturnType<typeof attentionList>>;
  try {
    group = await attentionList(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      kind,
      ...(p.cursor ? { cursor: p.cursor } : {}),
    });
  } catch (error) {
    if (
      error instanceof Error &&
      ["FORBIDDEN", "INVALID_ATTENTION_CURSOR"].includes(error.message)
    )
      return (
        <main className="app-shell">
          <h1>
            {error.message === "FORBIDDEN"
              ? "Esta lista não está disponível no seu acesso."
              : "A posição desta lista é inválida."}
          </h1>
          <Link href={`${base}/attention`}>Abrir uma lista disponível</Link>
          <p>
            <Link href={base}>Voltar à visão geral</Link>
          </p>
        </main>
      );
    throw error;
  }
  return (
    <main className="app-shell attention-page">
      <header className="shell-header">
        <div>
          <p className="eyebrow">Operação · situações</p>
          <h1>Continue pela origem</h1>
          <p>Datas mais antigas primeiro, com até 25 situações por página.</p>
        </div>
        <Link href={base}>Voltar à visão geral</Link>
      </header>
      <nav className="operation-shortcuts" aria-label="Tipos de situação">
        {kinds.map((value) => (
          <Link
            key={value}
            href={`${base}/attention?type=${value}`}
            aria-current={value === kind ? "page" : undefined}
          >
            {attentionLabels[value].title}
          </Link>
        ))}
      </nav>
      <AttentionList
        group={group}
        base={base}
        timezone={org.timezone}
        from={`${base}/attention?type=${kind}${p.cursor ? `&cursor=${encodeURIComponent(p.cursor)}` : ""}`}
      />
      <nav className="pagination" aria-label="Páginas de situações">
        {p.cursor ? (
          <Link href={`${base}/attention?type=${kind}`}>
            Voltar à primeira página
          </Link>
        ) : null}
        {group.nextCursor ? (
          <Link
            href={`${base}/attention?type=${kind}&cursor=${encodeURIComponent(group.nextCursor)}`}
          >
            Próximas situações
          </Link>
        ) : null}
      </nav>
    </main>
  );
}
