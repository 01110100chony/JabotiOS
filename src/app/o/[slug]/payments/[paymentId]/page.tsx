import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect, notFound } from "next/navigation";
import { requireVerifiedSession } from "@/server/auth/session";
import { resolveOrganizationBySlug } from "@/server/access/organization-context";
import { getApplicationPool } from "@/server/db/pool";
import {
  paymentBalance,
  paymentAllocations,
  canonicalPayments,
} from "@/server/finance/payment-queries";
import {
  correctionHistory,
  canonicalPaymentResolution,
} from "@/server/finance/correction-queries";
import { PaymentCorrectionForm } from "@/app/components/finance-correction-forms";
import { PaymentEffectsPanel } from "@/app/components/payment-effects-panel";
import { paymentObservations } from "@/server/finance/external-payment-queries";
import { receivables } from "@/server/finance/receivable-queries";
import { paymentReceipts } from "@/server/finance/payment-files";
import { formatMoneyMinor } from "@/server/finance/money";
import { PaymentAllocationForm } from "@/app/components/payment-forms";
import {
  PaymentUpload,
  PendingPaymentReceipt,
} from "@/app/components/payment-upload";
export const dynamic = "force-dynamic";
const offsetOf = (s: string | undefined) =>
  s && /^\d{1,6}$/u.test(s) ? Number(s) : 0;
