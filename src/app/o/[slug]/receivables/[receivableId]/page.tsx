import { receivableWorkContext } from "@/server/execution/work-context";
import { WorkRelations, RecordBack } from "@/app/components/work-relations";
import { recordLink } from "@/app/navigation-context";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect, notFound } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import { receivableBalance } from "@/server/finance/receivable-queries";
import {
  commercialAdjustmentHistory,
  writeOffBalance,
} from "@/server/finance/correction-queries";
import { formatMoneyMinor } from "@/server/finance/money";
import { AdjustmentForm } from "@/app/components/finance-correction-forms";
import { receivableAllocations } from "@/server/finance/payment-queries";
export const dynamic = "force-dynamic";
const labels: Record<string, string> = {
  DEBIT: "Débito",
  CREDIT: "Crédito",
  CANCEL: "Cancelamento",
  WRITE_OFF: "Baixa",
  ADJUSTMENT_REVERSAL: "Reversão",
};
const origins: Record<string, { label: string; route?: string }> = {
  MANUAL: { label: "Compromisso manual" },
  QUOTE: { label: "Orçamento", route: "quotes" },
  JOB: { label: "Serviço de campo", route: "jobs" },
  PRODUCTION_ORDER: { label: "Ordem de produção", route: "orders" },
};
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; receivableId: string }>;
  searchParams: Promise<{
    offset?: string;
    allocationOffset?: string;
    returnTo?: string;
  }>;
}) {
  const session = await requireVerifiedSession(),
    { slug, receivableId } = await params,
    s = await searchParams,
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(receivableId))
    notFound();
  const q = { organizationId: org.id, verifiedUserId: session.userId },
    b = await receivableBalance(pool, { ...q, receivableId });
  if (!b) notFound();
  const origin = origins[b.origin_kind];
  const offset = s.offset && /^\d{1,6}$/u.test(s.offset) ? Number(s.offset) : 0,
    allocationOffset =
      s.allocationOffset && /^\d{1,6}$/u.test(s.allocationOffset)
        ? Number(s.allocationOffset)
        : 0,
    [history, breakdown, allocations] = await Promise.all([
      commercialAdjustmentHistory(pool, { ...q, receivableId, offset }),
      writeOffBalance(pool, { ...q, receivableId }),
      receivableAllocations(pool, {
        ...q,
        receivableId,
        offset: allocationOffset,
        limit: 50,
      }),
    ]);
  const base = `/o/${org.slug}`,
    current = recordLink(
      `${base}/receivables/${receivableId}`,
      s.returnTo,
      base,
    ),
    workContext = await receivableWorkContext(pool, {
      organizationId: org.id,
      verifiedUserId: session.userId,
      receivableId,
    });
  return (
    <main className="app-shell finance-page">
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>Obrigação</h1>
          <p className="supporting-copy">Referência: {b.public_number}</p>
          <p>{b.description}</p>
          <p>
            Cliente:{" "}
            <Link href={`/o/${org.slug}/customers/${b.customer_id}`}>
              {b.customer_name_snapshot}
            </Link>
          </p>
          <p>
            Origem:{" "}
            {origin?.route ? (
              <Link href={`/o/${org.slug}/${origin.route}/${b.origin_key}`}>
                {origin.label}
              </Link>
            ) : (
              (origin?.label ?? "Origem registrada")
            )}{" "}
            · Parcela {b.installment_no}
          </p>
          <p>
            Vencimento: {b.due_date}
            {b.overdue ? " · Vencida" : ""}
          </p>
          <p data-testid="receivable-outstanding">
            Saldo exigível: R$ {formatMoneyMinor(b.outstanding_minor)}
          </p>
          <p>Recebido e alocado: R$ {formatMoneyMinor(b.allocated_minor)}</p>
          <p>
            Créditos: R$ {formatMoneyMinor(breakdown?.credit_minor ?? "0")} ·
            Baixas: R$ {formatMoneyMinor(breakdown?.written_off_minor ?? "0")}
          </p>
        </div>
        <Link href={`/o/${org.slug}/receivables`}>Contas a receber</Link>
      </header>
      <RecordBack
        base={base}
        returnTo={s.returnTo}
        fallback={`${base}/receivables`}
        label="Voltar à lista"
      />
      {workContext ? (
        <WorkRelations context={workContext} base={base} current={current} />
      ) : null}
      <section className="workspace-card">
        <h2>Ajustar obrigação</h2>
        <p>
          Créditos e baixas reduzem a obrigação e ficam separados do valor
          recebido.
        </p>
        <AdjustmentForm
          slug={org.slug}
          receivableId={receivableId}
          operationId={randomUUID()}
          releases={allocations
            .filter((a) => BigInt(a.remaining_minor) > 0n)
            .map((a) => ({
              id: `${a.payment_id}:${a.id}`,
              label: `Alocado em ${a.effective_at} · R$ ${formatMoneyMinor(a.remaining_minor)}`,
            }))}
          originals={history
            .filter(
              (a) =>
                a.kind !== "ADJUSTMENT_REVERSAL" &&
                BigInt(a.remaining_minor) > 0n,
            )
            .map((a) => ({
              id: a.id,
              label: `${labels[a.kind]} · R$ ${formatMoneyMinor(a.remaining_minor)} · ${a.reason}`,
            }))}
        />
        {allocationOffset > 0 ? (
          <Link
            href={`?allocationOffset=${Math.max(0, allocationOffset - 50)}`}
          >
            Alocações anteriores
          </Link>
        ) : null}
        {allocations.length === 50 ? (
          <Link href={`?allocationOffset=${allocationOffset + 50}`}>
            Mais alocações
          </Link>
        ) : null}
      </section>
      <section className="workspace-card">
        <h2>Histórico de ajustes</h2>
        {!history.length ? (
          <p className="history-empty">Nenhum ajuste neste recorte.</p>
        ) : null}
        <ol>
          {history.map((a) => (
            <li key={a.id}>
              {labels[a.kind]} · R$ {formatMoneyMinor(a.amount_minor)}
              <p>
                {a.reason} · {a.evidence_reference}
              </p>
            </li>
          ))}
        </ol>
        {offset > 0 ? (
          <Link href={`?offset=${Math.max(0, offset - 50)}`}>Anteriores</Link>
        ) : null}
        {history.length === 50 ? (
          <Link href={`?offset=${offset + 50}`}>Mais ajustes</Link>
        ) : null}
      </section>
    </main>
  );
}