export default async function PaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; paymentId: string }>;
  searchParams: Promise<{
    debtOffset?: string;
    allocationOffset?: string;
    receiptOffset?: string;
    correctionOffset?: string;
    reversalOffset?: string;
    restorationOffset?: string;
    effectsReversalId?: string;
    effectsOffset?: string;
  }>;
}) {
  const session = await requireVerifiedSession(),
    { slug, paymentId } = await params,
    s = await searchParams,
    pool = getApplicationPool(),
    org = await resolveOrganizationBySlug(pool, session.userId, slug);
  if (!org) redirect("/organizations?error=membership_required");
  if (org.role === "WORKER") redirect(`/o/${org.slug}?error=FORBIDDEN`);
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(paymentId))
    notFound();
  const q = { organizationId: org.id, verifiedUserId: session.userId },
    base = `/o/${org.slug}/payments/${paymentId}`,
    debtOffset = offsetOf(s.debtOffset),
    allocationOffset = offsetOf(s.allocationOffset),
    receiptOffset = offsetOf(s.receiptOffset);
  const balance = await paymentBalance(pool, { ...q, paymentId }).catch((e) => {
    if (e instanceof Error && e.message === "FINANCIAL_TARGET_NOT_FOUND")
      notFound();
    throw e;
  });
  const [allocations, debts, receipts] = await Promise.all([
    paymentAllocations(pool, {
      ...q,
      paymentId,
      limit: 25,
      offset: allocationOffset,
    }),
    receivables(pool, {
      ...q,
      limit: 25,
      offset: debtOffset,
      outstandingOnly: true,
    }),
    paymentReceipts(pool, { ...q, paymentId, offset: receiptOffset }),
  ]);
  const correctionOffset = offsetOf(s.correctionOffset);
  const [history, resolution, canonical] = await Promise.all([
    correctionHistory(pool, { ...q, paymentId, offset: correctionOffset }),
    canonicalPaymentResolution(pool, { ...q, paymentId }),
    canonicalPayments(pool, { ...q, limit: 25, offset: debtOffset }),
  ]);
  const invalidated = resolution?.canonical_payment_id !== paymentId;
  const observations = await paymentObservations(pool, { ...q, paymentId });
  const fee = observations.find((o) => o.kind === "FEE_KNOWN");
  const observationLabels: Record<string, string> = {
    FEE_KNOWN: "Taxa conhecida",
    SETTLEMENT: "Disponibilidade informada",
    DISPUTE_OPEN: "Disputa em análise",
    DISPUTE_CLOSED: "Disputa encerrada",
    CONFIRMATION_EVIDENCE: "Confirmação verificada",
  };
  return (
    <main className="app-shell finance-page">
      <header className="shell-header">
        <div>
          <p className="eyebrow">{org.name}</p>
          <h1>Recebimento</h1>
          <p>
            <Link href={`/o/${org.slug}/customers/${balance.customer_id}`}>
              Ver cliente pagador
            </Link>
          </p>
          <p>Bruto confirmado: R$ {formatMoneyMinor(balance.gross_minor)}</p>
          <p data-testid="payment-allocated">
            Alocado: R$ {formatMoneyMinor(balance.allocated_minor)}
          </p>
          <p data-testid="payment-unallocated">
            Sem alocar: R$ {formatMoneyMinor(balance.unallocated_minor)}
          </p>
          <p data-testid="payment-reversed">
            Principal revertido: R$ {formatMoneyMinor(balance.reversed_minor)}
          </p>
        </div>
        <Link href={`/o/${org.slug}/payments`}>Recebimentos</Link>
      </header>
      {invalidated ? (
        <p>
          Registro duplicado invalidado.{" "}
          <Link
            href={`/o/${org.slug}/payments/${resolution?.canonical_payment_id}`}
          >
            Ver recebimento canônico
          </Link>
        </p>
      ) : null}
      {!invalidated ? (
        <section className="workspace-card">
          <h2>Corrigir registro ou alocação</h2>
          <PaymentCorrectionForm
            slug={org.slug}
            paymentId={paymentId}
            operationId={randomUUID()}
            allocations={allocations
              .filter((a) => BigInt(a.remaining_minor) > 0n)
              .map((a) => ({
                id: a.id,
                label: `${a.description} · R$ ${formatMoneyMinor(a.remaining_minor)}`,
              }))}
            debts={[
              ...debts.map((d) => ({
                id: d.id,
                label: `${d.customer_name_snapshot} · ${d.description} · R$ ${formatMoneyMinor(d.outstanding_minor)}`,
              })),
              ...allocations
                .filter((a) => !debts.some((d) => d.id === a.receivable_id))
                .filter(
                  (a, i, all) =>
                    all.findIndex(
                      (x) => x.receivable_id === a.receivable_id,
                    ) === i,
                )
                .map((a) => ({
                  id: a.receivable_id,
                  label: `${a.description} · obrigação da origem liberada`,
                })),
            ]}
            canonical={canonical
              .filter((p) => p.payment_id !== paymentId)
              .map((p) => ({
                id: p.payment_id,
                label: `${p.payer_name_snapshot} · R$ ${formatMoneyMinor(p.gross_minor)} · ${p.confirmed_at}`,
              }))}
          />
          {debtOffset > 0 ? (
            <Link href={`${base}?debtOffset=${Math.max(0, debtOffset - 25)}`}>
              Recebimentos e obrigações anteriores
            </Link>
          ) : null}
          {canonical.length === 25 || debts.length === 25 ? (
            <Link href={`${base}?debtOffset=${debtOffset + 25}`}>
              Mais recebimentos e obrigações
            </Link>
          ) : null}
        </section>
      ) : null}
      <PaymentEffectsPanel
        pool={pool}
        q={q}
        slug={org.slug}
        paymentId={paymentId}
        base={base}
        offset={offsetOf(s.reversalOffset)}
        restorationOffset={offsetOf(s.restorationOffset)}
        invalidated={invalidated}
        effectsReversalId={s.effectsReversalId ?? ""}
        effectsOffset={offsetOf(s.effectsOffset)}
      />
      <section className="workspace-card">
        <h2>Histórico de correções</h2>
        {!history.length ? (
          <p className="history-empty">Nenhuma correção neste recorte.</p>
        ) : null}
        <ol>
          {history.map((h) => (
            <li key={h.id}>
              {{
                REALLOCATE: "Realocação",
                RELEASE_ALLOCATION: "Liberação de alocação",
                VOID_DUPLICATE: "Duplicata invalidada",
              }[h.kind] ?? h.kind}{" "}
              · R$ {formatMoneyMinor(h.amount_minor)}
              <p>
                {h.reason} · {h.evidence_reference}
              </p>
            </li>
          ))}
        </ol>
        {correctionOffset > 0 ? (
          <Link
            href={`${base}?correctionOffset=${Math.max(0, correctionOffset - 50)}`}
          >
            Correções anteriores
          </Link>
        ) : null}
        {history.length === 50 ? (
          <Link href={`${base}?correctionOffset=${correctionOffset + 50}`}>
            Mais correções
          </Link>
        ) : null}
      </section>
      <section className="workspace-card">
        <h2>Alocações</h2>
        {allocations.length ? (
          <ol>
            {allocations.map((a) => (
              <li key={a.id}>
                {a.description} · R$ {formatMoneyMinor(a.amount_minor)}
                <p>Saldo aplicado: R$ {formatMoneyMinor(a.remaining_minor)}</p>
                {a.third_party_reason ? (
                  <p>Autorização: {a.third_party_reason}</p>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p>Nenhuma alocação registrada.</p>
        )}
        <nav className="shell-nav">
          {allocationOffset > 0 ? (
            <Link
              href={`${base}?allocationOffset=${Math.max(0, allocationOffset - 25)}`}
            >
              Alocações anteriores
            </Link>
          ) : null}
          {allocations.length === 25 ? (
            <Link href={`${base}?allocationOffset=${allocationOffset + 25}`}>
              Mais alocações
            </Link>
          ) : null}
        </nav>
      </section>
      <section className="workspace-card">
        <h2>Alocar recebimento</h2>
        {BigInt(balance.unallocated_minor) > 0n ? (
          <>
            <PaymentAllocationForm
              slug={org.slug}
              paymentId={paymentId}
              debts={debts}
              operationId={randomUUID()}
            />
            <nav className="shell-nav">
              {debtOffset > 0 ? (
                <Link
                  href={`${base}?debtOffset=${Math.max(0, debtOffset - 25)}`}
                >
                  Obrigações anteriores
                </Link>
              ) : null}
              {debts.length === 25 ? (
                <Link href={`${base}?debtOffset=${debtOffset + 25}`}>
                  Mais obrigações
                </Link>
              ) : null}
            </nav>
          </>
        ) : (
          <p>Sem saldo disponível para nova alocação.</p>
        )}
      </section>
      <section className="workspace-card">
        <h2>Evidências do recebimento</h2>
        <p>
          {fee?.fee_minor !== null && fee?.fee_minor !== undefined
            ? `Taxa conhecida: R$ ${formatMoneyMinor(fee.fee_minor)}`
            : "Taxa ainda não informada."}
        </p>
        <p>
          Taxas e disputas não alteram o principal recebido nem as alocações.
        </p>
        {observations.length ? (
          <ul>
            {observations.map((o) => (
              <li key={o.id}>
                {observationLabels[o.kind] ?? "Evidência verificada"}
                {o.available_at
                  ? ` · ${new Intl.DateTimeFormat("pt-BR", { timeZone: org.timezone, dateStyle: "short" }).format(new Date(o.available_at))}`
                  : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p>Nenhuma observação externa registrada.</p>
        )}
        <Link href={`/o/${org.slug}/reconciliation`}>Ver conciliação</Link>
      </section>
      <section className="workspace-card">
        <h2>Comprovantes privados</h2>
        <ol>
          {receipts.map((o) => (
            <li key={o.id}>
              {o.status === "READY" ? (
                <>
                  <Link href={`${base}/files/${o.id}`}>Baixar comprovante</Link>
                  <details>
                    <summary>Substituir por novo arquivo</summary>
                    <PaymentUpload
                      slug={org.slug}
                      paymentId={paymentId}
                      replacementOfId={o.id}
                      initialOperations={{
                        reserve: randomUUID(),
                        finalize: randomUUID(),
                        reject: randomUUID(),
                      }}
                    />
                  </details>
                </>
              ) : o.status === "PENDING" ? (
                <PendingPaymentReceipt
                  slug={org.slug}
                  paymentId={paymentId}
                  objectId={o.id}
                  version={o.version}
                  initialOperations={{
                    finalize: randomUUID(),
                    reject: randomUUID(),
                  }}
                />
              ) : (
                <span>Reserva recusada</span>
              )}
            </li>
          ))}
        </ol>
        <nav className="shell-nav">
          {receiptOffset > 0 ? (
            <Link
              href={`${base}?receiptOffset=${Math.max(0, receiptOffset - 25)}`}
            >
              Comprovantes anteriores
            </Link>
          ) : null}
          {receipts.length === 25 ? (
            <Link href={`${base}?receiptOffset=${receiptOffset + 25}`}>
              Mais comprovantes
            </Link>
          ) : null}
        </nav>
        <PaymentUpload
          slug={org.slug}
          paymentId={paymentId}
          initialOperations={{
            reserve: randomUUID(),
            finalize: randomUUID(),
            reject: randomUUID(),
          }}
        />
      </section>
    </main>
  );
}
